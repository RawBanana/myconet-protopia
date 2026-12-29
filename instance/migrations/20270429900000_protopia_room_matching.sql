-- Protopia: rooms are matched to people by the portal, by itself or after approval, looking at everyone's stay together
-- so that people change rooms as little as possible (Roux, 29 Dec 2026).
--
-- The working out is in the portal (web/src/modules/m20-stays/lib/match-rooms.ts, with AI only to choose between answers
-- that are all possible, and to say why). Here:
--   * public.room_match_settings: for each kind of change, by itself (auto), ask first (ask) or not at all (off):
--       give   a free bed for someone booked who has none and hasn't arrived       starts as auto
--       later  rooms change before anyone arrives, also swaps between guests       starts as ask
--       here   the room of someone on site                                         starts as ask
--   * public.room_suggestions: each one with every move in it (was, now), why, and what became of it.
--   * public.room_suggestion_apply / _undo: all moves of a suggestion or none, through private.stay_set_rooms, which
--     books every room. Refused when anything changed since. Prices and dates never change, nobody is written to.
--   * A job every ten minutes asks the portal to look again, only when a stay or a room booking has changed.
-- Needs 20270330900000_protopia_stay_rooms.sql. Safe to run again.
begin;

create table if not exists public.room_match_settings (
  id boolean primary key default true check (id),
  give text not null default 'auto' check (give in ('auto', 'ask', 'off')),
  later text not null default 'ask' check (later in ('auto', 'ask', 'off')),
  here text not null default 'ask' check (here in ('auto', 'ask', 'off')),
  ai boolean not null default true,
  -- What the bookings looked like when the portal last looked, and when it was last asked to
  seen text, seen_at timestamptz, asked_at timestamptz,
  updated_at timestamptz not null default now(), updated_by uuid references public.user_profiles(id) on delete set null
);
insert into public.room_match_settings (id) values (true) on conflict (id) do nothing;

create table if not exists public.room_suggestions (
  id uuid primary key default gen_random_uuid(),
  for_stay uuid not null references public.stays(id) on delete cascade,
  kind text not null check (kind in ('give', 'later', 'here')),
  -- [{"stay": uuid, "was": [{"item", "from", "to"}], "now": [...]}], the one it is for first. Empty: only a problem
  moves jsonb not null default '[]' check (jsonb_typeof(moves) = 'array'),
  -- kind: nobody said what kind of room. none: no bed of that kind. dates: only other dates would help. best: asked for, and it can't be better
  problem text check (problem in ('kind', 'none', 'dates', 'best')),
  want text, why text check (length(why) <= 600), by_ai boolean not null default false,
  hints jsonb not null default '{}',
  changes_now smallint not null default 0, changes smallint not null default 0,
  was_key text not null, moves_key text not null,
  status text not null default 'open' check (status in ('open', 'done', 'no', 'old', 'undone')),
  asked_by uuid references public.user_profiles(id) on delete set null,
  by_itself boolean not null default false,
  created_at timestamptz not null default now(),
  decided_at timestamptz, decided_by uuid references public.user_profiles(id) on delete set null,
  check ((problem is null) = (jsonb_array_length(moves) > 0))
);
create unique index if not exists room_suggestions_one_open on public.room_suggestions (for_stay) where status = 'open';
create index if not exists room_suggestions_recent on public.room_suggestions (status, decided_at desc);

-- "Keep their room": never moved for someone else
create table if not exists public.room_keeps (
  stay_id uuid primary key references public.stays(id) on delete cascade,
  created_at timestamptz not null default now(), by uuid references public.user_profiles(id) on delete set null
);
-- Asked for on WhatsApp ("find Jo one room"): the portal answers with a suggestion
create table if not exists public.room_asks (
  stay_id uuid primary key references public.stays(id) on delete cascade,
  want text, created_at timestamptz not null default now(), by uuid references public.user_profiles(id) on delete set null
);

