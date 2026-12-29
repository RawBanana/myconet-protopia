-- Protopia: the calendar follows the weekly schedule on brunch days (29 Dec 2026). Run after 20270424900000.
-- When the schedule says brunch instead of breakfast and lunch on a day (a Breakfast or Lunch cell labelled "Brunch
-- instead", or brunch put on a weekday), the calendar shows Brunch that day, not Breakfast and Lunch. The linked Google
-- calendar's Breakfast and Lunch for that day are cancelled the way the portal cancels one day of a linked event
-- (private.linked_event_days_off, so the hourly copy doesn't put them back), and the portal adds one Brunch event,
-- 10:30 to 11:30 Costa Rica time like the weekend brunch. Nothing is sent: daily events send no invites, and nothing is
-- pushed to Google from here. When a day stops being a brunch day, the portal's Brunch goes and the linked Breakfast and
-- Lunch come back with the next hourly copy. private.schedule_calendar_follow() runs every hour
-- (protopia-schedule-calendar) for today and the next 90 days. Safe to run again.

create or replace function private.schedule_brunch_day(p_day date)
 returns boolean language sql stable security definer set search_path to ''
as $$
  select exists (select 1 from public.schedule_slots s join public.schedule_duties d on d.id = s.duty_id
                  where s.day = p_day and d.section = 'meal'
                    and ((d.name in ('Breakfast', 'Lunch') and s.name ilike 'brunch instead%')
                         or (d.name = 'Brunch' and not (extract(isodow from p_day)::int = any(d.days)))))
$$;
revoke all on function private.schedule_brunch_day(date) from public, anon, authenticated;

create or replace function private.schedule_calendar_follow(p_from date default null, p_to date default null)
 returns jsonb language plpgsql security definer set search_path to ''
as $$
declare
  tz constant text := 'America/Costa_Rica';
  mark constant text := 'Brunch day on the weekly schedule';
  note constant text := 'Brunch instead of breakfast and lunch today (weekly schedule).';
  v_from date := coalesce(p_from, (now() at time zone tz)::date);
  v_to date := coalesce(p_to, (now() at time zone tz)::date + 90);
  v_day date;
  v_off int := 0; v_added int := 0; v_back int := 0; v_n int;
begin
  for v_day in select g::date from generate_series(v_from, v_to, interval '1 day') g loop
    if private.schedule_brunch_day(v_day) then
      -- the linked calendar's Breakfast and Lunch that day: cancelled, and kept cancelled by the hourly copy
      insert into private.linked_event_days_off (feed_id, external_uid, reason)
      select e.feed_id, e.external_uid, mark || ' ' || v_day
        from public.events e
       where e.feed_id is not null and e.external_uid is not null and e.title in ('Breakfast', 'Lunch')
         and (e.starts_at at time zone tz)::date = v_day
      on conflict do nothing;
      delete from public.events e
       where e.feed_id is not null and e.title in ('Breakfast', 'Lunch') and (e.starts_at at time zone tz)::date = v_day;
      get diagnostics v_n = row_count; v_off := v_off + v_n;
      -- one Brunch that day, if the calendar has none
      if not exists (select 1 from public.events e where e.title = 'Brunch' and (e.starts_at at time zone tz)::date = v_day) then
        -- made in the name of whoever owns the linked calendar's weekend brunch
        insert into public.events (title, description, starts_at, ends_at, all_day, kind, is_public, category, created_by)
        select 'Brunch', note, (v_day + time '10:30') at time zone tz, (v_day + time '11:30') at time zone tz, false, 'daily', true, 'Food',
               (select e.created_by from public.events e where e.feed_id is not null and e.title in ('Brunch', 'Breakfast', 'Lunch') and e.created_by is not null
                 order by e.starts_at desc limit 1);
        v_added := v_added + 1;
      end if;
    else
      -- no longer a brunch day: the portal's own Brunch goes, the linked Breakfast and Lunch come back with the next copy
      delete from public.events e
       where e.feed_id is null and e.title = 'Brunch' and e.description = note and (e.starts_at at time zone tz)::date = v_day;
      get diagnostics v_n = row_count; v_back := v_back + v_n;
      delete from private.linked_event_days_off o where o.reason = mark || ' ' || v_day;
      get diagnostics v_n = row_count; v_back := v_back + v_n;
    end if;
  end loop;
  return jsonb_build_object('linked_meals_cancelled', v_off, 'brunch_added', v_added, 'undone', v_back);
end $$;
revoke all on function private.schedule_calendar_follow(date, date) from public, anon, authenticated;

select cron.unschedule(jobid) from cron.job where jobname = 'protopia-schedule-calendar';
select cron.schedule('protopia-schedule-calendar', '25 * * * *', 'select private.schedule_calendar_follow()');

select private.schedule_calendar_follow();
