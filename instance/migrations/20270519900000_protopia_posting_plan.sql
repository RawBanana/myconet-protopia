-- The posting plan (/marketing/plan; Roux, 1 Jan 2027): what goes out each day, in step with the calendar, the year and the
-- order of events. Three posts a day, each made by someone else and at its own hour.
--
-- * public.marketing_slots: the standing posts of a day: their hour, platforms and who makes them.
-- * public.marketing_plan: one row per day and post, once someone chose something for it. Before that the page suggests, and a
--   suggestion isn't kept anywhere, so it follows the calendar by itself.
-- * brain_steps.post_reason: which posts help a step of the order of events (a reason from Marketing assets).
-- * marketing_plan_set(): the team plans; the post's maker, or anyone here when it has none, puts their own file in.
-- * marketing_plan_yes(): an admin says yes to posts as they are. Nothing goes to Postiz without it, and a change takes it away.
-- * marketing_results(): what came of each post that went out, as sums. Admins and circle leads.
-- Needs 20270417900000 (posts) and 20270509900000 (growth). Safe to run again.
begin;
set local lock_timeout = '5s';

create table if not exists public.marketing_slots (
  id         text primary key check (id in ('auto', 'film', 'people')),
  sort       smallint not null,
  name       text not null check (length(btrim(name)) between 1 and 60),
  at         time not null,
  platforms  text[] not null check (cardinality(platforms) between 1 and 6 and platforms <@ array['instagram', 'facebook', 'tiktok', 'youtube', 'linkedin', 'threads']),
  -- Who makes it; empty: anyone here, and for 'auto' the portal
  maker_id   uuid references public.user_profiles(id) on delete set null,
  is_on      boolean not null default true
);
insert into public.marketing_slots (id, sort, name, at, platforms) values
  ('auto', 1, 'From our assets', '08:00', '{instagram,linkedin}'),
  ('film', 2, 'A film of the day', '12:30', '{tiktok,instagram,youtube}'),
  ('people', 3, 'From someone here', '18:00', '{instagram,facebook}')
on conflict (id) do nothing;
create index if not exists marketing_slots_maker_idx on public.marketing_slots (maker_id);

create table if not exists public.marketing_plan (
  id           uuid primary key default gen_random_uuid(),
  day          date not null,
  slot         text not null references public.marketing_slots(id),
  -- Empty: the slot's own
  at           time,
  platforms    text[] check (cardinality(platforms) between 1 and 6 and platforms <@ array['instagram', 'facebook', 'tiktok', 'youtube', 'linkedin', 'threads']),
  -- What it is about. mark: its days and times as they were when it was planned, so the page sees when they change
  topic_kind   text check (topic_kind in ('event', 'session', 'year', 'step', 'own')),
  topic_id     text check (length(topic_id) <= 60),
  topic        text check (length(btrim(topic)) between 1 and 120),
  topic_mark   text check (length(topic_mark) <= 200),
  asset_id     uuid references public.marketing_assets(id) on delete set null,
  -- For who makes it
  note         text check (length(note) <= 500),
  -- Everyone who can be recognised in it said yes
  people_ok    boolean not null default false,
  state        text not null default 'open' check (state in ('open', 'yes', 'skipped')),
  yes_by       uuid references public.user_profiles(id) on delete set null,
  yes_at       timestamptz,
  updated_by   uuid references public.user_profiles(id) on delete set null,
  updated_at   timestamptz not null default now(),
  unique (day, slot),
  constraint marketing_plan_yes_has_a_file check (state <> 'yes' or asset_id is not null)
);
create index if not exists marketing_plan_asset_idx on public.marketing_plan (asset_id);
create index if not exists marketing_plan_yes_by_idx on public.marketing_plan (yes_by);
create index if not exists marketing_plan_updated_by_idx on public.marketing_plan (updated_by);
comment on table public.marketing_plan is 'The posting plan. Written only through marketing_plan_set() and marketing_plan_yes().';

alter table public.marketing_posts add column if not exists plan_id uuid references public.marketing_plan(id) on delete set null;
create index if not exists marketing_posts_plan_idx on public.marketing_posts (plan_id);

alter table public.brain_steps add column if not exists post_reason text check (length(btrim(post_reason)) between 1 and 40);
comment on column public.brain_steps.post_reason is 'Posts with this reason (marketing_assets.reason) help this step';

alter table public.marketing_slots enable row level security;
alter table public.marketing_plan enable row level security;
revoke all on public.marketing_slots, public.marketing_plan from public, anon, authenticated;
grant select on public.marketing_slots, public.marketing_plan to authenticated;
grant update (name, at, platforms, maker_id, is_on) on public.marketing_slots to authenticated;
grant select, insert, update, delete on public.marketing_slots, public.marketing_plan to service_role;
drop policy if exists "marketing slots: the community reads" on public.marketing_slots;
create policy "marketing slots: the community reads" on public.marketing_slots for select to authenticated using ((select private.i_am_accepted()));
drop policy if exists "marketing slots: the team changes" on public.marketing_slots;
create policy "marketing slots: the team changes" on public.marketing_slots for update to authenticated
  using ((select private.marketing_team())) with check ((select private.marketing_team()));
