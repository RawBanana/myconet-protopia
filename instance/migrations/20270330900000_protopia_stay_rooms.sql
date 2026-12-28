-- One stay, several rooms: "in this room until the 5th, then that one, then that one". Moving a stay, giving it dates
-- and adding a person happen through the functions here, from the Bookings calendar, a person's page and WhatsApp.
--
--   * public.stay_rooms holds the rooms of a stay that has MORE THAN ONE, in order. A stay with one room stays as it
--     was: stays.item_id and stays.booking_id. With several, those two are the room of today (the first one before
--     they arrive), so everything that reads "their bed" keeps working. A short job each night moves it on.
--   * private.stay_beds is every stay with every room it has. Use it to know who sleeps where on a day.
--   * private.stay_set_rooms is the one place that books, moves and frees rooms. It never puts two people in a room
--     by accident: a taken room is refused with who is there, unless the person asking says they share.
--   * public.stay_move, stay_rooms_set (the whole plan: undo uses it), stay_add, person_details_set: admins only.
--   * bookings.user_id may be empty: someone who isn't on the portal yet can hold a room.
-- Safe to run again.

create table if not exists public.stay_rooms (
  stay_id uuid not null references public.stays(id) on delete cascade,
  starts_on date not null,
  ends_on date not null,
  item_id uuid references public.booking_items(id) on delete set null,
  booking_id uuid references public.bookings(id) on delete set null,
  primary key (stay_id, starts_on),
  check (starts_on < ends_on)
);
create index if not exists stay_rooms_booking_idx on public.stay_rooms (booking_id);
create index if not exists stay_rooms_item_idx on public.stay_rooms (item_id);
alter table public.stay_rooms enable row level security;
revoke all on public.stay_rooms from anon, authenticated;
grant select on public.stay_rooms to authenticated;
grant all on public.stay_rooms to service_role;
drop policy if exists "stay rooms: own stay, or the team" on public.stay_rooms;
create policy "stay rooms: own stay, or the team" on public.stay_rooms for select to authenticated
  using ((select private.stays_host()) or (select private.my_stay(stay_id)));
select private.watch_for_portal('stay_rooms');

alter table public.bookings alter column user_id drop not null;

-- Every stay with every room it has
create or replace view private.stay_beds as
  select r.stay_id, r.item_id, r.booking_id, r.starts_on, r.ends_on from public.stay_rooms r
  union all
  select s.id, s.item_id, s.booking_id, s.check_in, s.check_out from public.stays s
   where not exists (select 1 from public.stay_rooms r where r.stay_id = s.id);
revoke all on private.stay_beds from public, anon, authenticated;

create or replace function private.stay_plan(p_stay uuid) returns jsonb
 language sql stable security definer set search_path to ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('item', b.item_id, 'room', coalesce(i.code, i.name), 'from', b.starts_on, 'to', b.ends_on,
           'booked', exists (select 1 from public.bookings k where k.id = b.booking_id and k.status in ('pending', 'confirmed'))) order by b.starts_on), '[]')
    from private.stay_beds b left join public.booking_items i on i.id = b.item_id where b.stay_id = p_stay
$$;
revoke all on function private.stay_plan(uuid) from public, anon, authenticated;

create or replace function private.stay_who(p_stay uuid) returns text
 language sql stable security definer set search_path to ''
as $$
  select coalesce(string_agg(btrim(concat_ws(' ', p.first_name, p.last_name)), ' and ' order by p.is_booker desc, p.sort_order), 'someone')
    from public.stay_people p where p.stay_id = p_stay
$$;
revoke all on function private.stay_who(uuid) from public, anon, authenticated;

-- The bookings trigger waits for the commit; it skips the rooms named here, because their stays are already right
create or replace function private.stay_moves(p_booking uuid) returns void
 language plpgsql security definer set search_path to ''
as $$
begin
  if p_booking is null then return; end if;
  perform set_config('myconet.stay_moves_bed', concat_ws(',', nullif(current_setting('myconet.stay_moves_bed', true), ''), p_booking::text), true);
end $$;
revoke all on function private.stay_moves(uuid) from public, anon, authenticated;

-- A room booking covers whoever is still in it, and is cancelled when nobody is
create or replace function private.booking_fit(p_booking uuid) returns void
 language plpgsql security definer set search_path to ''
as $$
declare v_from date; v_to date; v_n int;
begin
  if p_booking is null then return; end if;
  select min(b.starts_on), max(b.ends_on), sum((select count(*) from public.stay_people p where p.stay_id = b.stay_id))
    into v_from, v_to, v_n
    from private.stay_beds b join public.stays s on s.id = b.stay_id
   where b.booking_id = p_booking and s.stage not in ('left', 'not_coming');
  perform private.stay_moves(p_booking);
  if v_from is null then
    update public.bookings set status = 'cancelled' where id = p_booking and status in ('pending', 'confirmed');
  else
    update public.bookings set starts_at = (v_from::timestamp at time zone 'UTC'), ends_at = (v_to::timestamp at time zone 'UTC'),
           guests = least(greatest(coalesce(v_n, 1), 1), 50)
     where id = p_booking and status in ('pending', 'confirmed');
  end if;
end $$;
revoke all on function private.booking_fit(uuid) from public, anon, authenticated;

-- stays.item_id and booking_id: the room of today; before they arrive the first, after they left the last
create or replace function private.stay_room_now(p_stay uuid) returns void
 language plpgsql security definer set search_path to ''
as $$
declare r public.stay_rooms; v_today date := private.community_today(); v_was text := current_setting('myconet.stay_rooms_ok', true);
begin
  select * into r from public.stay_rooms where stay_id = p_stay
   order by (starts_on <= v_today and ends_on > v_today) desc, case when starts_on > v_today then starts_on end nulls last, starts_on desc limit 1;
  if r.stay_id is null then return; end if;
  perform set_config('myconet.stay_rooms_ok', 'yes', true);
  update public.stays set item_id = r.item_id, booking_id = r.booking_id
   where id = p_stay and (item_id, booking_id) is distinct from (r.item_id, r.booking_id);
  perform set_config('myconet.stay_rooms_ok', coalesce(v_was, ''), true);
