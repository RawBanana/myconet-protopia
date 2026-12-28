-- A checklist for every guest (Roux, 28 Dec 2026): what needs to happen for each person who stays, before they come, on the day,
-- while they're here and when they go. Some of it the portal does by itself; the rest is given to a person, on their Today.
--
--   guest_steps          the standard list, set by the team. how:
--                          portal   the portal already does or knows it; `key` says what is checked. Only read here:
--                                   the messages themselves are switched on and off where they always were
--                          message  a WhatsApp text sent by itself on its day. Off until an admin writes it and turns it on
--                          person   someone does it: always the same person, or whoever welcomes this guest
--                        A step with stay_id is only for that stay
--   guest_step_marks     done, skipped or given to someone, per stay
--   guest_step_messages  what was sent, once per stay and number
--
-- A step counts from the day it was set (`since`), so nobody already here gets a list of things that should have happened.
-- Safe to run again: steps the team changed stay as they are.

begin;
set local lock_timeout = '5s';

create table if not exists public.guest_steps (
  id         uuid primary key default gen_random_uuid(),
  key        text unique,
  stay_id    uuid references public.stays(id) on delete cascade,
  title      text not null check (length(btrim(title)) between 2 and 120),
  note       text check (length(note) <= 600),
  how        text not null check (how in ('portal', 'message', 'person')),
  anchor     text not null check (anchor in ('arrival', 'departure')),
  -- Days from the anchor: -1 the day before, 0 the day itself, 6 the seventh day here
  days       smallint not null check (days between -90 and 180),
  -- For whom; empty: everyone who stays
  types      text[] not null default '{}' check (types <@ array['guest', 'digital_nomad', 'volunteer', 'apprentice', 'event', 'camper']::text[]),
  -- person: always them. Null: whoever welcomes the guest
  owner_id   uuid references public.user_profiles(id) on delete set null,
  message    text check (length(message) <= 1024),
  template   text check (template ~ '^[a-z0-9_]{1,200}$'),
  active     boolean not null default true,
  since      date not null default private.community_today(),
  removed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_by uuid references public.user_profiles(id) on delete set null,
  check ((how = 'portal') = (key is not null and key !~ '^own:')),
  check (how <> 'message' or not active or nullif(btrim(message), '') is not null)
);
create index if not exists guest_steps_stay on public.guest_steps (stay_id) where stay_id is not null;

create table if not exists public.guest_step_marks (
  stay_id  uuid not null references public.stays(id) on delete cascade,
  step_id  uuid not null references public.guest_steps(id) on delete cascade,
  state    text check (state in ('done', 'skipped')),
  owner_id uuid references public.user_profiles(id) on delete set null,
  by_id    uuid references public.user_profiles(id) on delete set null,
  at       timestamptz not null default now(),
  primary key (stay_id, step_id)
);
create index if not exists guest_step_marks_step on public.guest_step_marks (step_id);

create table if not exists public.guest_step_messages (
  id         uuid primary key default gen_random_uuid(),
  stay_id    uuid not null references public.stays(id) on delete cascade,
  step_id    uuid not null references public.guest_steps(id) on delete cascade,
  person_id  uuid references public.stay_people(id) on delete set null,
  phone      text not null check (phone ~ '^[0-9]{6,16}$'),
  body       text not null,
  message_id uuid,
  created_at timestamptz not null default now(),
  unique (stay_id, step_id, phone)
);
create index if not exists guest_step_messages_step on public.guest_step_messages (step_id);