drop policy if exists "marketing plan: the community reads" on public.marketing_plan;
create policy "marketing plan: the community reads" on public.marketing_plan for select to authenticated using ((select private.i_am_accepted()));

-- A file that goes with a yes stays as it was: other words, another picture or a draft again and the yes is gone
create or replace function private.marketing_asset_plan() returns trigger language plpgsql security definer set search_path to '' as $$
begin
  if new.status = 'draft' or new.caption is distinct from old.caption then
    update public.marketing_plan set state = 'open', yes_by = null, yes_at = null where asset_id = new.id and state = 'yes' and day >= private.community_today();
  end if;
  return null;
end $$;
revoke all on function private.marketing_asset_plan() from public, anon, authenticated;
drop trigger if exists marketing_asset_plan on public.marketing_assets;
create trigger marketing_asset_plan after update of status, caption on public.marketing_assets for each row execute function private.marketing_asset_plan();
-- Removing a file: the yes goes with it
create or replace function private.marketing_asset_plan_gone() returns trigger language plpgsql security definer set search_path to '' as $$
begin
  update public.marketing_plan set state = 'open', yes_by = null, yes_at = null where asset_id = old.id and state = 'yes';
  return old;
end $$;
revoke all on function private.marketing_asset_plan_gone() from public, anon, authenticated;
drop trigger if exists marketing_asset_plan_gone on public.marketing_assets;
create trigger marketing_asset_plan_gone before delete on public.marketing_assets for each row execute function private.marketing_asset_plan_gone();

-- p: any of at, platforms, topic_kind, topic_id, topic, topic_mark, asset_id, note, people_ok, skipped. What isn't in it stays.
-- One change at a time for a post; any change takes a yes away.
create or replace function private.marketing_plan_put(p_day date, p_slot text, p jsonb) returns public.marketing_plan language plpgsql security definer set search_path to '' as $$
declare v public.marketing_plan;
begin
  if p_day < private.community_today() then raise exception 'That day is over.' using errcode = 'P0001'; end if;
  if p_day > private.community_today() + 366 then raise exception 'That is more than a year away.' using errcode = 'P0001'; end if;
  insert into public.marketing_plan (day, slot) values (p_day, p_slot) on conflict (day, slot) do nothing;
  select * into v from public.marketing_plan where day = p_day and slot = p_slot for update;
  if exists (select 1 from public.marketing_posts where plan_id = v.id and state in ('sending', 'scheduled', 'held', 'published')) then
    raise exception 'It’s in the posting schedule. Take it off there first.' using errcode = 'P0001';
  end if;
  update public.marketing_plan set
    at = case when p ? 'at' then nullif(p->>'at', '')::time else v.at end,
    platforms = case when p ? 'platforms' then case when jsonb_typeof(p->'platforms') = 'array' then array(select jsonb_array_elements_text(p->'platforms')) end else v.platforms end,
    topic_kind = case when p ? 'topic_kind' then nullif(p->>'topic_kind', '') else v.topic_kind end,
    topic_id = case when p ? 'topic_id' then nullif(p->>'topic_id', '') else v.topic_id end,
    topic = case when p ? 'topic' then nullif(btrim(p->>'topic'), '') else v.topic end,
    topic_mark = case when p ? 'topic_mark' then nullif(p->>'topic_mark', '') else v.topic_mark end,
    asset_id = case when p ? 'asset_id' then nullif(p->>'asset_id', '')::uuid else v.asset_id end,
    note = case when p ? 'note' then nullif(btrim(p->>'note'), '') else v.note end,
    -- A yes from the people in one file says nothing about the next
    people_ok = case when p ? 'people_ok' then coalesce((p->>'people_ok')::boolean, false) when p ? 'asset_id' and nullif(p->>'asset_id', '')::uuid is distinct from v.asset_id then false else v.people_ok end,
    state = case when coalesce((p->>'skipped')::boolean, false) then 'skipped' else 'open' end,
    yes_by = null, yes_at = null, updated_by = (select auth.uid()), updated_at = now()
    where id = v.id returning * into v;
  return v;
end $$;
revoke all on function private.marketing_plan_put(date, text, jsonb) from public, anon, authenticated;