end $$;
revoke all on function private.stay_room_now(uuid) from public, anon, authenticated;

-- ── The rooms of a stay ──────────────────────────────────────────────────────
-- p_rooms: [{"item": uuid or null (no room), "from": date, "to": date}], one after the other. p_share: they share with
-- whoever is in a taken room. Returns {stay, was, now}: "was" given back to public.stay_rooms_set undoes it.
create or replace function private.stay_set_rooms(p_stay uuid, p_rooms jsonb, p_share boolean default false)
 returns jsonb language plpgsql security definer set search_path to ''
as $$
declare
  s public.stays; v_today date := private.community_today(); v_was jsonb; v_now jsonb;
  leg record; v_legs jsonb := '[]'; v_last jsonb; v_in date; v_out date;
  v_old uuid[]; v_old_beds uuid[]; v_mates uuid[]; v_kept uuid[] := '{}'; v_book uuid; v_n int := 0; v_early boolean;
  v_item public.booking_items; v_hit uuid[]; v_who text; v_loose uuid; x uuid; v_first uuid; v_first_item uuid;
begin
  select * into s from public.stays where id = p_stay for update;
  if s.id is null then raise exception 'No such stay' using errcode = 'P0002'; end if;
  if s.stage in ('left', 'not_coming') then raise exception 'This stay is over: it can''t get another room' using errcode = '22023'; end if;
  v_early := s.stage in ('lead', 'new', 'talking', 'call_booked', 'waiting_list');
  if jsonb_typeof(p_rooms) is distinct from 'array' or jsonb_array_length(p_rooms) = 0 then raise exception 'Say which room, from when to when' using errcode = '22023'; end if;

  -- In order, without holes, two pieces in the same room as one
  for leg in select nullif(e->>'item', '')::uuid as item, (e->>'from')::date as a, (e->>'to')::date as z from jsonb_array_elements(p_rooms) e order by (e->>'from')::date loop
    if leg.a is null or leg.z is null or leg.a >= leg.z then raise exception 'Leaving is after arriving' using errcode = '22023'; end if;
    if v_last is not null and (v_last->>'to')::date <> leg.a then raise exception 'The rooms of a stay follow each other: % is not covered once', to_char(least((v_last->>'to')::date, leg.a), 'FMDD Mon') using errcode = '22023'; end if;
    if v_last is not null and v_last->>'item' is not distinct from leg.item::text then
      v_legs := jsonb_set(v_legs, array[(jsonb_array_length(v_legs) - 1)::text, 'to'], to_jsonb(leg.z));
    else
      v_legs := v_legs || jsonb_build_array(jsonb_build_object('item', leg.item, 'from', leg.a, 'to', leg.z));
    end if;
    v_last := v_legs->-1;
  end loop;
  v_in := (v_legs->0->>'from')::date; v_out := (v_last->>'to')::date;
  if s.stage = 'on_site' and v_in > v_today then raise exception 'They''re on site: they can''t arrive after today' using errcode = '22023'; end if;
  if v_early and jsonb_array_length(v_legs) > 1 then raise exception 'Approve this request first: then it can go through several rooms' using errcode = '22023'; end if;

  v_was := private.stay_plan(p_stay);
  if s.check_in = v_in and s.check_out = v_out
     and (select jsonb_agg(jsonb_build_object('item', e->'item', 'from', e->'from', 'to', e->'to')) from jsonb_array_elements(v_was) e) = v_legs
     and not exists (select 1 from jsonb_array_elements(v_was) e where e->>'item' is not null and not (e->>'booked')::boolean) then
    return jsonb_build_object('stay', p_stay, 'was', v_was, 'now', v_was);
  end if;

  select coalesce(array_agg(b.item_id), '{}'),
         coalesce(array_agg(distinct b.booking_id) filter (where exists (select 1 from public.bookings k where k.id = b.booking_id and k.status in ('pending', 'confirmed'))), '{}')
    into v_old_beds, v_old from private.stay_beds b where b.stay_id = p_stay;
  -- Whoever is beside them in the same room already: that isn't asked again
  select coalesce(array_agg(distinct o.stay_id), '{}') into v_mates from private.stay_beds b join private.stay_beds o on o.item_id = b.item_id and o.stay_id <> p_stay and o.starts_on < b.ends_on and o.ends_on > b.starts_on
   where b.stay_id = p_stay;

  perform set_config('myconet.stay_rooms_ok', 'yes', true);
  delete from public.stay_rooms where stay_id = p_stay;
  update public.stays set booking_id = null where id = p_stay;
  -- Out of every room first, so the pieces can't get in each other's way
  foreach x in array v_old loop perform private.booking_fit(x); end loop;

  for leg in select (e->>'item')::uuid as item, (e->>'from')::date as a, (e->>'to')::date as z from jsonb_array_elements(v_legs) e loop
    v_book := null;
    if leg.item is not null then
      select * into v_item from public.booking_items where id = leg.item;
      if v_item.id is null or v_item.category <> 'accommodation' then raise exception 'That is not a room or a bed' using errcode = '22023'; end if;
      if not v_item.is_active and not leg.item = any (v_old_beds) then
        raise exception '% can''t be booked at the moment', coalesce(v_item.code, v_item.name) using errcode = '22023'; end if;

      if not (v_early and cardinality(v_old) = 0) then      -- a request doesn't hold a room until it's approved
        select array_agg(b.id order by b.starts_at) into v_hit from public.bookings b
         where b.item_id = leg.item and b.status in ('pending', 'confirmed') and not b.id = any (v_kept)
           and b.starts_at < (leg.z::timestamp at time zone 'UTC') and b.ends_at > (leg.a::timestamp at time zone 'UTC');
        -- Who is in the room then, booked or only written down as being there
        select string_agg(distinct w.who || ' (' || to_char(w.a, 'FMDD Mon') || ' to ' || to_char(w.z, 'FMDD Mon') || ')', ', ') into v_who from (
          select private.stay_who(b.stay_id) as who, b.starts_on as a, b.ends_on as z from private.stay_beds b join public.stays t on t.id = b.stay_id
           where b.item_id = leg.item and b.stay_id <> p_stay and not b.stay_id = any (v_mates) and b.starts_on < leg.z and b.ends_on > leg.a
             and t.stage in ('confirmed', 'deposit_paid', 'fully_paid', 'arriving', 'on_site')
          union all
          select coalesce(nullif(btrim(concat_ws(' ', u.first_name, u.last_name)), ''), 'someone'), private.booking_day(k.starts_at), private.booking_day(k.ends_at)
            from public.bookings k left join public.user_profiles u on u.id = k.user_id
           where k.id = any (v_hit) and not exists (select 1 from private.stay_beds b join public.stays t on t.id = b.stay_id where b.booking_id = k.id and t.stage not in ('left', 'not_coming'))) w;

        if v_who is not null and not p_share then
          raise exception '% is taken: %', coalesce(v_item.code, v_item.name), v_who using errcode = '23P01', hint = case when v_item.capacity > 1 then 'share' else '' end;
        elsif v_who is not null and coalesce(v_item.capacity, 1) < 2 then
          raise exception '% is a bed for one, and it is taken: %', coalesce(v_item.code, v_item.name), v_who using errcode = '23P01';
        end if;

        if v_hit is not null then
          -- Shared: everyone in the room on one booking, which covers all of them
          select k.id into v_loose from public.bookings k where k.id = any (v_hit)
             and not exists (select 1 from private.stay_beds b join public.stays t on t.id = b.stay_id where b.booking_id = k.id and t.stage not in ('left', 'not_coming')) limit 1;
          if v_loose is not null then raise exception '% is booked in Bookings without a stay: %. Change that booking first', coalesce(v_item.code, v_item.name), v_who using errcode = '23P01'; end if;
          v_book := v_hit[1];
          foreach x in array v_hit[2:] loop
            update public.stay_rooms set booking_id = v_book where booking_id = x;
            update public.stays set booking_id = v_book where booking_id = x;
            perform private.stay_moves(x);
            update public.bookings set status = 'cancelled' where id = x;
          end loop;
        else
          -- One of the bookings they had, if it's free now, else a new one
          select k.id into v_book from public.bookings k where k.id = any (v_old) and k.status = 'cancelled' and not k.id = any (v_kept)
           order by (k.item_id = leg.item) desc, k.starts_at limit 1;
          if v_book is not null then
            perform private.stay_moves(v_book);
            update public.bookings set item_id = leg.item, starts_at = (leg.a::timestamp at time zone 'UTC'), ends_at = (leg.z::timestamp at time zone 'UTC'),
                   status = case when v_early then 'pending' else 'confirmed' end, user_id = coalesce(user_id, s.booker_id) where id = v_book;
          else
            insert into public.bookings (item_id, user_id, starts_at, ends_at, note)
            values (leg.item, s.booker_id, leg.a::timestamp at time zone 'UTC', leg.z::timestamp at time zone 'UTC', 'Stay ' || s.ref) returning id into v_book;
            perform private.stay_moves(v_book);
            update public.bookings set status = 'confirmed' where id = v_book and status <> 'confirmed';
          end if;
        end if;
        if v_book is not null then v_kept := v_kept || v_book; end if;
      end if;
    end if;

    v_n := v_n + 1;
    if v_n = 1 then v_first := v_book; v_first_item := leg.item; end if;
    if jsonb_array_length(v_legs) > 1 then
      insert into public.stay_rooms (stay_id, starts_on, ends_on, item_id, booking_id) values (p_stay, leg.a, leg.z, leg.item, v_book);
    end if;
  end loop;

  update public.stays set check_in = v_in, check_out = v_out, item_id = v_first_item, booking_id = v_first, dates_pending_since = null,
         asked_check_in = case when (check_in, check_out) is distinct from (v_in, v_out) then null else asked_check_in end,
         asked_check_out = case when (check_in, check_out) is distinct from (v_in, v_out) then null else asked_check_out end,
         asked_at = case when (check_in, check_out) is distinct from (v_in, v_out) then null else asked_at end,
         asked_note = case when (check_in, check_out) is distinct from (v_in, v_out) then null else asked_note end
   where id = p_stay;
  perform private.stay_room_now(p_stay);
  foreach x in array v_kept loop perform private.booking_fit(x); end loop;
  perform set_config('myconet.stay_rooms_ok', '', true);

  v_now := private.stay_plan(p_stay);
  insert into public.stay_events (stay_id, by, kind, body, data)
  values (p_stay, (select auth.uid()), 'changed', left('Room plan: ' || coalesce((
            select string_agg(coalesce(e->>'room', 'no room') || ' ' || to_char((e->>'from')::date, 'FMDD Mon') || ' to ' || to_char((e->>'to')::date, 'FMDD Mon'), ', then ')
              from jsonb_array_elements(v_now) e), 'none'), 2000), jsonb_build_object('was', v_was, 'now', v_now));

  -- Left already: Departed, as the daily job would tomorrow
  if s.stage = 'on_site' and v_out < v_today then update public.stays set stage = 'left' where id = p_stay; end if;
  return jsonb_build_object('stay', p_stay, 'was', v_was, 'now', v_now);