-- Nobody reads or writes these directly: the functions below decide who sees and changes what
do $$
declare t text;
begin
  foreach t in array array['guest_steps', 'guest_step_marks', 'guest_step_messages'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
  perform private.watch_for_portal('guest_steps');
  perform private.watch_for_portal('guest_step_marks');
end $$;

-- ── What the portal knows ────────────────────────────────────────────────────
-- done, or not, or null when it doesn't apply to this stay; why: what stands in the way, in words
create or replace function private.guest_message_state(p_any boolean, p_failed boolean, p_phone boolean)
 returns table (done boolean, why text) language sql immutable set search_path to ''
as $$ select coalesce(p_any, false) and not coalesce(p_failed, false),
             case when coalesce(p_failed, false) then 'WhatsApp could not deliver it' when not p_phone then 'No phone number on file' end $$;

create or replace function private.guest_step_check(p_key text, s public.stays)
 returns table (done boolean, why text)
 language plpgsql stable security definer set search_path to ''
as $$
declare v_any boolean; v_failed boolean; v_phone boolean; v_email boolean; o record; v_profile uuid;
begin
  case p_key
    when 'agreements' then return query select s.agreed_at is not null, null::text;
    when 'bed' then return query select s.booking_id is not null, null::text;
    when 'still_coming' then return query select s.still_coming_at is not null or s.arrived_at is not null, null::text;
    when 'host' then return query select exists (select 1 from public.welcomes w where w.stay_id = s.id), null::text;
    when 'arrived' then return query select s.arrived_at is not null, null::text;
    when 'deposit', 'paid' then
      -- Money handled outside the portal, or no price agreed: nothing to check here
      if s.booked_before or s.total_amount is null then return query select null::boolean, null::text; return; end if;
      select * into o from private.stay_owed(s.id);
      return query select case when p_key = 'paid' then o.owed <= 0 else o.owed <= 0 or (o.paid > 0 and o.paid >= coalesce(s.deposit_amount, 0)) end,
                          case when o.claim_id is not null then 'They say they paid: check it arrived' end;
    when 'getting_here', 'thanks' then
      v_email := exists (select 1 from public.stay_people p where p.stay_id = s.id and p.is_booker and p.email is not null);
      return query select exists (select 1 from public.stay_events e where e.stay_id = s.id and e.data->>'job' = case p_key when 'thanks' then 'after_stay' else 'before_arrival' end),
                          case when not v_email then 'No email on file' end;
    when 'food' then
      select p.profile_id into v_profile from public.stay_people p where p.stay_id = s.id order by p.is_booker desc, p.sort_order limit 1;
      if v_profile is null then return query select false, 'No profile to keep it on yet'::text; return; end if;
      return query select exists (select 1 from public.user_food f where f.user_id = v_profile and (cardinality(f.diet) > 0 or nullif(btrim(f.allergies), '') is not null)), null::text;
    when 'community_invite', 'bed_message' then
      v_phone := exists (select 1 from public.stay_people p join public.stay_contacts c on c.person_id = p.id where p.stay_id = s.id and not p.is_child and c.phone is not null);
      if p_key = 'community_invite' then
        select count(*) > 0, bool_and(coalesce(m.status = 'failed', false)) into v_any, v_failed
          from public.whatsapp_community_invites i left join public.whatsapp_messages m on m.id = i.message_id where i.stay_id = s.id;
      else
        select count(*) > 0, bool_and(coalesce(m.status = 'failed', false)) into v_any, v_failed
          from public.whatsapp_bed_messages i left join public.whatsapp_messages m on m.id = i.message_id where i.stay_id = s.id;
      end if;
      return query select * from private.guest_message_state(v_any, v_failed, v_phone);
    else return query select null::boolean, null::text;
  end case;
end $$;

create or replace function private.guest_message_check(p_step uuid, p_stay uuid)
 returns table (done boolean, why text) language sql stable security definer set search_path to ''
as $$
  select z.done, z.why
    from (select count(*) > 0 as sent, bool_and(coalesce(q.status = 'failed', false)) as failed from public.guest_step_messages x
            left join public.whatsapp_messages q on q.id = x.message_id where x.stay_id = p_stay and x.step_id = p_step) y
    cross join lateral private.guest_message_state(y.sent, y.failed,
      exists (select 1 from public.stay_people p join public.stay_contacts k on k.person_id = p.id where p.stay_id = p_stay and not p.is_child and k.phone is not null)) z
$$;

-- What kind of stay, as the stay page says it (m20-stays/lib/guest-type.ts), and Camper for a campsite
create or replace function private.guest_types(s public.stays)
 returns text[] language sql stable security definer set search_path to ''
as $$
  select array[coalesce((select f.guest_type from public.stay_staff f where f.stay_id = s.id),
                        case when coalesce(s.hours_per_week, 0) >= 10 then 'volunteer' when s.check_out - s.check_in >= 28 then 'digital_nomad' else 'guest' end)]
      || case when exists (select 1 from public.booking_items i where i.id = s.item_id and 'campsite' = any (i.tags)) then array['camper'] else '{}'::text[] end
$$;

-- ── One stay's checklist ─────────────────────────────────────────────────────
-- state: done, skipped, open (its day hasn't passed) or late
create or replace function private.guest_checklist_of(s public.stays)
 returns table (step_id uuid, key text, title text, note text, how text, anchor text, days smallint, own boolean, due date, state text, why text, owner_id uuid, by_id uuid, at timestamptz)
 language sql stable security definer set search_path to ''
as $$
  with t as (select private.community_today() as today, private.guest_types(s) as types),
  st as (
    select g.*, case g.anchor when 'arrival' then
             -- Approved close to its day: three days to do it (a message goes the same day), never past the arrival
             case when g.days < 0 then least(greatest(s.check_in + g.days, (coalesce(s.decided_at, s.created_at) at time zone 'America/Costa_Rica')::date + case g.how when 'message' then 0 else 3 end), s.check_in) else s.check_in + g.days end
           else s.check_out + g.days end as due
      from public.guest_steps g, t
     where g.removed_at is null and g.active and s.check_in is not null and s.dates_pending_since is null
       and s.stage in ('confirmed', 'deposit_paid', 'fully_paid', 'arriving', 'on_site', 'left')
       and (g.stay_id = s.id or g.stay_id is null and not (t.types && array['team', 'staff']) and (g.types = '{}' or g.types && t.types))
  )
  select st.id, st.key, st.title, st.note, st.how, st.anchor, st.days, st.stay_id is not null, st.due,
         case when m.state is not null then m.state when c.done then 'done' when st.due < t.today then 'late' else 'open' end,
         case when m.state is null and not coalesce(c.done, false) then c.why end,
         case when st.how = 'person' then coalesce(m.owner_id, st.owner_id, w.profile_id) end,
         case when m.state is not null then m.by_id end, case when m.state is not null then m.at end
    from st cross join t
    left join public.guest_step_marks m on m.stay_id = s.id and m.step_id = st.id
    left join public.welcomes w on w.stay_id = s.id
    left join lateral (select x.done, x.why from private.guest_step_check(st.key, s) x where st.how = 'portal'
                       union all select x.done, x.why from private.guest_message_check(st.id, s.id) x where st.how = 'message') c on true
   where st.due is not null
     -- Doesn't apply to this stay (no price here, for example)
     and not (st.how = 'portal' and c.done is null and m.state is null)
     -- They've left by then, or it's a step for leaving that would fall before they came
     and (st.anchor = 'departure' or st.days <= 0 or s.check_out is null or st.due < s.check_out)
     and (st.anchor = 'arrival' or st.due >= s.check_in)
     -- From before the step existed: only what is done
     and (st.due >= st.since or m.state is not null or coalesce(c.done, false))
$$;
revoke all on function private.guest_message_state(boolean, boolean, boolean), private.guest_step_check(text, public.stays), private.guest_message_check(uuid, uuid),
  private.guest_types(public.stays), private.guest_checklist_of(public.stays) from public, anon, authenticated;

-- The checklist on a guest's page and their stay: admins and the hospitality lead
create or replace function public.guest_checklist(p_stay uuid)
 returns jsonb language sql stable security definer set search_path to ''
as $$
  select case when coalesce(private.stays_host(), false) then
    (select coalesce(jsonb_agg(jsonb_build_object('id', c.step_id, 'key', c.key, 'title', c.title, 'note', c.note, 'how', c.how, 'anchor', c.anchor, 'days', c.days, 'own', c.own,
              'due', c.due, 'state', c.state, 'why', c.why, 'owner', c.owner_id, 'owner_name', case when c.owner_id is not null then private.first_name(c.owner_id) end,
              'mine', coalesce(c.owner_id = (select auth.uid()), false), 'by', case when c.by_id is not null then private.first_name(c.by_id) end, 'at', c.at)
              order by c.due, c.anchor, c.days, array_position(array['portal', 'message', 'person'], c.how), c.title), '[]')
       from public.stays s cross join lateral private.guest_checklist_of(s) c where s.id = p_stay)
  end
$$;

-- For Today: what someone does with a guest today, tomorrow or should have done. Yours; for the hosting team also what
-- nobody has, and what didn't happen by itself. Arrivals nobody welcomes, "Still coming?" and arrivals to confirm have
-- their own place on Today
create or replace function public.guest_today()
 returns jsonb language plpgsql stable security definer set search_path to ''
as $$
declare me uuid := (select auth.uid()); host boolean := coalesce((select private.stays_host()), false); d date := private.community_today();
begin
  if me is null or not (host or coalesce(private.accepted_person(me), false)) then return '[]'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('stay', s.id, 'step', c.step_id, 'title', c.title, 'note', c.note, 'how', c.how, 'due', c.due, 'state', c.state, 'why', c.why,
              'mine', coalesce(c.owner_id = me, false), 'names', n.names, 'href', case when host then '/admin/stays/' || s.id end) order by (c.owner_id = me) desc nulls last, c.due, n.names, c.title), '[]')
    from public.stays s
    cross join lateral (select string_agg(coalesce(nullif(btrim(u.first_name), ''), btrim(p.first_name)), ' and ' order by p.is_booker desc, p.sort_order) as names
                          from public.stay_people p left join public.user_profiles u on u.id = p.profile_id where p.stay_id = s.id and not p.is_child) n
    cross join lateral private.guest_checklist_of(s) c
   where s.stage in ('confirmed', 'deposit_paid', 'fully_paid', 'arriving', 'on_site', 'left')
     and s.check_in <= d + 60 and coalesce(s.check_out, d) >= d - 14
     and not exists (select 1 from public.stay_people p join public.presence t on t.profile_id = p.profile_id where p.stay_id = s.id and t.presence = 'test')
     and c.state in ('open', 'late') and c.due between d - 14 and d + 1
     and (c.how = 'person' and (c.owner_id = me or host and c.owner_id is null)
       or c.how <> 'person' and host and (c.state = 'late' or c.why like 'WhatsApp could not%') and c.due >= d - 7
          and coalesce(c.key, '') not in ('still_coming', 'host', 'arrived')));
