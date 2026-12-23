-- Protopia: every bed has a short code, every booked guest gets a bed on their own, the guest is told it on WhatsApp,
-- and the team can bring anyone into the portal without the payment step (Roux, 21 Dec 2026).
--
-- Roux: "We should have that assigned automatically. We should have that against their number so that they know. So
-- when someone arrives, we can say, okay, you're in this bed. Dorm 1, bed 1, because it's D1, and then the bed
-- number." And: "If anyone comes in not through the portal, we still need to get them to do it every time … there
-- should be a button … which allows them to almost skip the payment thing."
--
-- What was already there (nothing here replaces it):
--   · Every bed and room is a row in booking_items (Manage places): Male dorm beds 1–10, Female dorm beds 1–10,
--     Private Room 1–9, Glass house 1 and 2, Bamboo house. The booking form already holds the first free bed of the
--     kind the guest chose, and a room booking can't overlap another (bookings_no_overlap).
--   · "Booked before" (stays.booked_before) already means "the money is handled outside the portal".
--
-- New:
--   1. booking_items.code: the bed's short name. the female dorm is D1, so D1-1 … D1-10; the male dorm
--      D2-1 … D2-10; the private rooms R1 … R9; the glass houses GH1, GH2; the bamboo house BH. Admins change
--      a code, or give a new bed one, in Manage places (or here). Codes that share a start (D1-…) are one kind: a
--      guest may be moved between them, never to another kind. A place tagged cabin is never swapped.
--   2. Automatic beds. Approve (stay_confirm) books the bed the guest asked for, or, when someone took it meanwhile,
--      the first free bed of the same kind (logged), instead of failing. public.stay_assign_bed(stay) books a bed for a
--      booked or on-site stay that has none (by hand, imported); public.beds_assign_missing() does it for all of them
--      and says what it did. public.bed_board(day) lists every bed and who sleeps in it that night.
--   3. The bed on WhatsApp. On their arrival day, from bed_message_at (09:00), each adult on the stay with a number gets
--      "Welcome to Protopia, Ana 🌿 Your bed is D1-1 (Female dorm – bed 1)…", once per stay, number and bed (a move
--      sends the new one). Template bed_message_template ({{1}} name, {{2}} code, {{3}} place) when their 24-hour
--      window is closed. Off until bed_message_on. Log: whatsapp_bed_messages.
--      public.stay_bed_for_phone(phone): the bed of a number's current or next stay, for the WhatsApp assistant.
--   4. Skip payment: public.stay_skip_payment(stay) marks a stay Booked before (money outside the portal), books its
--      bed and moves it to Fully paid (or keeps On site). The guest's private link then asks only for their answers and
--      the agreements ("Finish signing up"), no payment. And a $0 stay is booked as soon as the guest agrees, as the
--      Confirmed email already promises ("To book it, read and accept the agreements").
-- Safe to run again.

-- ── 1. Bed codes ──────────────────────────────────────────────────────────────
alter table public.booking_items add column if not exists code text
  check (code ~ '^[A-Z][A-Z0-9]{0,5}(-[0-9]{1,3})?$');
create unique index if not exists booking_items_code_key on public.booking_items (code) where code is not null;
comment on column public.booking_items.code is
  'Short name of a bed or room, said to guests (D1-1 = Dorm 1, bed 1). Codes with the same start before the number are one kind.';

-- Roux (21 Dec): D1 is the female dorm, D2 the male dorm (not the old Dorm 1 / Dorm 2 names)
update public.booking_items set code = 'D1-' || substring(name from '([0-9]+)$')
 where code is null and category = 'accommodation' and name ~ '^Female dorm – bed [0-9]+$';
update public.booking_items set code = 'D2-' || substring(name from '([0-9]+)$')
 where code is null and category = 'accommodation' and name ~ '^Male dorm – bed [0-9]+$';
update public.booking_items set code = 'R' || substring(name from '([0-9]+)$')
 where code is null and category = 'accommodation' and name ~* '^(Private )?Room [0-9]+$';