create or replace function public.marketing_plan_set(p_day date, p_slot text, p jsonb) returns uuid language plpgsql security definer set search_path to '' as $$
declare v_me uuid := (select auth.uid()); v_slot public.marketing_slots; v_now public.marketing_plan; v_asset uuid := nullif(p->>'asset_id', '')::uuid;
begin
  if v_me is null or not coalesce((select private.i_am_accepted()), false) then raise exception 'This is for the community.' using errcode = '42501'; end if;
  select * into v_slot from public.marketing_slots where id = p_slot;
  if not found then raise exception 'There is no such post in the day.' using errcode = 'P0001'; end if;
  if not (select private.marketing_team()) then
    if v_slot.id = 'auto' or (v_slot.maker_id is not null and v_slot.maker_id <> v_me) then raise exception 'Someone else makes this one.' using errcode = '42501'; end if;
    if p - array['asset_id', 'note', 'people_ok'] <> '{}'::jsonb then raise exception 'The team plans the rest.' using errcode = '42501'; end if;
    select * into v_now from public.marketing_plan where day = p_day and slot = p_slot;
    if v_now.state in ('yes', 'skipped') then raise exception 'The team has settled this one. Choose another day.' using errcode = 'P0001'; end if;
    if v_now.asset_id is not null and not exists (select 1 from public.marketing_assets where id = v_now.asset_id and created_by = v_me) then
      raise exception 'Someone was first. Choose another day.' using errcode = 'P0001';
    end if;
    if v_asset is not null and not exists (select 1 from public.marketing_assets where id = v_asset and created_by = v_me) then
      raise exception 'Put in something of your own.' using errcode = '42501';
    end if;
    -- The team's note stays the team's
    if v_now.note is not null and v_now.updated_by is distinct from v_me then p := p - 'note'; end if;
  end if;
  return (private.marketing_plan_put(p_day, p_slot, p)).id;
end $$;

-- p_items: [{ day, slot, asset_id, caption, …what marketing_plan_set takes }]. asset_id and caption are what the admin saw: if it is
-- something else by now, nobody said yes to that. A suggestion becomes a row here. All of them, or none. Answers with their ids
create or replace function public.marketing_plan_yes(p_items jsonb) returns uuid[] language plpgsql security definer set search_path to '' as $$
declare i jsonb; v public.marketing_plan; v_asset public.marketing_assets; v_ids uuid[] := '{}'; v_files uuid[] := '{}';
begin
  if not coalesce((select private.my_role()) = 'admin', false) then raise exception 'An admin says yes to posts.' using errcode = '42501'; end if;
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) not between 1 and 60 then raise exception 'Choose the posts first.' using errcode = 'P0001'; end if;
  for i in select * from jsonb_array_elements(p_items) loop
    select * into v from public.marketing_plan where day = (i->>'day')::date and slot = i->>'slot';
    if found and v.state = 'yes' then continue; end if;
    if found and v.asset_id is not null and v.asset_id is distinct from nullif(i->>'asset_id', '')::uuid then raise exception 'Someone changed a post just now. Look again.' using errcode = 'P0001'; end if;
    v := private.marketing_plan_put((i->>'day')::date, i->>'slot', i - array['day', 'slot', 'caption', 'skipped']);
    select * into v_asset from public.marketing_assets where id = v.asset_id for update;
    if not found then raise exception 'A post without a picture or clip can’t go out.' using errcode = 'P0001'; end if;
    if coalesce(v_asset.caption, '') is distinct from coalesce(i->>'caption', '') then raise exception 'Someone changed the words just now. Look again.' using errcode = 'P0001'; end if;
    if v.slot <> 'auto' and not v.people_ok then raise exception 'First ask everyone who can be recognised in it.' using errcode = 'P0001'; end if;
    update public.marketing_plan set state = 'yes', yes_by = (select auth.uid()), yes_at = now() where id = v.id;
    v_ids := v_ids || v.id; v_files := v_files || v.asset_id;
  end loop;
  update public.marketing_assets set status = 'approved' where id = any (v_files) and status = 'draft';
  return v_ids;
end $$;

-- What came of each post of the last 120 days: how often its link was opened, visits, and who wrote, asked or booked by it. Only sums
create or replace function public.marketing_results() returns jsonb language plpgsql stable security definer set search_path to '' as $$
begin
  perform private.growth_team();
  return coalesce((select jsonb_agg(r order by r.post_at desc) from (
    select p.id, p.asset_id, a.name, a.reason, n.slot, n.topic, p.platform, p.post_at, p.url,
      coalesce((select sum(h.n) from public.growth_hits h where h.code = l.code and h.kind = 'open'), 0)::int as opened,
      coalesce((select sum(h.n) from public.growth_hits h where h.code = l.code and h.kind = 'visit'), 0)::int as visits,
      ((select count(*) from public.growth_arrivals x where x.code = l.code)
        + (select count(distinct m.contact_phone) from public.whatsapp_messages m where m.direction = 'inbound' and m.created_at >= p.post_at and m.body like '%(via ' || l.code || ')%'))::int as contacts
    from public.marketing_posts p join public.marketing_assets a on a.id = p.asset_id
      left join public.marketing_plan n on n.id = p.plan_id left join public.growth_links l on l.post_id = p.id
    where p.state = 'published' and p.post_at > now() - interval '120 days' order by p.post_at desc limit 400) r), '[]');
end $$;

revoke all on function public.marketing_plan_set(date, text, jsonb), public.marketing_plan_yes(jsonb), public.marketing_results() from public, anon;
grant execute on function public.marketing_plan_set(date, text, jsonb), public.marketing_plan_yes(jsonb), public.marketing_results() to authenticated;

select private.watch_for_portal(t) from unnest(array['marketing_plan', 'marketing_slots']) t;
commit;