end $$;


-- Done, skipped, or null to take it back. The hosting team, or the person it was given to
create or replace function public.guest_step_mark(p_stay uuid, p_step uuid, p_state text)
 returns void language plpgsql security definer set search_path to ''
as $$
declare me uuid := (select auth.uid()); v_owner uuid; v_title text; v_found boolean;
begin
  if me is null or p_state is not null and p_state not in ('done', 'skipped') then raise exception 'Choose done or skipped' using errcode = '22023'; end if;
  select c.owner_id, c.title, true into v_owner, v_title, v_found
    from public.stays s cross join lateral private.guest_checklist_of(s) c where s.id = p_stay and c.step_id = p_step;
  if not (coalesce((select private.stays_host()), false) or coalesce(v_owner = me, false)) then
    raise exception 'Only the hosting team, or whoever has this, can change it' using errcode = '42501';
  end if;
  if v_found is null then raise exception 'This step isn''t on their checklist any more' using errcode = 'P0002'; end if;
  insert into public.guest_step_marks (stay_id, step_id, state, by_id) values (p_stay, p_step, p_state, me)
  on conflict (stay_id, step_id) do update set state = excluded.state, by_id = me, at = now();
  insert into public.stay_events (stay_id, by, kind, body, data)
  values (p_stay, me, 'note', 'Checklist: ' || v_title || case p_state when 'done' then ', done' when 'skipped' then ', skipped' else ', to do again' end, jsonb_build_object('guest_step', p_step));
