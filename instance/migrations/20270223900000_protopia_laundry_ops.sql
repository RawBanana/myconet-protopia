-- Protopia: Laundry as an operations view (Roux, 23 Dec 2026: "highly optimized for operations … gives you all the
-- answers you need … in the different ways that you might want to see it … the different teams").
--
-- On top of 20270127900000_protopia_laundry.sql:
--   - Two more stages. `out`: collected and at the laundry. `billed`: moved onto the guest's stay bill (a stay_charges
--     row of kind 'laundry'), so it's settled here and owed through the stay instead.
--     requested → out → owed → paid, or → billed; cancelled from any open stage.
--   - Who and where: the stay (stays.id) and the bed or room (booking_items.id), the number of bags, who collected it
--     and when, when it came back to the room.
--   - laundry_events: every change of stage, weight or bill, written by a trigger, so the website's WhatsApp
--     dispatcher's changes are logged the same as the portal's. Turnaround and "who did what" come from here.
-- Live: both tables on the "portal" channel (20270218900000_protopia_live_updates.sql). Safe to run again.

alter table public.laundry_requests drop constraint if exists laundry_requests_status_check;
alter table public.laundry_requests add constraint laundry_requests_status_check
  check (status in ('requested', 'out', 'owed', 'paid', 'billed', 'cancelled'));

alter table public.laundry_requests
  add column if not exists stay_id uuid references public.stays(id) on delete set null,
  add column if not exists booking_item_id uuid references public.booking_items(id) on delete set null,
  add column if not exists bags smallint check (bags is null or bags between 1 and 20),
  add column if not exists collected_at timestamptz,
  add column if not exists collected_by uuid references auth.users(id) on delete set null,
  add column if not exists returned_at timestamptz,
  add column if not exists charge_id uuid references public.stay_charges(id) on delete set null;

create index if not exists laundry_requests_stay on public.laundry_requests (stay_id) where stay_id is not null;
create index if not exists laundry_requests_out on public.laundry_requests (collected_at) where status = 'out';

create table if not exists public.laundry_events (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.laundry_requests(id) on delete cascade,
  -- created, out, weighed, told, paid, billed, cancelled, reopened, returned
  kind text not null,
  from_status text,
  to_status text,
  weight_kg numeric(6, 2),
  amount numeric(10, 2),
  note text,
  by_user uuid references auth.users(id) on delete set null,
  at timestamptz not null default now()
);
create index if not exists laundry_events_request on public.laundry_events (request_id, at);
create index if not exists laundry_events_at on public.laundry_events (at desc);

alter table public.laundry_events enable row level security;
drop policy if exists "admins read laundry events" on public.laundry_events;
create policy "admins read laundry events" on public.laundry_events
  for select to authenticated using (public.is_admin());
revoke all on public.laundry_events from anon;

-- One event per change that matters; updated_by is who did it (null: WhatsApp or the system)
create or replace function private.laundry_log() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_kind text;
begin
  if tg_op = 'INSERT' then
    insert into public.laundry_events (request_id, kind, to_status, note, by_user)
    values (new.id, 'created', new.status, new.source, new.updated_by);
    return null;
  end if;
  if new.status is distinct from old.status then
    v_kind := case new.status
      when 'out' then 'out' when 'owed' then 'weighed' when 'paid' then 'paid' when 'billed' then 'billed'
      when 'cancelled' then 'cancelled' else 'reopened' end;
    insert into public.laundry_events (request_id, kind, from_status, to_status, weight_kg, amount, note, by_user)
    values (new.id, v_kind, old.status, new.status, new.weight_kg, new.amount,
            case when new.status = 'paid' then new.paid_note end, new.updated_by);
  elsif new.weight_kg is distinct from old.weight_kg then
    insert into public.laundry_events (request_id, kind, from_status, to_status, weight_kg, amount, by_user)
    values (new.id, 'weighed', old.status, new.status, new.weight_kg, new.amount, new.updated_by);
  end if;
  if new.notified_at is not null and old.notified_at is null then
    insert into public.laundry_events (request_id, kind, to_status, by_user) values (new.id, 'told', new.status, new.updated_by);
  end if;
  if new.returned_at is not null and old.returned_at is null then
    insert into public.laundry_events (request_id, kind, to_status, by_user) values (new.id, 'returned', new.status, new.updated_by);
  end if;
  return null;
exception when others then
  -- The log never stops a change
  return null;
end $$;
revoke all on function private.laundry_log() from public, anon, authenticated;

drop trigger if exists laundry_log on public.laundry_requests;
create trigger laundry_log after insert or update on public.laundry_requests
  for each row execute function private.laundry_log();

-- The requests that exist already get their "created" event (once)
insert into public.laundry_events (request_id, kind, to_status, note, at)
select r.id, 'created', 'requested', r.source, r.requested_at from public.laundry_requests r
where not exists (select 1 from public.laundry_events e where e.request_id = r.id and e.kind = 'created');

select private.watch_for_portal('laundry_requests'), private.watch_for_portal('laundry_settings'), private.watch_for_portal('laundry_events');
