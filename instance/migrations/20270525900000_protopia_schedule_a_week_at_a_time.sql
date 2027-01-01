-- The daily job that fills the weekly schedule did this week and the next four in one go. Nobody could change those
-- weeks until all five were done. It now does one week per run, every 5 minutes from 06:00 Costa Rica (12:00 UTC)
-- until every week is done for the day. A run that fails is tried again 5 minutes later. What it does to a week is the same.
--   schedule_weeks.swept_on       the day the job last did this week
--   private.schedule_sweep()      does the first week not done yet today; true when it did one
-- Nothing is filled when this runs. Safe to run again.
begin;
set local lock_timeout = '5s';
alter table public.schedule_weeks add column if not exists swept_on date;
comment on column public.schedule_weeks.swept_on is 'The day the daily job last did this week (private.schedule_sweep)';

drop function if exists private.schedule_sweep();
create function private.schedule_sweep()
returns boolean language plpgsql security definer set search_path to ''
as $$
declare
  s public.schedule_settings;
  v_today date := private.community_today();
  v_this date := v_today - (extract(isodow from v_today)::int - 1);
  w date;
begin
  select * into s from public.schedule_settings where id;
  if not coalesce(s.is_on, false) then return false; end if;
  -- A run that is still going: this one leaves it to finish
  if not pg_try_advisory_xact_lock(hashtextextended('schedule_sweep', 0)) then return false; end if;

  select g.w into w from (select (v_this + 7 * k)::date as w from generate_series(0, s.weeks_ahead) k) g
   where not exists (select 1 from public.schedule_weeks x where x.week_start = g.w and x.swept_on = v_today)
   order by g.w limit 1;
  if w is null then return false; end if;

  if coalesce((select status from public.schedule_weeks where week_start = w), 'draft') = 'draft'
     and (w > v_this or not exists (select 1 from public.schedule_slots where week_start = w)) then
    perform private.schedule_fill(w);
  end if;
  -- Anyone who left, is away or off since the week was made is replaced, from today on
  perform private.schedule_mend(w, greatest(w, v_today));
  perform private.schedule_enforce(w, greatest(w, v_today));

  insert into public.schedule_weeks (week_start, swept_on) values (w, v_today)
  on conflict (week_start) do update set swept_on = excluded.swept_on;
  update public.schedule_weeks set status = 'published', published_at = now()
   where week_start = w and status = 'draft'
     and (w = v_this or (w = v_this + 7 and extract(isodow from v_today) >= s.publish_dow));
  return true;
end $$;
revoke all on function private.schedule_sweep() from public, anon, authenticated;

-- "Is everything running?" knows a daily job by its timetable: several runs in one hour of the day is daily too
create or replace function private.pulse_patience(p_schedule text)
 returns interval language sql immutable set search_path to ''
as $$
  select case
    when p_schedule ~ '^\* \* ' then interval '15 minutes'
    when p_schedule ~ '^(\d+-\d+|\*)/\d+ \* ' then greatest(interval '15 minutes', 4 * make_interval(mins => substring(p_schedule from '/(\d+)')::int))
    when p_schedule ~ '^\d+ \* ' then interval '3 hours'
    when p_schedule ~ '^\S+ \d+ \* \* \*$' then interval '26 hours'
    else interval '8 days' end
$$;

do $$
begin
  if to_regnamespace('cron') is not null then
    perform cron.unschedule(jobid) from cron.job where jobname = 'protopia-weekly-schedule';
    perform cron.schedule('protopia-weekly-schedule', '*/5 12 * * *', 'select private.schedule_sweep()');
  end if;
end $$;
commit;