end $$;

-- Gives one guest's step to someone; null: back to whoever has it by default
create or replace function public.guest_step_give(p_stay uuid, p_step uuid, p_owner uuid)
 returns void language plpgsql security definer set search_path to ''
as $$
declare me uuid := (select auth.uid());
begin
  if not coalesce((select private.stays_host()), false) then raise exception 'Only the hosting team can give this to someone' using errcode = '42501'; end if;
  if p_owner is not null and not coalesce(private.accepted_person(p_owner), false) then raise exception 'Choose someone who is part of the community now' using errcode = '22023'; end if;
  insert into public.guest_step_marks (stay_id, step_id, owner_id, by_id) values (p_stay, p_step, p_owner, me)
  on conflict (stay_id, step_id) do update set owner_id = excluded.owner_id;
end $$;

-- ── Setting the standard list ────────────────────────────────────────────────
create or replace function public.guest_steps_list()
 returns jsonb language sql stable security definer set search_path to ''
as $$
  select case when coalesce(private.stays_host(), false) then
    (select coalesce(jsonb_agg(jsonb_build_object('id', g.id, 'key', g.key, 'title', g.title, 'note', g.note, 'how', g.how, 'anchor', g.anchor, 'days', g.days, 'types', g.types,
              'owner', g.owner_id, 'owner_name', case when g.owner_id is not null then private.first_name(g.owner_id) end, 'message', g.message, 'template', g.template, 'active', g.active)
              order by g.anchor, g.days, array_position(array['portal', 'message', 'person'], g.how), g.title), '[]')
       from public.guest_steps g where g.stay_id is null and g.removed_at is null)
  end