do $$ declare t text; begin
  foreach t in array array['room_match_settings', 'room_suggestions', 'room_keeps', 'room_asks'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
    execute format('drop policy if exists "room matching: the team reads" on public.%I', t);
    execute format('create policy "room matching: the team reads" on public.%I for select to authenticated using ((select private.stays_host()))', t);
  end loop;
  if to_regprocedure('private.watch_for_portal(text)') is not null then perform private.watch_for_portal('room_suggestions'); end if;
end $$;

-- ── Making a suggestion, all of it or nothing ────────────────────────────────
-- Several people can swap in a circle, so no order works at first: then someone who hasn't arrived waits without a room
-- for a moment. Everything is in one transaction, so nobody sees it.
create or replace function private.rooms_plan_key(p_plan jsonb) returns text
 language sql immutable set search_path to ''
as $$ select coalesce(string_agg(coalesce(e->>'item', '') || '|' || (e->>'from') || '|' || (e->>'to'), ',' order by e->>'from'), '') from jsonb_array_elements(p_plan) e $$;
revoke all on function private.rooms_plan_key(jsonb) from public, anon, authenticated;

create or replace function private.rooms_make(p_moves jsonb, p_from text, p_to text) returns void
 language plpgsql security definer set search_path to ''
as $$
declare
  m jsonb; v_todo jsonb := p_moves; v_left jsonb; v_parked uuid[] := '{}'; v_id uuid; v_moved boolean; v_err text; s public.stays;
  v_today date := private.community_today(); v_turns int := 0;
begin
  if p_from not in ('was', 'now') or p_to not in ('was', 'now') then raise exception 'was or now' using errcode = '22023'; end if;
  -- Always in the same order, so two people pressing at once can't wait for each other
  perform 1 from public.stays where id in (select (e->>'stay')::uuid from jsonb_array_elements(p_moves) e) order by id for update;
  for m in select e from jsonb_array_elements(p_moves) e loop
    v_id := (m->>'stay')::uuid;
    select * into s from public.stays where id = v_id;
    if s.id is null or s.stage not in ('confirmed', 'deposit_paid', 'fully_paid', 'arriving', 'on_site')
       or private.rooms_plan_key(private.stay_plan(v_id)) <> private.rooms_plan_key(m->p_from) then
      raise exception '%''s stay changed since this was worked out', private.stay_who(v_id) using errcode = '40001'; end if;
    -- The same nights, and nights already slept stay where they were slept
    if (select min(e->>'from') || max(e->>'to') from jsonb_array_elements(m->p_from) e) is distinct from (select min(e->>'from') || max(e->>'to') from jsonb_array_elements(m->p_to) e) then
      raise exception 'A suggestion never changes someone''s dates' using errcode = '22023'; end if;
    if exists (select 1 from generate_series(s.check_in, least(v_today, s.check_out) - 1, interval '1 day') g(d)
                where (select e->>'item' from jsonb_array_elements(m->p_from) e where (e->>'from')::date <= g.d and (e->>'to')::date > g.d)
                   is distinct from (select e->>'item' from jsonb_array_elements(m->p_to) e where (e->>'from')::date <= g.d and (e->>'to')::date > g.d)) then
      raise exception '% has slept there already: ask for a new suggestion', private.stay_who(v_id) using errcode = '40001'; end if;
  end loop;

  while jsonb_array_length(v_todo) > 0 loop
    v_turns := v_turns + 1;
    if v_turns > 20 then raise exception '%', coalesce(v_err, 'This doesn''t fit any more') using errcode = '23P01'; end if;
    v_left := '[]'; v_moved := false;
    for m in select e from jsonb_array_elements(v_todo) e loop
      begin
        perform private.stay_set_rooms((m->>'stay')::uuid, m->p_to, false);
        v_moved := true;
      exception when exclusion_violation then
        v_err := sqlerrm; v_left := v_left || jsonb_build_array(m);
      end;
    end loop;
    v_todo := v_left;
    if not v_moved then
      -- Nobody could go: one of them steps out of the nights still ahead
      select (e->>'stay')::uuid into v_id from jsonb_array_elements(v_todo) e where not (e->>'stay')::uuid = any (v_parked) limit 1;
      if v_id is null then raise exception '%', v_err using errcode = '23P01'; end if;
      v_parked := v_parked || v_id;
      select * into s from public.stays where id = v_id;
      perform private.stay_set_rooms(v_id, (
        select jsonb_agg(x.leg) from (
          select jsonb_build_object('item', b.item_id, 'from', b.starts_on, 'to', least(b.ends_on, v_today)) as leg from private.stay_beds b where b.stay_id = v_id and b.starts_on < v_today
          union all select jsonb_build_object('item', null, 'from', greatest(s.check_in, v_today), 'to', s.check_out)) x));
    end if;
  end loop;
end $$;
revoke all on function private.rooms_make(jsonb, text, text) from public, anon, authenticated;

do $$ declare f text := pg_get_functiondef('public.bookings_guard()'::regprocedure); a text := 'new.updated_at := now();'; begin
  if position('myconet.room_match' in f) > 0 then return; end if;
  if position(a in f) = 0 then raise exception 'bookings_guard differs from what this expects'; end if;
  execute replace(f, a, a || E'\n  -- Room matching by itself (room_suggestion_apply), only without a signed-in person\n  if (select auth.uid()) is null and coalesce(current_setting(''myconet.room_match'', true), '''') = ''yes'' then return new; end if;');
end $$;

-- p_auto: only the server says that, and only for a kind of change that is set to happen by itself
create or replace function public.room_suggestion_apply(p_id uuid, p_auto boolean default false) returns jsonb
 language plpgsql security definer set search_path to ''
as $$
declare r public.room_suggestions; c public.room_match_settings; v_auto boolean := coalesce(p_auto, false); m jsonb;
begin
  perform private.stays_admin_only();
  select * into r from public.room_suggestions where id = p_id for update;
  if r.id is null then raise exception 'No such suggestion' using errcode = 'P0002'; end if;
  if r.status <> 'open' then raise exception 'This suggestion was answered already' using errcode = '22023'; end if;
  if jsonb_array_length(r.moves) = 0 then raise exception 'There is nothing to change in this one' using errcode = '22023'; end if;
  if v_auto then
    select * into c from public.room_match_settings where id;
    if (select auth.uid()) is not null or 'auto' is distinct from (case r.kind when 'give' then c.give when 'later' then c.later else c.here end) then
      raise exception 'This kind of change asks first' using errcode = '42501'; end if;
  end if;
  -- bookings_guard lets a booking change only for someone who manages the room; by itself there is nobody
  if v_auto then perform set_config('myconet.room_match', 'yes', true); end if;
  perform private.rooms_make(r.moves, 'was', 'now');
  perform set_config('myconet.room_match', '', true);
  update public.room_suggestions set status = 'done', by_itself = v_auto, decided_at = now(), decided_by = (select auth.uid()) where id = p_id;
  for m in select e from jsonb_array_elements(r.moves) e loop
    insert into public.stay_events (stay_id, by, kind, body, data) values ((m->>'stay')::uuid, (select auth.uid()), 'note',
      left(case when v_auto then 'Room matching did this by itself' else 'Room matching suggested this' end || case when (m->>'stay')::uuid <> r.for_stay then ', to make room for ' || private.stay_who(r.for_stay) else '' end || coalesce('. ' || r.why, ''), 2000),
      jsonb_build_object('room_suggestion', r.id));
  end loop;
  return jsonb_build_object('id', r.id, 'moved', jsonb_array_length(r.moves));
end $$;

create or replace function public.room_suggestion_undo(p_id uuid) returns void
 language plpgsql security definer set search_path to ''
as $$
declare r public.room_suggestions;
begin
  perform private.stays_admin_only();
  select * into r from public.room_suggestions where id = p_id for update;
  if r.id is null then raise exception 'No such suggestion' using errcode = 'P0002'; end if;
  if r.status <> 'done' then raise exception 'There is nothing to put back' using errcode = '22023'; end if;
  perform private.rooms_make(r.moves, 'now', 'was');
  update public.room_suggestions set status = 'undone', decided_at = now(), decided_by = (select auth.uid()) where id = p_id;
end $$;

-- Not this one. p_keep: a guest in it who keeps their room, also next time
create or replace function public.room_suggestion_no(p_id uuid, p_keep uuid default null) returns void
 language plpgsql security definer set search_path to ''
as $$
begin
  perform private.stays_admin_only();
  if p_keep is not null then
    if not exists (select 1 from public.room_suggestions r, jsonb_array_elements(r.moves) e where r.id = p_id and (e->>'stay')::uuid = p_keep) then
      raise exception 'They aren''t in this suggestion' using errcode = '22023'; end if;
    insert into public.room_keeps (stay_id, by) values (p_keep, (select auth.uid())) on conflict (stay_id) do nothing;
  end if;
  -- With someone kept, another answer for the same person is welcome
  update public.room_suggestions set status = case when p_keep is null then 'no' else 'old' end, decided_at = now(), decided_by = (select auth.uid()) where id = p_id and status = 'open';
  if p_keep is not null then update public.room_match_settings set seen = null where id; end if;
end $$;

create or replace function public.room_keep_end(p_stay uuid) returns void
 language plpgsql security definer set search_path to ''
as $$
begin
  perform private.stays_admin_only();
  delete from public.room_keeps where stay_id = p_stay;
  update public.room_match_settings set seen = null where id;
end $$;

create or replace function public.room_match_set(p_give text default null, p_later text default null, p_here text default null, p_ai boolean default null) returns void
 language plpgsql security definer set search_path to ''
as $$
begin
  perform private.stays_admin_only();
  update public.room_match_settings set give = coalesce(p_give, give), later = coalesce(p_later, later), here = coalesce(p_here, here), ai = coalesce(p_ai, ai),
         seen = null, updated_at = now(), updated_by = (select auth.uid()) where id;
end $$;

-- ── When to look ─────────────────────────────────────────────────────────────
-- Everything the answer depends on: who is booked, their rooms and nights, the bookings, the beds, and today
create or replace function public.room_match_print() returns text
 language sql stable security definer set search_path to ''
as $$
  select md5(concat_ws('#', private.community_today()::text,
    (select string_agg(concat_ws('|', s.id, s.stage, s.hold_until::date, b.item_id, b.starts_on, b.ends_on, (select count(*) from public.stay_people p where p.stay_id = s.id), (select t.guest_type from public.stay_staff t where t.stay_id = s.id)), ';' order by s.id, b.starts_on)
       from public.stays s join private.stay_beds b on b.stay_id = s.id where s.stage in ('confirmed', 'deposit_paid', 'fully_paid', 'arriving', 'on_site')),
    (select string_agg(concat_ws('|', k.item_id, k.starts_at, k.ends_at), ';' order by k.id) from public.bookings k join public.booking_items i on i.id = k.item_id and i.category = 'accommodation' where k.status in ('pending', 'confirmed') and k.ends_at > now()),
    (select string_agg(concat_ws('|', i.id, i.code, i.capacity, i.is_active), ';' order by i.id) from public.booking_items i where i.category = 'accommodation')))
$$;

create or replace function private.room_match_poke() returns boolean
 language plpgsql security definer set search_path to ''
as $$
declare c public.room_match_settings; v_url text; v_key text;
begin
  select * into c from public.room_match_settings where id;
  if c.id is null or (c.give = 'off' and c.later = 'off' and c.here = 'off') then return false; end if;
  if not exists (select 1 from public.room_asks) and c.seen is not distinct from public.room_match_print() then return false; end if;
  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'myconet_url';
  select decrypted_secret into v_key from vault.decrypted_secrets where name = 'meetings_sweep_secret';
  if v_url is null or v_key is null then return false; end if;
  update public.room_match_settings set asked_at = now() where id;
  perform net.http_post(url := rtrim(v_url, '/') || '/api/stays/rooms',
    headers := jsonb_build_object('content-type', 'application/json', 'x-sweep-key', v_key), body := '{}'::jsonb, timeout_milliseconds := 120000);
  return true;
end $$;
revoke all on function private.room_match_poke() from public, anon, authenticated;

create or replace function private.room_match_tick() returns void
 language plpgsql security definer set search_path to ''
as $$
begin
  delete from public.room_suggestions where status = 'old' and created_at < now() - interval '7 days';
  delete from public.room_suggestions where status <> 'open' and decided_at < now() - interval '90 days';
  perform private.room_match_poke();
end $$;
revoke all on function private.room_match_tick() from public, anon, authenticated;

-- WhatsApp and AI apps: "find Jo one room". The answer is a suggestion a moment later
create or replace function public.room_ask(p_stay uuid, p_want text default null) returns text
 language plpgsql security definer set search_path to ''
as $$
begin
  perform private.stays_admin_only();
  if not exists (select 1 from public.stays where id = p_stay and stage in ('confirmed', 'deposit_paid', 'fully_paid', 'arriving', 'on_site')) then
    raise exception 'Only a booked or on-site stay can be matched to a room' using errcode = '22023'; end if;
  if p_want is not null and not exists (select 1 from public.booking_items where category = 'accommodation' and is_active and (private.bed_kind(code) = p_want or 'only:' || id::text = p_want)) then
    raise exception 'The kind of room is what comes before the number of its code: R for a private room, D1 the female dorm, D2 the male dorm. For a whole house: only: and its id' using errcode = '22023'; end if;
  insert into public.room_asks (stay_id, want, by) values (p_stay, p_want, (select auth.uid())) on conflict (stay_id) do update set want = excluded.want, by = excluded.by, created_at = now();
  if not private.room_match_poke() then return 'Kept. The portal looks at it as soon as room matching is on.'; end if;
  return 'Being worked out. The answer is in room_suggestions (for_stay) within a minute.';
end $$;

revoke all on function public.room_suggestion_apply(uuid, boolean), public.room_suggestion_undo(uuid), public.room_suggestion_no(uuid, uuid), public.room_keep_end(uuid),
  public.room_match_set(text, text, text, boolean), public.room_ask(uuid, text), public.room_match_print() from public, anon, authenticated;
grant execute on function public.room_suggestion_apply(uuid, boolean), public.room_suggestion_undo(uuid), public.room_suggestion_no(uuid, uuid), public.room_keep_end(uuid),
  public.room_match_set(text, text, text, boolean), public.room_ask(uuid, text) to authenticated, service_role;
grant execute on function public.room_match_print() to service_role;

do $$ begin
  if exists (select 1 from pg_catalog.pg_namespace where nspname = 'cron') then
    perform cron.schedule('protopia-room-matching', '6-59/10 * * * *', 'select private.room_match_tick()');
  end if;
end $$;

-- On every surface of the central tools (WhatsApp, AI apps)
insert into private.hub_actions (name, fn, about, looks, ask, after) values
 ('room_suggestion_apply', 'public.room_suggestion_apply', 'make a waiting room suggestion: p_id from room_suggestions with status open. Say first who moves where', false, true, 'The guests haven''t been told about their rooms.'),
 ('room_suggestion_undo', 'public.room_suggestion_undo', 'put everyone of a room suggestion that was made (status done) back in the room they had: p_id', false, true, null),
 ('room_suggestion_no', 'public.room_suggestion_no', 'turn a room suggestion down: p_id. p_keep: the stay of a guest in it who has to keep their room', false, false, null),
 ('room_ask', 'public.room_ask', 'work out the best room for a booked stay with as few room changes as possible, also by swapping guests who haven''t arrived: p_stay; p_want the kind of room, R for private, D1 the female dorm, D2 the male dorm (left out: the kind they have). Changes nothing: read room_suggestions for the answer a minute later. Use it when someone asks for one room, a better room or fewer moves', false, false, null)
on conflict (name) do update set fn = excluded.fn, about = excluded.about, looks = excluded.looks, ask = excluded.ask, after = excluded.after;
insert into private.hub_tables (name, about, hide, ops, ask, cols, after) values
 ('room_suggestions', 'room changes the portal suggests: for_stay, moves (each stay with its rooms was and now), why, hints (wait: a guest who hasn''t paid is in the way; dates: other dates to ask a guest about), status open (waiting for an answer), done, no, undone', '{was_key,moves_key}', '{}', '{}', '{}', null)
on conflict (name) do update set about = excluded.about, hide = excluded.hide;
commit;
