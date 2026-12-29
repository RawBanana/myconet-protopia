-- Protopia: crew size by headcount: cleaning is 2, and 3 when more than 20 people are on site.
-- schedule_duties.busy_from / busy_per_day: with more than busy_from people on site
-- that day, the duty takes busy_per_day seats instead of per_day. Set for the kitchen cleaning crew (20, 3). Food stays
-- at 2; a third cook is added by hand when the cooks or the meal need it. Run after 20270325900000. Safe to run again.

alter table public.schedule_duties add column if not exists busy_from int check (busy_from is null or busy_from > 0);
alter table public.schedule_duties add column if not exists busy_per_day int check (busy_per_day is null or busy_per_day between 0 and 10);
comment on column public.schedule_duties.busy_from is 'With more than this many people on site that day, the duty takes busy_per_day seats instead of per_day';

create or replace function private.schedule_seats(p_duty uuid, p_day date)
 returns int language plpgsql stable security definer set search_path to ''
as $$
declare v int; d record;
begin
  if to_regclass('public.schedule_crew_weeks') is not null then
    execute 'select size from public.schedule_crew_weeks where duty_id = $1 and week_start = $2'
      into v using p_duty, p_day - (extract(isodow from p_day)::int - 1);
  end if;
  if v is not null then return v; end if;
  select per_day, busy_from, busy_per_day into d from public.schedule_duties where id = p_duty;
  if d.busy_from is not null and d.busy_per_day is not null
     and (select count(distinct lower(h.name)) from private.schedule_here(p_day) h) > d.busy_from then
    return d.busy_per_day;
  end if;
  return d.per_day;
end $$;
revoke all on function private.schedule_seats(uuid, date) from public, anon, authenticated;

update public.schedule_duties set busy_from = 20, busy_per_day = 3
 where active and auto_fill and section = 'crew' and name ilike 'cleaning crew%' and busy_from is null;

