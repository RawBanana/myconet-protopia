-- A booked stay is postponed: its dates are to be picked again, and the money already paid stays with it (Protopia,
-- 26 Dec 2026: "when someone cancels, or they're just postponing their stay, an option to move their stay into
-- pending dates, with deposit received").
--
--   · public.stay_postpone(stay, note): admins, for a stay that is Approved, Deposit paid or Fully paid. Its room
--     booking is let go (a room it shares stays booked for the others), its dates are cleared, and the old dates and
--     room are kept in stays.postponed_from. The stage stays as it is (Deposit paid stays Deposit paid), so the money
--     and what's still to pay don't change. stays.dates_pending_since says it waits for dates. Logged.
--   · public.stay_pick_dates(stay, arrives, leaves, room): admins, for a postponed stay. The stay takes the new dates
--     and room (the old room when none is given), books it as Approve does, and stops waiting. A room already booked on
--     those nights refuses it (23P01, the bookings' own no-overlap rule). Logged. The total doesn't change: the team
--     changes it in Deal and payment if it should. No email to the guest.
-- With no dates, the daily job doesn't move a postponed stay on (it goes by check_in). Safe to run again.

alter table public.stays add column if not exists dates_pending_since timestamptz;
alter table public.stays add column if not exists postponed_from jsonb
  check (postponed_from is null or jsonb_typeof(postponed_from) = 'object');

create or replace function public.stay_postpone(p_stay uuid, p_note text default null)
 returns public.stays language plpgsql security definer set search_path to ''
as $$
declare
  v public.stays;
  v_booking uuid;
begin
  if not (select private.stays_admin()) then
    raise exception 'Only an admin can postpone a stay' using errcode = '42501';
  end if;
  select * into v from public.stays where id = p_stay for update;
  if v.id is null then raise exception 'No such stay' using errcode = 'P0002'; end if;
  if v.dates_pending_since is not null then
    raise exception 'This stay is already waiting for new dates' using errcode = '22023';
  end if;
  if v.stage not in ('confirmed', 'deposit_paid', 'fully_paid') then
    raise exception 'Only a stay that is Approved, Deposit paid or Fully paid can be postponed' using errcode = '22023';
  end if;

  v_booking := v.booking_id;
  if v_booking is not null then
    -- The bookings trigger (deferred to commit) leaves this room alone, as for stay_change_dates
    perform set_config('myconet.stay_moves_bed', v_booking::text, true);
    perform private.stay_let_bed_go(v_booking, p_stay);
  end if;

  update public.stays set
    postponed_from = jsonb_build_object('check_in', v.check_in, 'check_out', v.check_out, 'item_id', v.item_id,
                                        'booking_id', v_booking, 'at', now()),
    dates_pending_since = now(), booking_id = null, check_in = null, check_out = null, hold_until = null
  where id = p_stay returning * into v;
  insert into public.stay_events (stay_id, by, kind, body, data)
  values (p_stay, (select auth.uid()), 'changed',
          left('Postponed: new dates to pick. What they paid stays with the stay.' ||
               coalesce(' ' || nullif(trim(p_note), ''), ''), 2000),
          v.postponed_from);
  return v;
end $$;

create or replace function public.stay_pick_dates(p_stay uuid, p_check_in date, p_check_out date, p_item uuid default null)
 returns public.stays language plpgsql security definer set search_path to ''
as $$
declare
  v public.stays;
  v_item uuid;
  v_booking uuid;
begin
  if not (select private.stays_admin()) then
    raise exception 'Only an admin can pick the dates' using errcode = '42501';
  end if;
  select * into v from public.stays where id = p_stay for update;
  if v.id is null then raise exception 'No such stay' using errcode = 'P0002'; end if;
  if v.dates_pending_since is null then
    raise exception 'This stay is not waiting for new dates' using errcode = '22023';
  end if;
  if p_check_in is null or p_check_out is null or p_check_in >= p_check_out then
    raise exception 'Pick an arrival before the leaving day' using errcode = '22023';
  end if;
  if v.booker_id is null then raise exception 'The stay has no profile for its booker yet' using errcode = '22023'; end if;
  v_item := coalesce(p_item, v.item_id, nullif(v.postponed_from ->> 'item_id', '')::uuid);
  if v_item is null then raise exception 'Pick a room' using errcode = '22023'; end if;

  -- Local midnight to midnight, as Approve and the bookings form do ([) ranges: back-to-back stays don't clash)
  insert into public.bookings (item_id, user_id, starts_at, ends_at, note)
  values (v_item, v.booker_id, p_check_in::timestamp, p_check_out::timestamp, 'Stay ' || v.ref)
  returning id into v_booking;
  update public.bookings set status = 'confirmed' where id = v_booking and status <> 'confirmed';

  update public.stays set
    item_id = v_item, check_in = p_check_in, check_out = p_check_out, booking_id = v_booking, dates_pending_since = null
  where id = p_stay returning * into v;
  insert into public.stay_events (stay_id, by, kind, body, data)
  values (p_stay, (select auth.uid()), 'changed', 'New dates picked after the postponement: the room is booked',
          jsonb_build_object('check_in', p_check_in, 'check_out', p_check_out, 'item_id', v_item, 'booking_id', v_booking,
                             'was', v.postponed_from));
  return v;
end $$;

revoke all on function public.stay_postpone(uuid, text), public.stay_pick_dates(uuid, date, date, uuid) from public, anon;
grant execute on function public.stay_postpone(uuid, text), public.stay_pick_dates(uuid, date, date, uuid) to authenticated;