update public.booking_items set code = 'GH' || substring(name from '([0-9]+)$')
 where code is null and category = 'accommodation' and name ~* '^Glass house [0-9]+$';
update public.booking_items set code = 'BH'
 where code is null and category = 'accommodation' and name ~* '^Bamboo house$'
   and not exists (select 1 from public.booking_items b where b.code = 'BH');

-- The kind of a code: what comes before its number (D1-3 → D1, R4 → R, GH1 → GH)
create or replace function private.bed_kind(p_code text)
 returns text language sql immutable set search_path to ''
as $$ select nullif(regexp_replace(coalesce(p_code, ''), '-?[0-9]+$', ''), '') $$;

-- Its number, for ordering D1-2 before D1-10
create or replace function private.bed_no(p_code text)
 returns int language sql immutable set search_path to ''
as $$ select coalesce(substring(p_code from '([0-9]+)$')::int, 0) $$;

-- ── 2. Automatic beds ─────────────────────────────────────────────────────────
-- Is this bed free on these nights (no pending or confirmed booking overlapping, as bookings_no_overlap counts)?
create or replace function private.bed_free(p_item uuid, p_in date, p_out date, p_except uuid default null)
 returns boolean language sql stable security definer set search_path to ''
as $$
  select exists (select 1 from public.booking_items i where i.id = p_item and i.is_active)
     and not exists (
       select 1 from public.bookings b
        where b.item_id = p_item and b.status in ('pending', 'confirmed')
          and (p_except is null or b.id <> p_except)
          and tstzrange(b.starts_at, b.ends_at, '[)') && tstzrange(p_in::timestamp, p_out::timestamp, '[)'))
$$;

-- The bed to book for a guest who asked for p_item: itself when free, else the first free bed of its kind (D1-1 taken:
-- D1-2…), never another kind, never another cabin. Null when none is free
create or replace function private.bed_free_like(p_item uuid, p_in date, p_out date)
 returns uuid language plpgsql stable security definer set search_path to ''
as $$
declare
  v public.booking_items;
  v_pick uuid;
begin
  select * into v from public.booking_items where id = p_item;
  if v.id is null then return null; end if;
  if private.bed_free(v.id, p_in, p_out) then return v.id; end if;
  if 'cabin' = any (v.tags) or private.bed_kind(v.code) is null then return null; end if;
  select i.id into v_pick from public.booking_items i
   where i.category = 'accommodation' and i.is_active and i.id <> v.id
     and private.bed_kind(i.code) = private.bed_kind(v.code)
     and private.bed_free(i.id, p_in, p_out)
   order by private.bed_no(i.code), i.name
   limit 1;
  return v_pick;
end $$;

-- Book a bed for a stay (no checks on who: callers do that). p_item null: the stay's own bed or one of its kind.
-- Returns the booking. The stay's item_id follows (stays_follow_booking only follows a change, so it's set here)
create or replace function private.stay_book_bed(p_stay uuid, p_item uuid default null)
 returns uuid language plpgsql security definer set search_path to ''
as $$
declare
  v public.stays;
  v_item uuid;
  v_booking uuid;
  v_from text;
  v_to text;
