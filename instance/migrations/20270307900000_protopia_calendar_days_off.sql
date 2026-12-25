-- One day of a linked calendar's event, cancelled in the portal. The hourly copy of the linked calendar puts back
-- whatever the portal deletes; a day listed here stays gone. To bring a day back, delete its row: the next copy adds it.
create table if not exists private.linked_event_days_off (
  feed_id      uuid not null references public.calendar_feeds(id) on delete cascade,
  external_uid text not null,
  reason       text,
  created_at   timestamptz not null default now(),
  primary key (feed_id, external_uid)
);
alter table private.linked_event_days_off enable row level security;
revoke all on private.linked_event_days_off from public, anon, authenticated;

create or replace function private.skip_linked_day_off()
 returns trigger language plpgsql security definer set search_path to ''
as $$
begin
  if exists (select 1 from private.linked_event_days_off d where d.feed_id = new.feed_id and d.external_uid = new.external_uid) then
    return null;
  end if;
  return new;
end;
$$;
revoke all on function private.skip_linked_day_off() from public, anon, authenticated;

create or replace trigger events_skip_linked_day_off
  before insert on public.events
  for each row when (new.feed_id is not null)
  execute function private.skip_linked_day_off();
