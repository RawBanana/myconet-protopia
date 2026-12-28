-- Finds and trails on the map (Roux, Town Hall 27 Dec 2026). People add what they made or came across, with a photo and a
-- spot; the team can hide one, joins a few into a trail, and an admin picks what the public website may show.
-- Nothing is public until an admin picks it: website_map() returns only what was picked, and only the website's server
-- may call it. Safe to run again.
begin;

-- Who looks after the map: admins and circle leads, as with places
create or replace function private.map_team() returns boolean language sql stable security definer set search_path to ''
as $$ select coalesce((select private.my_role()) in ('admin', 'circle_lead'), false) $$;
revoke all on function private.map_team() from public, anon;
grant execute on function private.map_team() to authenticated;

create table if not exists public.finds (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (length(btrim(name)) between 1 and 80),
  kind       text not null default 'find' check (kind in ('find', 'art', 'special')),
  note       text check (length(note) <= 1000),
  -- <who added it>/<random>.jpg in the bucket "finds"
  photo_path text check (photo_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.jpg$'),
  map_x      real,
  map_y      real,
  hidden     boolean not null default false,
  on_website boolean not null default false,
  created_by uuid default auth.uid() references public.user_profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint finds_pin check ((map_x is null and map_y is null) or (map_x is not null and map_y is not null and map_x between 0 and 100 and map_y between 0 and 100))
);
comment on table public.finds is 'What people made or came across on the land, on the Map page. on_website: an admin picked it for the public website.';
create index if not exists finds_created_by_idx on public.finds (created_by);

create table if not exists public.trails (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (length(btrim(name)) between 1 and 80),
  note       text check (length(note) <= 1000),
  on_website boolean not null default false,
  created_by uuid default auth.uid() references public.user_profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists trails_created_by_idx on public.trails (created_by);

create table if not exists public.trail_stops (
  id       uuid primary key default gen_random_uuid(),
  trail_id uuid not null references public.trails(id) on delete cascade,
  position integer not null check (position between 1 and 30),
  find_id  uuid references public.finds(id) on delete cascade,
  place_id uuid references public.places(id) on delete cascade,
  -- What people read before the stop is shown
  clue     text check (length(clue) <= 300),
  constraint trail_stops_one_spot check (num_nonnulls(find_id, place_id) = 1),
  unique (trail_id, position)
);
create index if not exists trail_stops_find_idx on public.trail_stops (find_id);
create index if not exists trail_stops_place_idx on public.trail_stops (place_id);

alter table public.places add column if not exists on_website boolean not null default false;
comment on column public.places.on_website is 'An admin picked it for the map on the public website';

-- Only an admin puts something on the website, and only as they saw it: when someone else changes it, it comes off again
-- until an admin picks it once more. Changes from the SQL editor (nobody signed in) pass.
create or replace function private.map_guard() returns trigger language plpgsql security definer set search_path to ''
as $$
declare
  v_me uuid := (select auth.uid());
  v_admin boolean := v_me is null or coalesce((select private.my_role()) = 'admin', false);
  v_new jsonb; v_old jsonb; v_skip text[] := array['on_website', 'hidden', 'updated_at', 'sort_order', 'circle', 'project_id'];
begin
  if tg_op = 'INSERT' then
    if not v_admin then new.on_website := false; end if;
    if tg_table_name = 'finds' and v_me is not null and not (select private.map_team()) then new.hidden := false; end if;
    return new;
  end if;
  if tg_table_name <> 'places' then new.created_by := case when v_me is null then new.created_by else old.created_by end; new.updated_at := now(); end if;
  -- On its own line: only finds have the column "hidden"
  if tg_table_name = 'finds' then
    if v_me is not null and new.hidden is distinct from old.hidden and not (select private.map_team()) then
      raise exception 'Only the team hides or shows a find.' using errcode = '42501';
    end if;
  end if;
  if not v_admin then
    if new.on_website and not old.on_website then raise exception 'Only an admin puts something on the website.' using errcode = '42501'; end if;
    v_new := to_jsonb(new) - v_skip; v_old := to_jsonb(old) - v_skip;
    if old.on_website and v_new is distinct from v_old then new.on_website := false; end if;
  end if;
  return new;
end $$;
revoke all on function private.map_guard() from public, anon, authenticated;

drop trigger if exists finds_guard on public.finds;
create trigger finds_guard before insert or update on public.finds for each row execute function private.map_guard();
drop trigger if exists trails_guard on public.trails;
create trigger trails_guard before insert or update on public.trails for each row execute function private.map_guard();
drop trigger if exists places_website_guard on public.places;
create trigger places_website_guard before insert or update on public.places for each row execute function private.map_guard();

-- A stop or a clue changed by someone who isn't an admin takes the trail off the website too
create or replace function private.trail_stops_guard() returns trigger language plpgsql security definer set search_path to ''
as $$
begin
  if (select auth.uid()) is not null and coalesce((select private.my_role()), '') <> 'admin' then
    update public.trails set on_website = false where id = new.trail_id and on_website;
  end if;
  return null;
end $$;
revoke all on function private.trail_stops_guard() from public, anon, authenticated;
drop trigger if exists trail_stops_guard on public.trail_stops;
create trigger trail_stops_guard after insert or update on public.trail_stops for each row execute function private.trail_stops_guard();

alter table public.finds enable row level security;
alter table public.trails enable row level security;
alter table public.trail_stops enable row level security;

drop policy if exists "finds: the community reads" on public.finds;
create policy "finds: the community reads" on public.finds for select to authenticated
  using ((select private.i_am_accepted()) and (not hidden or created_by = (select auth.uid()) or (select private.map_team())));
drop policy if exists "finds: the community adds" on public.finds;
create policy "finds: the community adds" on public.finds for insert to authenticated
  with check ((select private.i_am_accepted()) and created_by = (select auth.uid()));
drop policy if exists "finds: who added it and the team change" on public.finds;
create policy "finds: who added it and the team change" on public.finds for update to authenticated
  using ((select private.i_am_accepted()) and (created_by = (select auth.uid()) or (select private.map_team())))
  with check ((select private.i_am_accepted()));
drop policy if exists "finds: who added it and admins remove" on public.finds;
create policy "finds: who added it and admins remove" on public.finds for delete to authenticated
  using (((select private.i_am_accepted()) and created_by = (select auth.uid())) or (select private.my_role()) = 'admin');

drop policy if exists "trails: the community reads" on public.trails;
create policy "trails: the community reads" on public.trails for select to authenticated using ((select private.i_am_accepted()));
drop policy if exists "trails: the team changes" on public.trails;
create policy "trails: the team changes" on public.trails for all to authenticated
  using ((select private.map_team())) with check ((select private.map_team()));
drop policy if exists "trail stops: the community reads" on public.trail_stops;
create policy "trail stops: the community reads" on public.trail_stops for select to authenticated using ((select private.i_am_accepted()));
drop policy if exists "trail stops: the team changes" on public.trail_stops;
create policy "trail stops: the team changes" on public.trail_stops for all to authenticated
  using ((select private.map_team())) with check ((select private.map_team()));

revoke all on public.finds, public.trails, public.trail_stops from anon;
grant select, insert, update, delete on public.finds, public.trails, public.trail_stops to authenticated;

-- May I add a find? (the page shows the button)
create or replace function public.can_add_finds() returns boolean language sql stable security invoker set search_path to ''
as $$ select private.i_am_accepted() $$;
revoke all on function public.can_add_finds() from public, anon;
grant execute on function public.can_add_finds() to authenticated;

-- A trail and its stops saved together, with the caller's own rights. p_stops: [{find_id | place_id, clue}], in order
create or replace function public.save_trail(p_id uuid, p_name text, p_note text, p_stops jsonb)
 returns uuid language plpgsql security invoker set search_path to ''
as $$
declare v_id uuid := p_id;
begin
  if jsonb_typeof(p_stops) is distinct from 'array' or jsonb_array_length(p_stops) not between 2 and 30 then
    raise exception 'A trail has 2 to 30 stops.' using errcode = '22023';
  end if;
  if v_id is null then
    insert into public.trails (name, note) values (btrim(p_name), nullif(btrim(p_note), '')) returning id into v_id;
  else
    update public.trails set name = btrim(p_name), note = nullif(btrim(p_note), '') where id = v_id;
    if not found then raise exception 'That trail can’t be changed.' using errcode = '42501'; end if;
    delete from public.trail_stops where trail_id = v_id;
  end if;
  insert into public.trail_stops (trail_id, position, find_id, place_id, clue)
  select v_id, s.n, (s.v->>'find_id')::uuid, (s.v->>'place_id')::uuid, nullif(btrim(s.v->>'clue'), '')
    from jsonb_array_elements(p_stops) with ordinality as s(v, n);
  return v_id;
end $$;
revoke all on function public.save_trail(uuid, text, text, jsonb) from public, anon;
grant execute on function public.save_trail(uuid, text, text, jsonb) to authenticated;

-- The website's map: only what an admin picked. No names of people. A trail shows with the stops that were picked, from two
create or replace function public.website_map() returns jsonb language sql stable security definer set search_path to ''
as $$
  with spots as (
    select f.id, f.name, f.kind, f.note, 'finds/' || f.photo_path as photo, f.map_x as x, f.map_y as y
      from public.finds f where f.on_website and not f.hidden and f.map_x is not null
    union all
    select p.id, p.name, 'place', p.description, p.photo_url, p.map_x, p.map_y
      from public.places p where p.on_website and p.map_x is not null
  ), walks as (
    select t.id, t.name, t.note, jsonb_agg(jsonb_build_object('spot', s.id, 'clue', ts.clue) order by ts.position) as stops
      from public.trails t join public.trail_stops ts on ts.trail_id = t.id
      join spots s on s.id = coalesce(ts.find_id, ts.place_id)
     where t.on_website group by t.id having count(*) >= 2
  )
  select jsonb_build_object(
    'map', case when exists (select 1 from spots) then (select c.site_map_url from public.community_settings c limit 1) end,
    'spots', coalesce((select jsonb_agg(to_jsonb(s) order by s.name) from spots s), '[]'::jsonb),
    'trails', coalesce((select jsonb_agg(to_jsonb(w) order by w.name) from walks w), '[]'::jsonb))
$$;
revoke all on function public.website_map() from public, anon, authenticated;
grant execute on function public.website_map() to service_role;

-- Photos: made smaller in the browser, which also drops where the phone says it was taken. The address has a random name
-- and can't be listed by visitors; each person writes only in their own folder.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('finds', 'finds', true, 3145728, array['image/jpeg'])
on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
drop policy if exists "find photos: the community adds" on storage.objects;
create policy "find photos: the community adds" on storage.objects for insert to authenticated
  with check (bucket_id = 'finds' and (storage.foldername(name))[1] = (select auth.uid())::text and (select private.i_am_accepted()));
drop policy if exists "find photos: own and the team see" on storage.objects;
create policy "find photos: own and the team see" on storage.objects for select to authenticated
  using (bucket_id = 'finds' and ((storage.foldername(name))[1] = (select auth.uid())::text or (select private.map_team())));
drop policy if exists "find photos: own and the team remove" on storage.objects;
create policy "find photos: own and the team remove" on storage.objects for delete to authenticated
  using (bucket_id = 'finds' and ((storage.foldername(name))[1] = (select auth.uid())::text or (select private.map_team())));

select private.watch_for_portal(t) from unnest(array['finds', 'trails', 'trail_stops']) t;
commit;