$$;

-- Adds or changes one step. The hosting team; what is sent to guests, only an admin. What isn't in p stays as it was
create or replace function public.guest_step_save(p jsonb)
 returns uuid language plpgsql security definer set search_path to ''
as $$
declare me uuid := (select auth.uid()); g public.guest_steps; n public.guest_steps; v_new boolean := p->>'id' is null;
begin
  if not coalesce((select private.stays_host()), false) then raise exception 'Only the hosting team can change the checklist' using errcode = '42501'; end if;
  if not v_new then
    select * into g from public.guest_steps where id = (p->>'id')::uuid and removed_at is null for update;
    if g.id is null then raise exception 'Someone removed this step' using errcode = 'P0002'; end if;
  else
    g.how := coalesce(p->>'how', 'person'); g.anchor := 'arrival'; g.days := 0; g.types := '{}'; g.active := g.how = 'person'; g.stay_id := (p->>'stay')::uuid;
    if g.how = 'portal' then raise exception 'The portal''s own steps are fixed' using errcode = '22023'; end if;
    if g.stay_id is not null and g.how <> 'person' then raise exception 'A step for one guest is done by a person' using errcode = '22023'; end if;
  end if;
  n := g;
  if p ? 'title' then n.title := btrim(p->>'title'); end if;
  if p ? 'note' then n.note := nullif(btrim(p->>'note'), ''); end if;
  if p ? 'active' then n.active := (p->>'active')::boolean; end if;
  -- When and for whom the portal does its own steps isn't decided here
  if g.how <> 'portal' then
    if p ? 'anchor' then n.anchor := p->>'anchor'; end if;
    if p ? 'days' then n.days := (p->>'days')::smallint; end if;
    if p ? 'types' then n.types := array(select distinct x from jsonb_array_elements_text(p->'types') x order by 1); end if;
    if p ? 'owner' then n.owner_id := (p->>'owner')::uuid; end if;
    if p ? 'message' then n.message := nullif(btrim(p->>'message'), ''); end if;
    if p ? 'template' then n.template := nullif(btrim(p->>'template'), ''); end if;
  end if;
  if coalesce(length(n.title), 0) < 2 then raise exception 'Give the step a name' using errcode = '22023'; end if;
  if n.owner_id is not null and n.owner_id is distinct from g.owner_id and not coalesce(private.accepted_person(n.owner_id), false) then
    raise exception 'Choose someone who is part of the community now' using errcode = '22023';
  end if;
  if g.how = 'message' then
    if not coalesce((select private.stays_admin()), false) then raise exception 'Only an admin can change what is sent to guests' using errcode = '42501'; end if;
    if n.active and n.message is null then raise exception 'Write the message before you turn it on' using errcode = '22023'; end if;
  end if;
  -- Turned on, or moved to another day: counts from today, so nobody here gets an old step or an old message
  if v_new or n.active and not g.active or (n.anchor, n.days) is distinct from (g.anchor, g.days) or not (n.types <@ g.types) then n.since := private.community_today(); end if;
  if v_new then
    insert into public.guest_steps (stay_id, title, note, how, anchor, days, types, owner_id, message, template, active, since, updated_by)
    values (n.stay_id, n.title, n.note, n.how, n.anchor, n.days, n.types, n.owner_id, n.message, n.template, n.active, n.since, me) returning id into n.id;
  else
    update public.guest_steps set title = n.title, note = n.note, anchor = n.anchor, days = n.days, types = n.types, owner_id = n.owner_id, message = n.message, template = n.template,
      active = n.active, since = n.since, updated_by = me where id = n.id;
  end if;
  return n.id;