begin
  select * into v from public.stays where id = p_stay for update;
  if v.id is null then raise exception 'No such stay' using errcode = 'P0002'; end if;
  if v.check_in is null or v.check_out is null then
    raise exception 'Add the dates first' using errcode = '22023';
  end if;
  if v.booker_id is null then raise exception 'The stay has no profile for its booker yet' using errcode = '22023'; end if;
  if p_item is not null then
    if not private.bed_free(p_item, v.check_in, v.check_out) then
      raise exception '% is not free on those nights',
        (select coalesce(code, name) from public.booking_items where id = p_item) using errcode = '23P01';
    end if;
    v_item := p_item;
  elsif v.item_id is null then
    raise exception 'Pick a room or a dorm for this stay first' using errcode = '22023';
  else
    v_item := private.bed_free_like(v.item_id, v.check_in, v.check_out);
    if v_item is null then
      raise exception 'No % is free from % to %: pick another place',
        (select coalesce(private.bed_kind(code), name) || case when code is null then '' else ' bed' end from public.booking_items where id = v.item_id),
        v.check_in, v.check_out using errcode = '23P01';
    end if;
  end if;

  insert into public.bookings (item_id, user_id, starts_at, ends_at, note)
  values (v_item, v.booker_id, v.check_in::timestamp, v.check_out::timestamp, 'Stay ' || v.ref)
  returning id into v_booking;
  update public.bookings set status = 'confirmed' where id = v_booking and status <> 'confirmed';
  update public.stays set booking_id = v_booking, item_id = v_item where id = p_stay;

  select coalesce(code || ' (' || name || ')', name) into v_to from public.booking_items where id = v_item;
  if v.item_id is not null and v.item_id <> v_item then
    select coalesce(code || ' (' || name || ')', name) into v_from from public.booking_items where id = v.item_id;
    insert into public.stay_events (stay_id, by, kind, body, data)
    values (p_stay, (select auth.uid()), 'changed', 'Bed ' || v_from || ' was taken on those nights: booked ' || v_to || ' instead',
            jsonb_build_object('booking_id', v_booking, 'from_item', v.item_id, 'item_id', v_item));
  else
    insert into public.stay_events (stay_id, by, kind, body, data)
    values (p_stay, (select auth.uid()), 'changed', 'Bed booked: ' || v_to,
            jsonb_build_object('booking_id', v_booking, 'item_id', v_item));
  end if;
  return v_booking;
end $$;
revoke all on function private.stay_book_bed(uuid, uuid) from public, anon, authenticated;

-- Approve, as 20270114000000_stays_shared_beds.sql, but a bed taken since the guest asked moves to a free one of its
-- kind instead of failing on the overlap
create or replace function public.stay_confirm(
  p_stay uuid, p_total numeric, p_deposit numeric, p_hold_days int default 3, p_note text default null,
  p_pay_link text default null, p_balance_link text default null
) returns public.stays
 language plpgsql security definer set search_path to ''
as $$
declare
  v public.stays;
  v_booking uuid;
begin
  if not (select private.stays_admin()) then
    raise exception 'Only an admin can confirm a stay' using errcode = '42501';
  end if;
  select * into v from public.stays where id = p_stay for update;
  if v.id is null then raise exception 'No such stay' using errcode = 'P0002'; end if;
  if v.stage not in ('new', 'talking', 'call_booked', 'waiting_list', 'confirmed') then
    raise exception 'This stay is already %', v.stage using errcode = '22023';
  end if;
  if v.booker_id is null then raise exception 'The stay has no profile for its booker yet' using errcode = '22023'; end if;
  if v.item_id is null or v.check_in is null or v.check_out is null then
    raise exception 'Pick a room and dates before confirming' using errcode = '22023';
  end if;
  if p_total is null or p_total < 0 or p_deposit is null or p_deposit < 0 or p_deposit > p_total then
    raise exception 'Set the total and a deposit no larger than it' using errcode = '22023';
  end if;

  v_booking := v.booking_id;
  if v_booking is not null and not exists (
    select 1 from public.bookings b where b.id = v_booking and b.status in ('pending', 'confirmed')
      and b.item_id = v.item_id and b.starts_at = v.check_in::timestamp and b.ends_at = v.check_out::timestamp) then
    -- A room another stay shares stays booked for them
    perform private.stay_let_bed_go(v_booking, p_stay);
    v_booking := null;
    update public.stays set booking_id = null where id = p_stay;
  end if;
  if v_booking is null then
    v_booking := private.stay_book_bed(p_stay);
  end if;

  update public.stays set
    booking_id = v_booking, total_amount = p_total, deposit_amount = p_deposit, deal_note = p_note,
    pay_link = nullif(trim(p_pay_link), ''), balance_link = nullif(trim(p_balance_link), ''),
    hold_until = now() + make_interval(days => greatest(coalesce(p_hold_days, 3), 1)),
    decided_by = (select auth.uid()), decided_at = now(), stage = 'confirmed'
  where id = p_stay returning * into v;
  insert into public.stay_events (stay_id, by, kind, data)
  values (p_stay, (select auth.uid()), 'confirmed',
          jsonb_build_object('total', p_total, 'deposit', p_deposit, 'hold_until', v.hold_until, 'booking_id', v_booking));
  return v;
