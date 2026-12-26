-- "No other guests on these days": an event can close its nights to new booking requests (a private group has the place).
--   events.closes_stays: ticked by an admin on the event. The booking form and its server read it (web: m20-stays/lib/closed-days.ts).
--   Only admins set it, and only admins move the dates of an event that has it: any member can post events and change
--   their times, and a member must not close the bookings. A linked calendar's own sync still moves its events.
-- Stays and bookings that exist are untouched. Safe before the release that uses it, and safe to run again.
begin;
alter table public.events add column if not exists closes_stays boolean not null default false;

create or replace function private.events_guard_closes_stays()
 returns trigger language plpgsql set search_path to ''
as $$
declare
  v_admin boolean := coalesce((select private.my_role()) = 'admin', false);
  -- Straight from the portal or the API. The database's own functions and the SQL editor run as another role
  v_direct boolean := current_user in ('anon', 'authenticated');
begin
  if v_admin then return new; end if;
  if tg_op = 'INSERT' then
    if new.closes_stays and v_direct then
      raise exception 'Only an admin can close days to other guests.' using errcode = '42501';
    end if;
    return new;
  end if;
  if new.closes_stays is distinct from old.closes_stays and v_direct then
    raise exception 'Only an admin can close days to other guests.' using errcode = '42501';
  end if;
  -- "Change time" (event_set_times) runs as the owner, and writes who changed it
  if old.closes_stays and (new.starts_at, new.ends_at, new.all_day) is distinct from (old.starts_at, old.ends_at, old.all_day)
     and (v_direct or new.times_set_at is distinct from old.times_set_at) and (select auth.uid()) is not null then
    raise exception 'No other guests can book on the days of this event, so only an admin can change its dates.' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function private.events_guard_closes_stays() from public;

drop trigger if exists events_guard_closes_stays on public.events;
create trigger events_guard_closes_stays
  before insert or update on public.events
  for each row execute function private.events_guard_closes_stays();
commit;