end $$;

-- Takes a step away, or puts it back (Undo). The portal's own can be hidden, not removed
create or replace function public.guest_step_remove(p_id uuid, p_back boolean default false)
 returns void language plpgsql security definer set search_path to ''
as $$
declare g public.guest_steps;
begin
  select * into g from public.guest_steps where id = p_id;
  if not coalesce((select private.stays_host()), false) or g.how = 'message' and not coalesce((select private.stays_admin()), false) then
    raise exception 'Only the hosting team can change the checklist' using errcode = '42501';
  end if;
  if g.how = 'portal' then raise exception 'The portal does this by itself: hide it instead' using errcode = '22023'; end if;
  update public.guest_steps set removed_at = case when p_back then null else now() end, updated_by = (select auth.uid()) where id = p_id;
end $$;

-- ── The messages of the checklist ────────────────────────────────────────────
-- From 10:00 to 20:00 on their day, once per stay and number. Without an approved template WhatsApp only takes a message
-- within 24 hours of the guest writing, so until then it isn't sent and the step shows as late
create or replace function private.guest_step_sweep()
 returns int language plpgsql security definer set search_path to ''
as $$
declare r record; v_row uuid; v_text text; v_now timestamp; n int := 0;
begin
  if not exists (select 1 from public.guest_steps where how = 'message' and active and removed_at is null) then return 0; end if;
  v_now := now() at time zone coalesce((select timezone from public.whatsapp_team_settings where id), 'America/Costa_Rica');
  if v_now::time not between '10:00' and '20:00' then return 0; end if;
  for r in
    select distinct on (s.id, c.step_id, f.phone) s.id as stay_id, c.step_id, p.id as person_id, btrim(p.first_name) as name, f.phone, g.message, g.template
      from public.stays s cross join lateral private.guest_checklist_of(s) c
      join public.guest_steps g on g.id = c.step_id
      join public.stay_people p on p.stay_id = s.id and not p.is_child
      join public.stay_contacts k on k.person_id = p.id and k.phone is not null
      cross join lateral (select regexp_replace(k.phone, '[^0-9]', '', 'g') as phone) f
     where c.how = 'message' and c.due = v_now::date and c.state = 'open' and s.closed_as is null
       and s.check_in <= v_now::date + 90 and coalesce(s.check_out, v_now::date) >= v_now::date - 180
     order by s.id, c.step_id, f.phone, p.is_booker desc, p.sort_order
  loop
    begin
      if exists (select 1 from public.guest_step_messages x where x.stay_id = r.stay_id and x.step_id = r.step_id and x.phone = r.phone) then continue; end if;
      if not private.whatsapp_team_may_send(r.phone) or r.template is null and not private.whatsapp_team_window_open(r.phone) then continue; end if;
      v_text := replace(r.message, '{name}', r.name);
      insert into public.guest_step_messages (stay_id, step_id, person_id, phone, body) values (r.stay_id, r.step_id, r.person_id, r.phone, v_text) returning id into v_row;
      update public.guest_step_messages set message_id = private.whatsapp_team_queue(v_row, r.phone, v_text, r.template, 'en', array[r.name]) where id = v_row;
      n := n + 1;
    exception when others then raise warning 'guest step % for stay %: %', r.step_id, r.stay_id, sqlerrm;
    end;
  end loop;
  return n;
