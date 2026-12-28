-- A repeating event of a linked calendar that is held at another hour than the linked calendar says. The hourly copy of
-- that calendar would put the old hour on every new date; a series listed here gets the community's own hour instead.
-- Only dates the linked calendar puts at `was` move, so once it is changed there too, its own hour counts again.
-- A single date someone moved in the portal keeps that time. To go back: delete the row, and the next copy restores the hour.
create table if not exists private.linked_event_times (
  feed_id   uuid not null references public.calendar_feeds(id) on delete cascade,
  series    text not null,
  was       time not null,
  starts    time not null,
  minutes   int not null check (minutes between 1 and 1440),
  tz        text not null default 'America/Costa_Rica',
  reason    text,
  primary key (feed_id, series, was)
);
alter table private.linked_event_times enable row level security;
revoke all on private.linked_event_times from public, anon, authenticated;

create or replace function private.move_linked_event()
 returns trigger language plpgsql security definer set search_path to ''
as $$
declare
  m private.linked_event_times;
begin
  select * into m from private.linked_event_times t
   where t.feed_id = new.feed_id
     and starts_with(new.external_uid, t.series || '#')
     and (new.starts_at at time zone t.tz)::time = t.was;
  if found then
    new.starts_at := ((new.starts_at at time zone m.tz)::date + m.starts) at time zone m.tz;
    new.ends_at := new.starts_at + make_interval(mins => m.minutes);
  end if;
  return new;
end;
$$;
revoke all on function private.move_linked_event() from public, anon, authenticated;

create or replace trigger events_move_linked_event
  before insert on public.events
  for each row when (new.feed_id is not null and new.external_uid is not null and not new.all_day)
  execute function private.move_linked_event();