end $$;
revoke all on function private.stay_set_rooms(uuid, jsonb, boolean) from public, anon, authenticated;

create or replace function private.stays_admin_only() returns void
 language plpgsql stable security definer set search_path to ''
as $$
begin
  -- No session: the SQL editor or the server (anon can't call these)
  if (select auth.uid()) is not null and not (select private.stays_admin()) then
    raise exception 'Only an admin can change who sleeps where' using errcode = '42501';
  end if;
end $$;
revoke all on function private.stays_admin_only() from public, anon, authenticated;

create or replace function public.stay_rooms_set(p_stay uuid, p_rooms jsonb, p_share boolean default false)
 returns jsonb language plpgsql security definer set search_path to ''
as $$
begin
  perform private.stays_admin_only();
  return private.stay_set_rooms(p_stay, p_rooms, coalesce(p_share, false));
end $$;

-- Another room (null: no room) from a day to the end, or until p_to and then back where they were. Without p_from: the
-- whole stay, or from today for someone who is already here.
create or replace function public.stay_move(p_stay uuid, p_item uuid, p_from date default null, p_to date default null, p_share boolean default false)
 returns jsonb language plpgsql security definer set search_path to ''
as $$
declare s public.stays; v_from date; v_to date; v_legs jsonb;
begin
  perform private.stays_admin_only();
  select * into s from public.stays where id = p_stay;
  if s.id is null then raise exception 'No such stay' using errcode = 'P0002'; end if;
  if s.check_in is null or s.check_out is null then raise exception 'Give this stay its dates first' using errcode = '22023'; end if;
  v_from := coalesce(p_from, case when s.stage = 'on_site' then greatest(s.check_in, least(private.community_today(), s.check_out - 1)) else s.check_in end);
  v_to := coalesce(p_to, s.check_out);
  if v_from < s.check_in or v_from >= s.check_out or v_to > s.check_out or v_to <= v_from then
    raise exception 'Pick a day of their stay, % to %', to_char(s.check_in, 'FMDD Mon'), to_char(s.check_out, 'FMDD Mon') using errcode = '22023';
  end if;
  select jsonb_agg(jsonb_build_object('item', l.item, 'from', l.a, 'to', l.z)) into v_legs from (
    select b.item_id as item, b.starts_on as a, least(b.ends_on, v_from) as z from private.stay_beds b where b.stay_id = p_stay and b.starts_on < v_from
    union all select p_item, v_from, v_to
    union all select b.item_id, greatest(b.starts_on, v_to), b.ends_on from private.stay_beds b where b.stay_id = p_stay and b.ends_on > v_to) l;
  return private.stay_set_rooms(p_stay, v_legs, coalesce(p_share, false));
end $$;

-- ── Someone new on the calendar ──────────────────────────────────────────────
-- p_profile: someone on the portal. Or p_name alone: they need no account and no email. Nobody is written to.
create or replace function public.stay_add(p_name text default null, p_profile uuid default null, p_item uuid default null,
  p_check_in date default null, p_check_out date default null, p_type text default null, p_share boolean default false,
  p_phone text default null, p_email text default null, p_new boolean default false)
 returns jsonb language plpgsql security definer set search_path to ''
as $$
declare
  v_name text := left(regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g'), 120); v_first text; v_last text; v_near text; v_profile uuid := p_profile; v_n int;
  v_today date := private.community_today(); v_in date := coalesce(p_check_in, private.community_today());
  v_out date := coalesce(p_check_out, greatest(coalesce(p_check_in, private.community_today()), private.community_today()) + 30);
  v_email text := private.gap_read_email(p_email); v_phone text := private.gap_read_phone(p_phone);
  v_stay uuid; v_person uuid; v_out_plan jsonb; o record;
begin
  perform private.stays_admin_only();
  if v_in >= v_out then raise exception 'Leaving is after arriving' using errcode = '22023'; end if;
  if v_out <= v_today then raise exception 'That stay is already over' using errcode = '22023'; end if;
  if nullif(btrim(p_email), '') is not null and v_email is null then raise exception 'That email address doesn''t look right' using errcode = '22023'; end if;
  if nullif(btrim(p_phone), '') is not null and v_phone is null then raise exception 'Give the phone number with its country code, like +506 8888 0000' using errcode = '22023'; end if;
  if p_type is not null and p_type not in ('guest', 'digital_nomad', 'volunteer', 'apprentice', 'event', 'team', 'staff') then
    raise exception 'They come as guest, digital_nomad, volunteer, apprentice, event, team or staff' using errcode = '22023'; end if;

  if v_profile is null then
    if length(split_part(v_name, ' ', 1)) < 2 then raise exception 'Who is it? Give a name' using errcode = '22023'; end if;
    if not coalesce(p_new, false) then
      select count(*), (array_agg(k.profile_id))[1] into v_n, v_profile from private.people_known() k where lower(k.name) = lower(v_name) and k.profile_id is not null;
      if v_n > 1 then raise exception 'There are % people called % on the portal: pick one of them', v_n, v_name using errcode = '22023'; end if;
      if v_profile is null then
        select string_agg(distinct k.name, ' or ') into v_near from private.people_known() k
         where lower(k.name) = lower(v_name) or (k.first_name = lower(split_part(v_name, ' ', 1)) and (k.last_name = '' or position(' ' in v_name) = 0 or left(k.last_name, 4) = lower(left(btrim(substr(v_name, length(split_part(v_name, ' ', 1)) + 1)), 4))));
        if v_near is not null then raise exception 'Is % the same person as %, or someone new?', v_name, v_near using errcode = '22023', hint = 'new'; end if;
      end if;
    end if;
  end if;
  if v_profile is not null then
    select coalesce(nullif(btrim(u.first_name), ''), nullif(btrim(u.username), ''), 'Guest'), nullif(btrim(u.last_name), '') into v_first, v_last from public.user_profiles u where u.id = v_profile;
    if v_first is null then raise exception 'No such person' using errcode = 'P0002'; end if;
    select s.id, s.ref, s.check_in, s.check_out, s.stage into o from public.stays s join public.stay_people p on p.stay_id = s.id
     where p.profile_id = v_profile and s.stage not in ('left', 'not_coming') and s.check_in < v_out and s.check_out > v_in order by s.check_in limit 1;
    if o.id is not null then
      raise exception '% already has a stay then: % to % (%). Move or change that one', v_first, to_char(o.check_in, 'FMDD Mon'), to_char(o.check_out, 'FMDD Mon'), o.ref using errcode = '22023', hint = 'stay:' || o.id; end if;
  else
    v_first := left(split_part(v_name, ' ', 1), 80); v_last := nullif(left(btrim(substr(v_name, length(split_part(v_name, ' ', 1)) + 1)), 80), '');
  end if;

  insert into public.stays (ref, booker_id, created_by, entered_via, check_in, check_out, ongoing, source_channel, source_by, source_note, stage, decided_by, decided_at, arrived_at, arrived_by)
  values ('', v_profile, (select auth.uid()), 'hand', v_in, v_out, p_check_out is null, 'hand', (select auth.uid()), 'Added by the team', case when v_in <= v_today then 'on_site' else 'confirmed' end,
          (select auth.uid()), now(), case when v_in <= v_today then now() end, case when v_in <= v_today then (select auth.uid()) end) returning id into v_stay;
  insert into public.stay_people (stay_id, profile_id, is_booker, first_name, last_name, email)
  values (v_stay, v_profile, true, v_first, v_last, case when v_profile is null then v_email end) returning id into v_person;
  insert into public.stay_staff (stay_id, guest_type, updated_by) values (v_stay, coalesce(p_type, 'guest'), (select auth.uid()));
  insert into public.stay_events (stay_id, by, kind, body) values (v_stay, (select auth.uid()), 'created', 'Added by the team');
  if v_profile is not null then
    insert into public.profile_contacts as c (profile_id, email, phone, updated_by) select v_profile, v_email, v_phone, (select auth.uid()) where v_email is not null or v_phone is not null
    on conflict (profile_id) do update set email = coalesce(c.email, excluded.email), phone = coalesce(c.phone, excluded.phone), updated_at = now(), updated_by = excluded.updated_by;
  elsif v_phone is not null then
    insert into public.stay_contacts (person_id, phone) values (v_person, v_phone);
  end if;
  if p_item is not null then v_out_plan := private.stay_set_rooms(v_stay, jsonb_build_array(jsonb_build_object('item', p_item, 'from', v_in, 'to', v_out)), coalesce(p_share, false)); end if;
  return jsonb_build_object('stay', v_stay, 'person', v_person, 'profile', v_profile, 'name', btrim(concat_ws(' ', v_first, v_last)), 'check_in', v_in, 'check_out', v_out, 'now', private.stay_plan(v_stay));
end $$;

-- Undo of stay_add: only a stay the team added in the last day that nothing has happened to yet
create or replace function public.stay_add_undo(p_stay uuid) returns void
 language plpgsql security definer set search_path to ''
as $$
declare s public.stays; v_beds uuid[]; x uuid;
begin
  perform private.stays_admin_only();
  select * into s from public.stays where id = p_stay for update;
  if s.id is null then return; end if;
  if s.source_note is distinct from 'Added by the team' or s.created_at < now() - interval '1 day' or exists (select 1 from public.stay_payments where stay_id = p_stay)
     or exists (select 1 from public.stay_charges where stay_id = p_stay) then
    raise exception 'This stay is in use: cancel it instead' using errcode = '22023'; end if;
  select array_agg(distinct booking_id) into v_beds from private.stay_beds where stay_id = p_stay and booking_id is not null;
  perform set_config('myconet.stay_rooms_ok', 'yes', true);
  delete from public.stays where id = p_stay;
  perform set_config('myconet.stay_rooms_ok', '', true);
  foreach x in array coalesce(v_beds, '{}') loop perform private.booking_fit(x); end loop;
end $$;

-- ── A person's phone, email and food, changed by the team on their page ──────
-- Leave something out (null) to keep it; '' clears it. p_person: a guest who has no profile.
create or replace function public.person_details_set(p_profile uuid default null, p_person uuid default null, p_phone text default null, p_email text default null,
  p_diet text[] default null, p_diet_other text default null, p_allergies text default null)
 returns void language plpgsql security definer set search_path to ''
as $$
declare v_phone text := private.gap_read_phone(p_phone); v_email text := private.gap_read_email(p_email); v_by uuid := (select auth.uid());
begin
  if v_by is not null and not (select private.stays_host()) then raise exception 'Only admins and the hospitality lead can change this' using errcode = '42501'; end if;
  if (p_profile is null) = (p_person is null) then raise exception 'Say whose details: a profile or a guest' using errcode = '22023'; end if;
  if btrim(p_phone) <> '' and v_phone is null then raise exception 'Give the phone number with its country code, like +506 8888 0000' using errcode = '22023'; end if;
  if btrim(p_email) <> '' and v_email is null then raise exception 'That email address doesn''t look right' using errcode = '22023'; end if;
  if p_profile is not null then
    if not exists (select 1 from public.user_profiles where id = p_profile) then raise exception 'No such person' using errcode = 'P0002'; end if;
    if p_phone is not null or p_email is not null then
      insert into public.profile_contacts as c (profile_id, phone, email, updated_by) values (p_profile, v_phone, v_email, v_by)
      on conflict (profile_id) do update set phone = case when p_phone is null then c.phone else v_phone end, email = case when p_email is null then c.email else v_email end, updated_at = now(), updated_by = v_by;
    end if;
    if p_diet is not null or p_diet_other is not null or p_allergies is not null then
      insert into public.user_food as f (user_id, diet, diet_other, allergies) values (p_profile, coalesce(p_diet, '{}'), nullif(btrim(p_diet_other), ''), nullif(btrim(p_allergies), ''))
      on conflict (user_id) do update set diet = coalesce(p_diet, f.diet), diet_other = case when p_diet_other is null then f.diet_other else nullif(btrim(p_diet_other), '') end,
        allergies = case when p_allergies is null then f.allergies else nullif(btrim(p_allergies), '') end, updated_at = now();
    end if;
  else
    if p_diet is not null or p_diet_other is not null or p_allergies is not null then raise exception 'Food is kept on a portal profile, and this guest has none yet' using errcode = '22023'; end if;
    if not exists (select 1 from public.stay_people where id = p_person) then raise exception 'No such guest' using errcode = 'P0002'; end if;
    if p_email is not null then update public.stay_people set email = v_email where id = p_person; end if;
    if p_phone is not null then insert into public.stay_contacts (person_id, phone) values (p_person, v_phone) on conflict (person_id) do update set phone = v_phone, updated_at = now(); end if;
  end if;
end $$;

revoke all on function public.stay_rooms_set(uuid, jsonb, boolean), public.stay_move(uuid, uuid, date, date, boolean),
  public.stay_add(text, uuid, uuid, date, date, text, boolean, text, text, boolean), public.stay_add_undo(uuid),
  public.person_details_set(uuid, uuid, text, text, text[], text, text) from public, anon;
grant execute on function public.stay_rooms_set(uuid, jsonb, boolean), public.stay_move(uuid, uuid, date, date, boolean),
  public.stay_add(text, uuid, uuid, date, date, text, boolean, text, text, boolean), public.stay_add_undo(uuid),
  public.person_details_set(uuid, uuid, text, text, text[], text, text) to authenticated, service_role;

-- ── A stay with several rooms, when something else changes it ────────────────
create or replace function private.stays_rooms_guard() returns trigger
 language plpgsql security definer set search_path to ''
as $$
begin
  if coalesce(current_setting('myconet.stay_rooms_ok', true), '') = 'yes' or not exists (select 1 from public.stay_rooms where stay_id = new.id) then return new; end if;
  if new.stage in ('left', 'not_coming') then return new; end if;
  -- Back to a request (a hold that ran out, a stay put back) or postponed: it lets go of all its rooms, after the update
  if new.stage in ('lead', 'new', 'talking', 'call_booked', 'waiting_list') or new.check_in is null then return new; end if;
  if (new.check_in, new.check_out, new.item_id) is distinct from (old.check_in, old.check_out, old.item_id) then
    raise exception 'This stay goes through several rooms: change it on the Bookings calendar' using errcode = '22023'; end if;
  return new;
end $$;
revoke all on function private.stays_rooms_guard() from public, anon, authenticated;
drop trigger if exists stays_rooms_guard on public.stays;
create trigger stays_rooms_guard before update of check_in, check_out, item_id, stage on public.stays for each row execute function private.stays_rooms_guard();

create or replace function private.stays_rooms_after() returns trigger
 language plpgsql security definer set search_path to ''
as $$
declare v_beds uuid[]; x uuid;
begin
  if coalesce(current_setting('myconet.stay_rooms_ok', true), '') = 'yes' or not exists (select 1 from public.stay_rooms where stay_id = new.id) then return null; end if;
  select array_agg(distinct booking_id) into v_beds from public.stay_rooms where stay_id = new.id and booking_id is not null;
  if new.stage in ('lead', 'new', 'talking', 'call_booked', 'waiting_list') or new.check_in is null then
    delete from public.stay_rooms where stay_id = new.id;
  elsif new.stage = 'left' and old.stage <> 'left' then
    delete from public.stay_rooms where stay_id = new.id and starts_on >= new.check_out;
    update public.stay_rooms set ends_on = new.check_out where stay_id = new.id and ends_on > new.check_out;
    perform private.stay_room_now(new.id);
  elsif new.stage = 'not_coming' and old.stage <> 'not_coming' then null;
  else return null; end if;
  -- The rooms still ahead go free or stay for whoever shares them; a room they slept in keeps its nights
  foreach x in array coalesce(v_beds, '{}') loop
    if exists (select 1 from private.stay_beds b join public.stays s on s.id = b.stay_id where b.booking_id = x and s.stage not in ('left', 'not_coming')) then
      begin perform private.booking_fit(x); exception when others then null; end;
    elsif new.stage = 'left' and exists (select 1 from public.stay_rooms where stay_id = new.id and booking_id = x) then
      perform private.stay_moves(x);
      begin
        update public.bookings k set ends_at = (r.ends_on::timestamp at time zone 'UTC') from public.stay_rooms r
         where k.id = x and r.stay_id = new.id and r.booking_id = x and k.ends_at > (r.ends_on::timestamp at time zone 'UTC') and k.starts_at < (r.ends_on::timestamp at time zone 'UTC');
      exception when others then
        insert into public.stay_events (stay_id, kind, body) values (new.id, 'warning', 'Departed early, but the bed couldn''t be shortened: free it in Bookings');
      end;
    else
      perform private.stay_moves(x);
      begin
        update public.bookings set status = 'cancelled' where id = x and status in ('pending', 'confirmed');
      exception when others then
        insert into public.stay_events (stay_id, kind, body) values (new.id, 'warning', 'A later room of this stay couldn''t be freed: free it in Bookings');
      end;
    end if;
  end loop;
  return null;
end $$;
revoke all on function private.stays_rooms_after() from public, anon, authenticated;
drop trigger if exists stays_rooms_after on public.stays;
create trigger stays_rooms_after after update on public.stays for each row execute function private.stays_rooms_after();

-- A person gets their account later: the rooms booked in their name only become theirs
create or replace function private.stays_booker_known() returns trigger
 language plpgsql security definer set search_path to ''
as $$
begin
  update public.bookings k set user_id = new.booker_id from private.stay_beds b
   where b.stay_id = new.id and k.id = b.booking_id and k.user_id is null;
  return null;
exception when others then return null;
end $$;
revoke all on function private.stays_booker_known() from public, anon, authenticated;
drop trigger if exists stays_booker_known on public.stays;
create trigger stays_booker_known after update of booker_id on public.stays for each row when (new.booker_id is not null and old.booker_id is null) execute function private.stays_booker_known();

-- Each night, "their room" becomes the next one
create or replace function private.stay_rooms_today() returns void
 language plpgsql security definer set search_path to ''
as $$
declare r record;
begin
  for r in select distinct s.id from public.stays s join public.stay_rooms x on x.stay_id = s.id where s.stage not in ('left', 'not_coming') loop
    begin perform private.stay_room_now(r.id); exception when others then raise warning 'stay % kept its room: %', r.id, sqlerrm; end;
  end loop;
end $$;
revoke all on function private.stay_rooms_today() from public, anon, authenticated;
do $$ begin
  if exists (select 1 from pg_catalog.pg_namespace where nspname = 'cron') then
    -- 06:05 UTC is five past midnight in Costa Rica
    perform cron.schedule('protopia-stay-rooms', '5 6 * * *', 'select private.stay_rooms_today()');
  end if;
end $$;

-- ── What was there before, told about several rooms ──────────────────────────
create or replace function pg_temp.edit(p_fn text, p_done text, variadic p text[]) returns void language plpgsql as $$
declare f text := pg_get_functiondef(p_fn::regprocedure); i int;
begin
  if position(p_done in f) > 0 then return; end if;
  for i in 1 .. array_length(p, 1) by 2 loop
    if position(p[i] in f) = 0 then raise exception '% differs: %', p_fn, p[i]; end if;
    f := replace(f, p[i], p[i + 1]);
  end loop;
  execute f;
end $$;

select pg_temp.edit('private.stays_follow_booking()', 'string_to_array',
  $a$if current_setting('myconet.stay_moves_bed', true) = new.id::text then return null; end if;$a$,
  $b$if new.id::text = any (string_to_array(current_setting('myconet.stay_moves_bed', true), ',')) then return null; end if;
  -- One of several rooms of a stay: its days belong to the plan, so it is changed there
  if tg_op = 'UPDATE' and (new.item_id, new.starts_at, new.ends_at, new.status) is distinct from (old.item_id, old.starts_at, old.ends_at, old.status)
     and exists (select 1 from public.stay_rooms r join public.stays s on s.id = r.stay_id where r.booking_id = new.id and s.stage not in ('left', 'not_coming')) then
    raise exception 'This room is one of several on a stay: change it on the Bookings calendar' using errcode = '22023';
  end if;
  if exists (select 1 from public.stay_rooms where booking_id = new.id) then return null; end if;$b$);

-- A stay with several rooms: stays_rooms_after looks after all of them
select pg_temp.edit('private.stays_free_bed()', 'stay_rooms',
  $a$if new.booking_id is null or new.stage is not distinct from old.stage then return null; end if;$a$,
  $b$if new.booking_id is null or new.stage is not distinct from old.stage or exists (select 1 from public.stay_rooms where stay_id = new.id) then return null; end if;$b$);

select pg_temp.edit('private.stay_let_bed_go(uuid,uuid)', 'stay_beds',
  $a$from public.stays where booking_id = p_booking and id <> p_stay and stage not in ('left', 'not_coming')$a$,
  $b$from private.stay_beds b join public.stays s on s.id = b.stay_id where b.booking_id = p_booking and s.id <> p_stay and s.stage not in ('left', 'not_coming')$b$);

select pg_temp.edit('public.stay_change_dates(uuid,date,date)', 'stay_set_rooms',
  $a$v.check_out is not distinct from p_check_out then return; end if;$a$,
  $b$v.check_out is not distinct from p_check_out then return; end if;
  -- Several rooms: the first starts and the last ends with the stay; a room that falls outside the new dates goes
  if exists (select 1 from public.stay_rooms where stay_id = p_stay) then
    perform private.stay_set_rooms(p_stay, (
      select jsonb_agg(jsonb_build_object('item', r.item_id, 'from', case when r.n = 1 then p_check_in else r.starts_on end, 'to', case when r.n = r.of then p_check_out else r.ends_on end))
        from (select x.*, row_number() over (order by starts_on) as n, count(*) over () as of from public.stay_rooms x
               where x.stay_id = p_stay and x.starts_on < p_check_out and x.ends_on > p_check_in) r));
    return;
  end if;$b$,
  $a$from public.stays where booking_id = v.booking_id and id <> p_stay and stage not in ('left', 'not_coming')$a$,
  $b$from (select t.id, b.booking_id, b.starts_on as check_in, b.ends_on as check_out, t.stage from private.stay_beds b join public.stays t on t.id = b.stay_id) t
     where booking_id = v.booking_id and id <> p_stay and stage not in ('left', 'not_coming')$b$,
  $a$perform set_config('myconet.stay_moves_bed', v.booking_id::text, true);$a$, $b$perform private.stay_moves(v.booking_id);$b$);

select pg_temp.edit('public.stay_confirm(uuid,numeric,numeric,integer,text,text,text)', 'stay_rooms',
  $a$if v_booking is not null and not exists ($a$, $b$if v_booking is not null and not exists (select 1 from public.stay_rooms where stay_id = p_stay) and not exists ($b$,
  $a$if v_booking is null then$a$, $b$if v_booking is null and not exists (select 1 from public.stay_rooms where stay_id = p_stay) then$b$);

-- Postponing clears the dates, and with them stays_rooms_after frees the other rooms
select pg_temp.edit('public.stay_postpone(uuid,text)', 'stay_moves(v_booking)',
  $a$perform set_config('myconet.stay_moves_bed', v_booking::text, true);$a$, $b$perform private.stay_moves(v_booking);$b$);

select pg_temp.edit('public.bed_board(date)', 'stay_beds',
  $a$left join public.stays st on st.booking_id = b.id and st.stage not in ('left', 'not_coming')$a$,
  $b$left join private.stay_beds sb on sb.booking_id = b.id and sb.starts_on <= v_day and sb.ends_on > v_day
      left join public.stays st on st.id = sb.stay_id and st.stage not in ('left', 'not_coming')$b$,
  $a$where b.id = st.booking_id and b.status in ('pending', 'confirmed'))$a$,
  $b$join private.stay_beds sb on sb.booking_id = b.id where sb.stay_id = st.id and sb.starts_on <= v_day and sb.ends_on > v_day and b.status in ('pending', 'confirmed'))$b$);

-- A room booking with nobody's stay on it is counted by itself; a later room of a stay is not one of those
select pg_temp.edit(f, 'stay_beds', a, b) from (values
  ('private.on_site_on(date)', 'not exists (select 1 from public.stays s where s.booking_id = b.id)', 'not exists (select 1 from private.stay_beds s where s.booking_id = b.id)'),
  ('public.stayed_months(uuid)', 'not exists (select 1 from public.stays s where s.booking_id = b.id)', 'not exists (select 1 from private.stay_beds s where s.booking_id = b.id)'),
  ('private.stay_from_booking(uuid)', 'exists (select 1 from public.stays where booking_id = v_b.id)', 'exists (select 1 from private.stay_beds where booking_id = v_b.id)'),
  ('private.stays_from_bookings(boolean)', 'not exists (select 1 from public.stays s where s.booking_id = b.id)', 'not exists (select 1 from private.stay_beds s where s.booking_id = b.id)')
) x(f, a, b) where to_regprocedure(x.f) is not null;

select pg_temp.edit('public.year_beds(date,integer)', 'stay_beds',
  $a$select s.item_id, s.check_in as a, s.check_out as z from public.stays s
     where s.item_id is not null$a$, $b$select sb.item_id, sb.starts_on as a, sb.ends_on as z from private.stay_beds sb join public.stays s on s.id = sb.stay_id
     where sb.item_id is not null$b$,
  $a$not exists (select 1 from public.stays s where s.booking_id = b.id)$a$, $b$not exists (select 1 from private.stay_beds s where s.booking_id = b.id)$b$);

select pg_temp.edit(p.oid::regprocedure::text, 'stay_beds',
  $a$select s.item_id, s.check_in as a, s.check_out as z from public.stays s where s.item_id is not null$a$,
  $b$select sb.item_id, sb.starts_on as a, sb.ends_on as z from private.stay_beds sb join public.stays s on s.id = sb.stay_id where sb.item_id is not null$b$,
  $a$not exists (select 1 from public.stays s where s.booking_id = b.id)$a$, $b$not exists (select 1 from private.stay_beds s where s.booking_id = b.id)$b$)
  from pg_proc p where p.pronamespace = 'private'::regnamespace and p.proname = 'brain_value';

select pg_temp.edit('private.campers(date,date,uuid,uuid)', 'stay_beds',
  'join public.stays s on s.id = p.stay_id', 'join private.stay_beds s on s.stay_id = p.stay_id', 's.id is distinct from p_except', 's.stay_id is distinct from p_except',
  $a$exists (select 1 from public.stays s where s.booking_id = b.id)$a$, $b$exists (select 1 from private.stay_beds s where s.booking_id = b.id)$b$);

-- ── WhatsApp and AI apps ─────────────────────────────────────────────────────
insert into private.hub_actions (name, fn, about, looks, ask, after) values
 ('stay_move', 'public.stay_move', 'move someone to another room or bed: p_stay, p_item (booking_items; leave null for no room), p_from the day they move (left out: the whole stay, or today for someone already here), p_to if they go back to their old room on that day. Call it once per move for room, then room, then room. A taken room is refused with who is there; p_share true only when they said they share it. See bed_board first', false, true, 'The guest hasn''t been told about the room.'),
 ('stay_rooms', 'public.stay_rooms_set', 'the whole room plan of a stay at once: p_rooms [{"item": booking_items id or null, "from": date, "to": date}, …], one after the other without holes; the first from and the last to are the dates of the stay', false, true, 'The guest hasn''t been told about the room.'),
 ('stay_add', 'public.stay_add', 'put someone on the bookings calendar: p_profile for someone on the portal, or p_name alone for someone who isn''t yet (no email or account needed). p_check_in, p_check_out (left out: open end), p_item their room if known, p_type guest, digital_nomad, volunteer, apprentice, event, team or staff. If it asks whether it is the same person as someone else, ask; p_new true means someone new', false, true, 'They haven''t been written to.'),
 ('person_details', 'public.person_details_set', 'change someone''s phone, email, diet or allergies: p_profile, or p_person for a guest without a profile. What you leave out stays; an empty text clears it', false, true, null)
on conflict (name) do update set fn = excluded.fn, about = excluded.about, looks = excluded.looks, ask = excluded.ask, after = excluded.after;
insert into private.hub_tables (name, about, hide, ops, ask, cols, after) values
 ('stay_rooms', 'the rooms of a stay that goes through more than one, in order (a stay with one room has it in stays.item_id). Change them with stay_move', '{}', '{}', '{}', '{}', null)
on conflict (name) do update set about = excluded.about;
update private.hub_actions set about = 'give a booked stay without a bed the best free one of its kind, or p_item. For another room use stay_move' where name = 'stay_assign_bed';
update private.hub_actions set about = 'change the arrival or leaving day of a confirmed or running stay; its room goes with it' where name = 'stay_change_dates';
update private.hub_tables set cols = array_remove(cols, 'item_id'), about = 'every stay and booking request, by stage; ref like PROTO-1234; guests are in stay_people. For a room use stay_move, for dates stay_change_dates. To cancel one: stage not_coming, closed_as cancelled, closed_at now' where name = 'stays';
select pg_temp.edit('private.hub_change(uuid,jsonb,boolean)', 'stay_move', 'use stay_change_dates for its dates and stay_assign_bed for its bed', 'use stay_change_dates for its dates and stay_move for its room')
 where to_regprocedure('private.hub_change(uuid,jsonb,boolean)') is not null;