end $$;
revoke all on function private.guest_step_sweep() from public, anon, authenticated;
select cron.schedule('protopia-guest-steps', '7-59/10 * * * *', 'select private.guest_step_sweep()');

revoke all on function public.guest_checklist(uuid), public.guest_today(), public.guest_step_mark(uuid, uuid, text), public.guest_step_give(uuid, uuid, uuid),
  public.guest_steps_list(), public.guest_step_save(jsonb), public.guest_step_remove(uuid, boolean) from public, anon;
grant execute on function public.guest_checklist(uuid), public.guest_today(), public.guest_step_mark(uuid, uuid, text), public.guest_step_give(uuid, uuid, uuid),
  public.guest_steps_list(), public.guest_step_save(jsonb), public.guest_step_remove(uuid, boolean) to authenticated;

-- ── The first list ───────────────────────────────────────────────────────────
-- key own:… only so that running this again doesn't add them twice
insert into public.guest_steps (key, title, note, how, anchor, days, types, active) values
  ('agreements',       'Community agreements accepted', null, 'portal', 'arrival', -7, '{}', true),
  ('deposit',          'Deposit paid', null, 'portal', 'arrival', -7, '{}', true),
  ('bed',              'Bed or room booked', null, 'portal', 'arrival', -7, '{}', true),
  ('own:call',         'Video call to get to know them', '30 minutes. Does it fit, both ways?', 'person', 'arrival', -14, '{volunteer,apprentice}', true),
  ('paid',             'Everything paid', 'They get a reminder by email 3 and 2 days before.', 'portal', 'arrival', -1, '{}', true),
  ('still_coming',     'Checked that they’re still coming', null, 'portal', 'arrival', -1, '{}', true),
  ('host',             'Someone will welcome them', null, 'portal', 'arrival', -1, '{}', true),
  ('getting_here',     'How to get here, by email', null, 'portal', 'arrival', -1, '{}', true),
  ('community_invite', 'Link to the community chat, on WhatsApp', null, 'portal', 'arrival', -1, '{}', true),
  ('own:house_rules',  'House rules, on WhatsApp', null, 'message', 'arrival', -1, '{}', false),
  ('bed_message',      'Which bed is theirs, on WhatsApp', null, 'portal', 'arrival', 0, '{}', true),
  ('arrived',          'Arrival confirmed', null, 'portal', 'arrival', 0, '{}', true),
  ('food',             'Diet and allergies known', null, 'portal', 'arrival', 0, '{}', true),
  ('own:walk',         'Show them around', '20 minutes, before dark.', 'person', 'arrival', 0, '{}', true),
  ('own:meet',         'Sit down together', 'In person: how they slept, what’s missing, and what they’d love to do here.', 'person', 'arrival', 1, '{}', true),
  ('own:hours',        'Agree their hours and what they’ll take on', null, 'person', 'arrival', 2, '{volunteer,apprentice}', true),
  ('own:week',         'Ask what’s working and what isn’t', null, 'person', 'arrival', 6, '{}', true),
  ('own:surf',         'Surf day', null, 'person', 'arrival', 8, '{}', false),
  ('own:ride',         'Check their ride and what’s still to pay', null, 'person', 'departure', -1, '{}', true),
  ('own:leave',        'Say goodbye: key back, bed stripped', null, 'person', 'departure', 0, '{}', true),
  ('thanks',           'Thank you and the review link, by email', null, 'portal', 'departure', 1, '{}', true)
on conflict (key) do nothing;

notify pgrst, 'reload schema';
commit;