end $$;
revoke all on function public.stay_confirm(uuid, numeric, numeric, int, text, text, text) from public, anon;
grant execute on function public.stay_confirm(uuid, numeric, numeric, int, text, text, text) to authenticated;

-- Book a bed for a booked or on-site stay that has none (admins). p_item: that bed; null: its own or one of its kind
create or replace function public.stay_assign_bed(p_stay uuid, p_item uuid default null)
 returns public.stays language plpgsql security definer set search_path to ''
as $$
declare v public.stays;
begin
  -- No session: the SQL editor or the server (anon can't call it)
  if (select auth.uid()) is not null and not (select private.stays_admin()) then
    raise exception 'Only an admin can book a bed' using errcode = '42501';
  end if;
  select * into v from public.stays where id = p_stay;
  if v.id is null then raise exception 'No such stay' using errcode = 'P0002'; end if;
  if v.stage not in ('confirmed', 'deposit_paid', 'fully_paid', 'arriving', 'on_site') then
    raise exception 'Only a booked or on-site stay gets a bed (this one is %)', v.stage using errcode = '22023';
  end if;
  if v.booking_id is not null and exists (select 1 from public.bookings b where b.id = v.booking_id and b.status in ('pending', 'confirmed')) then
    raise exception 'This stay already has a bed: move it in Bookings' using errcode = '22023';
  end if;
  perform private.stay_book_bed(p_stay, p_item);
  select * into v from public.stays where id = p_stay;
  return v;
end $$;
revoke all on function public.stay_assign_bed(uuid, uuid) from public, anon;
grant execute on function public.stay_assign_bed(uuid, uuid) to authenticated;

-- Every booked or on-site stay still to come or here, with dates and no bed: book one. Says what it did for each
create or replace function public.beds_assign_missing()
 returns table (ref text, guest text, bed text, problem text)
 language plpgsql security definer set search_path to ''
as $$
declare
  s record;
  v_booking uuid;
begin
  if (select auth.uid()) is not null and not (select private.stays_admin()) then
    raise exception 'Only an admin can book beds' using errcode = '42501';
  end if;
  for s in
    select st.id, st.ref, (select string_agg(p.first_name, ', ' order by p.is_booker desc, p.sort_order)
                             from public.stay_people p where p.stay_id = st.id) as who
      from public.stays st
     where st.stage in ('confirmed', 'deposit_paid', 'fully_paid', 'arriving', 'on_site')
       and st.check_in is not null and st.check_out > private.community_today()
       and not exists (select 1 from public.bookings b where b.id = st.booking_id and b.status in ('pending', 'confirmed'))
     order by st.check_in
  loop
    ref := s.ref; guest := s.who; bed := null; problem := null;
    begin
      v_booking := private.stay_book_bed(s.id);
      select coalesce(i.code, i.name) into bed from public.bookings b join public.booking_items i on i.id = b.item_id where b.id = v_booking;
    exception when others then
      problem := sqlerrm;
    end;
    return next;
  end loop;
end $$;
revoke all on function public.beds_assign_missing() from public, anon;
grant execute on function public.beds_assign_missing() to authenticated;

-- Every bed and who sleeps in it on a night (default tonight), then stays here that night with no bed. Admins and
-- the hospitality lead
create or replace function public.bed_board(p_day date default null)
 returns table (code text, place text, kind text, stay_id uuid, ref text, guests text, check_in date, check_out date, stage text)
 language plpgsql stable security definer set search_path to ''
as $$
declare v_day date := coalesce(p_day, private.community_today());
begin
  if (select auth.uid()) is not null and not (select private.stays_host()) then
    raise exception 'Only the team can see the beds' using errcode = '42501';
  end if;
  return query
    select i.code, i.name, private.bed_kind(i.code), st.id, st.ref,
           (select string_agg(p.first_name || coalesce(' ' || left(p.last_name, 1) || '.', ''), ', ' order by p.is_booker desc, p.sort_order)
              from public.stay_people p where p.stay_id = st.id),
           st.check_in, st.check_out, st.stage
      from public.booking_items i
      left join public.bookings b on b.item_id = i.id and b.status in ('pending', 'confirmed')
            and b.starts_at <= v_day::timestamp and b.ends_at > v_day::timestamp
      left join public.stays st on st.booking_id = b.id and st.stage not in ('left', 'not_coming')
     where i.category = 'accommodation' and i.is_active
    union all
    select null, null, null, st.id, st.ref,
           (select string_agg(p.first_name || coalesce(' ' || left(p.last_name, 1) || '.', ''), ', ' order by p.is_booker desc, p.sort_order)
              from public.stay_people p where p.stay_id = st.id),
           st.check_in, st.check_out, st.stage
      from public.stays st
     where st.stage in ('confirmed', 'deposit_paid', 'fully_paid', 'arriving', 'on_site')
       and st.check_in <= v_day and st.check_out > v_day
       and not exists (select 1 from public.bookings b where b.id = st.booking_id and b.status in ('pending', 'confirmed'))
    order by 3 nulls last, 1 nulls last;
end $$;
revoke all on function public.bed_board(date) from public, anon;
grant execute on function public.bed_board(date) to authenticated;

-- The bed of a number's stay: the one they're in now, else the next one booked. For the WhatsApp assistant (service
-- role) and admins
create or replace function public.stay_bed_for_phone(p_phone text)
 returns table (stay_id uuid, first_name text, code text, place text, check_in date, check_out date, stage text)
 language plpgsql stable security definer set search_path to ''
as $$
declare v_digits text := regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g');
begin
  if (select auth.uid()) is not null and not (select private.stays_admin()) then
    raise exception 'admins only' using errcode = '42501';
  end if;
  if length(v_digits) < 6 then return; end if;
  return query
    select st.id, p.first_name, i.code, i.name, st.check_in, st.check_out, st.stage
      from public.stay_contacts c
      join public.stay_people p on p.id = c.person_id
      join public.stays st on st.id = p.stay_id
      join public.bookings b on b.id = st.booking_id and b.status in ('pending', 'confirmed')
      join public.booking_items i on i.id = b.item_id
     where regexp_replace(c.phone, '[^0-9]', '', 'g') = v_digits
       and st.stage in ('confirmed', 'deposit_paid', 'fully_paid', 'arriving', 'on_site')
       and st.check_out > private.community_today()
     order by (st.check_in <= private.community_today()) desc, st.check_in
     limit 1;
end $$;
revoke all on function public.stay_bed_for_phone(text) from public, anon;
grant execute on function public.stay_bed_for_phone(text) to authenticated, service_role;

-- ── 3. The bed on WhatsApp, on the arrival day ────────────────────────────────
alter table public.whatsapp_team_settings add column if not exists bed_message_on boolean not null default false;
alter table public.whatsapp_team_settings add column if not exists bed_message_at time not null default '09:00';
alter table public.whatsapp_team_settings add column if not exists bed_message_lang text not null default 'en'
  check (bed_message_lang in ('en', 'es'));
alter table public.whatsapp_team_settings add column if not exists bed_message_template text not null
  default 'protopia_bed_assignment' check (bed_message_template ~ '^[a-z0-9_]{1,200}$');

create table if not exists public.whatsapp_bed_messages (
  id          uuid primary key default gen_random_uuid(),
  stay_id     uuid not null references public.stays(id) on delete cascade,
  person_id   uuid references public.stay_people(id) on delete set null,
  phone       text not null check (phone ~ '^[0-9]{6,16}$'),
  item_id     uuid references public.booking_items(id) on delete set null,
  code        text,
  for_date    date not null,
  body        text not null,
  message_id  uuid,
  created_at  timestamptz not null default now(),
  unique (stay_id, phone, item_id)
);
alter table public.whatsapp_bed_messages enable row level security;
drop policy if exists "admins read bed messages" on public.whatsapp_bed_messages;
create policy "admins read bed messages" on public.whatsapp_bed_messages
  for select to authenticated using (public.is_admin());

create or replace function private.whatsapp_bed_text(p_name text, p_code text, p_place text, p_lang text)
 returns text language sql immutable set search_path to ''
as $$
  select case when p_lang = 'es'
    then '¡Bienvenida/o a Protopia, ' || p_name || E'! 🌿\n\nTu cama es la *' || p_code || '* (' || p_place || E').\n\n' ||
         'Si necesitas algo, escríbenos aquí.'
    else 'Welcome to Protopia, ' || p_name || E' 🌿\n\nYour bed is *' || p_code || '* (' || p_place || E').\n\n' ||
         'If you need anything, just reply here.'
  end
$$;

-- Adults with a number on a stay arriving p_day that has a bed with a code; one row per stay and number
create or replace function private.whatsapp_bed_guests(p_day date)
 returns table (stay_id uuid, person_id uuid, first_name text, phone text, item_id uuid, code text, place text)
 language sql stable security definer set search_path to ''
as $$
  select distinct on (s.id, regexp_replace(sc.phone, '[^0-9]', '', 'g'))
         s.id, sp.id, trim(sp.first_name), regexp_replace(sc.phone, '[^0-9]', '', 'g'), i.id, i.code, i.name
    from public.stays s
    join public.bookings b on b.id = s.booking_id and b.status in ('pending', 'confirmed')
    join public.booking_items i on i.id = b.item_id and i.code is not null
    join public.stay_people sp on sp.stay_id = s.id and not sp.is_child
    join public.stay_contacts sc on sc.person_id = sp.id and sc.phone is not null
   where s.check_in = p_day
     and s.stage in ('confirmed', 'deposit_paid', 'fully_paid', 'arriving', 'on_site')
     and coalesce((s.answers ->> 'no_whatsapp')::boolean, false) = false
   order by s.id, regexp_replace(sc.phone, '[^0-9]', '', 'g'), sp.is_booker desc, sp.sort_order
$$;

-- Who would be told their bed on a day (default today), and whether they were. Admins:
--   select * from public.whatsapp_bed_preview();
create or replace function public.whatsapp_bed_preview(p_day date default null)
 returns table (stay_id uuid, first_name text, phone text, code text, place text, already_sent boolean)
 language plpgsql stable security definer set search_path to ''
as $$
declare v_day date;
begin
  if auth.uid() is not null and not public.is_admin() then raise exception 'admins only'; end if;
  v_day := coalesce(p_day, (now() at time zone coalesce((select t.timezone from public.whatsapp_team_settings t where t.id),
                                                       'America/Costa_Rica'))::date);
  return query
    select g.stay_id, g.first_name, g.phone, g.code, g.place,
           exists (select 1 from public.whatsapp_bed_messages m where m.stay_id = g.stay_id and m.phone = g.phone and m.item_id = g.item_id)
      from private.whatsapp_bed_guests(v_day) g;
end $$;

create or replace function private.whatsapp_bed_sweep()
 returns integer language plpgsql security definer set search_path to ''
as $$
declare
  s public.whatsapp_team_settings;
  g record;
  v_local timestamp;
  v_day date;
  v_text text;
  v_row uuid;
  v_sent int := 0;
begin
  select * into s from public.whatsapp_team_settings where id;
  if not found or not s.bed_message_on then return 0; end if;
  v_local := now() at time zone s.timezone;
  if v_local::time < s.bed_message_at then return 0; end if;
  v_day := v_local::date;
  for g in select * from private.whatsapp_bed_guests(v_day) loop
    begin
      if exists (select 1 from public.whatsapp_bed_messages m where m.stay_id = g.stay_id and m.phone = g.phone and m.item_id = g.item_id) then continue; end if;
      if not private.whatsapp_team_may_send(g.phone) then continue; end if;
      v_text := private.whatsapp_bed_text(g.first_name, g.code, g.place, s.bed_message_lang);
      insert into public.whatsapp_bed_messages (stay_id, person_id, phone, item_id, code, for_date, body)
      values (g.stay_id, g.person_id, g.phone, g.item_id, g.code, v_day, v_text)
      returning id into v_row;
      update public.whatsapp_bed_messages
         set message_id = private.whatsapp_team_queue(v_row, g.phone, v_text, s.bed_message_template,
                            s.bed_message_lang, array[g.first_name, g.code, g.place])
       where id = v_row;
      v_sent := v_sent + 1;
    exception when others then
      raise warning 'whatsapp bed message for stay % (%): %', g.stay_id, g.phone, sqlerrm;
    end;
  end loop;
  return v_sent;
end $$;
revoke all on function private.whatsapp_bed_sweep() from public, anon, authenticated;
revoke all on function private.whatsapp_bed_guests(date) from public, anon, authenticated;
revoke all on function public.whatsapp_bed_preview(date) from public, anon;
grant execute on function public.whatsapp_bed_preview(date) to authenticated;

select cron.unschedule('protopia-whatsapp-bed') where exists (select 1 from cron.job where jobname = 'protopia-whatsapp-bed');
select cron.schedule('protopia-whatsapp-bed', '*/10 * * * *', 'select private.whatsapp_bed_sweep()');

-- ── 4. Skip payment ───────────────────────────────────────────────────────────
-- Into the portal without the payment step: a walk-in, someone who paid in cash or arrived through WhatsApp only.
-- Booked before (money outside the portal), a bed booked, Fully paid (an On site stay stays On site). Admins
create or replace function public.stay_skip_payment(p_stay uuid)
 returns public.stays language plpgsql security definer set search_path to ''
as $$
declare
  v public.stays;
begin
  if (select auth.uid()) is not null and not (select private.stays_admin()) then
    raise exception 'Only an admin can skip the payment' using errcode = '42501';
  end if;
  select * into v from public.stays where id = p_stay for update;
  if v.id is null then raise exception 'No such stay' using errcode = 'P0002'; end if;
  if v.stage in ('left', 'not_coming') then raise exception 'This stay is closed' using errcode = '22023'; end if;
  if v.check_in is null or v.check_out is null then raise exception 'Add the dates first' using errcode = '22023'; end if;
  if not exists (select 1 from public.bookings b where b.id = v.booking_id and b.status in ('pending', 'confirmed')) then
    perform private.stay_book_bed(p_stay);
  end if;
  update public.stays set
    booked_before = true,
    stage = case when stage in ('arriving', 'on_site') then stage else 'fully_paid' end,
    hold_until = null,
    decided_by = coalesce(decided_by, (select auth.uid())), decided_at = coalesce(decided_at, now())
  where id = p_stay returning * into v;
  insert into public.stay_events (stay_id, by, kind, body, data)
  values (p_stay, (select auth.uid()), 'changed', 'Payment skipped: the money is handled outside the portal. Their link asks only for their answers and the agreements',
          jsonb_build_object('booked_before', true));
  return v;
end $$;
revoke all on function public.stay_skip_payment(uuid) from public, anon;
grant execute on function public.stay_skip_payment(uuid) to authenticated;

-- A $0 stay is booked when the guest agrees (the Confirmed email says so; nothing moved it before)
create or replace function private.stays_free_booked_on_agree()
 returns trigger language plpgsql security definer set search_path to ''
as $$
begin
  if new.agreed_at is not null and old.agreed_at is null and new.stage = 'confirmed' and new.total_amount = 0 then
    new.stage := 'fully_paid';
    new.hold_until := null;
  end if;
  return new;
end $$;
revoke all on function private.stays_free_booked_on_agree() from public, anon, authenticated;
drop trigger if exists stays_free_booked_on_agree on public.stays;
create trigger stays_free_booked_on_agree before update of agreed_at on public.stays
  for each row execute function private.stays_free_booked_on_agree();
