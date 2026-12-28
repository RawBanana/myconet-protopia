-- The map seen from above, with real locations (Roux, 28 Dec 2026). The picture from the air is lined up with GPS by
-- standing at two or more spots that can be seen in it; after that a phone's location lands on the picture, a find can
-- keep its coordinates and a trail the path someone walked. The website gets percents of its own picture and never a
-- coordinate, and no place where people sleep. Safe to run again.
begin;

-- One row. marks: [{x, y, lat, lng, acc}], x and y in percent of the picture. fit: worked out from the marks by the page
create table if not exists public.map_setup (
  id          boolean primary key default true check (id),
  aerial_url  text check (aerial_url ~ '^https://' and length(aerial_url) <= 500),
  website_url text check (website_url ~ '^https://' and length(website_url) <= 500),
  marks       jsonb not null default '[]'::jsonb check (jsonb_typeof(marks) = 'array' and jsonb_array_length(marks) <= 20),
  fit         jsonb check (fit is null or fit ?& array['lat', 'lng', 'x', 'xe', 'xn', 'y', 'ye', 'yn']),
  updated_at  timestamptz not null default now()
);
comment on table public.map_setup is 'The pictures of the land from the air (portal and website) and how they line up with GPS';
insert into public.map_setup (id) values (true) on conflict (id) do nothing;

alter table public.map_setup enable row level security;
drop policy if exists "map setup: the community reads" on public.map_setup;
create policy "map setup: the community reads" on public.map_setup for select to authenticated using ((select private.i_am_accepted()));
drop policy if exists "map setup: admins change" on public.map_setup;
create policy "map setup: admins change" on public.map_setup for update to authenticated
  using ((select private.my_role()) = 'admin') with check ((select private.my_role()) = 'admin');
revoke all on public.map_setup from anon, authenticated;
grant select, update on public.map_setup to authenticated;

alter table public.finds add column if not exists lat double precision, add column if not exists lng double precision;
alter table public.finds drop constraint if exists finds_gps;
alter table public.finds add constraint finds_gps check (num_nonnulls(lat, lng) in (0, 2) and lat between -90 and 90 and lng between -180 and 180);
comment on column public.finds.lat is 'From the phone of whoever stood there; empty when the spot was tapped on the picture';

-- A trail's path: walked ([[lat, lng], …]) or drawn on the picture ([[x, y], …] in percent)
alter table public.trails add column if not exists walked jsonb, add column if not exists drawn jsonb;
alter table public.trails drop constraint if exists trails_path;
alter table public.trails add constraint trails_path check (
  num_nonnulls(walked, drawn) <= 1
  and (walked is null or (jsonb_typeof(walked) = 'array' and jsonb_array_length(walked) between 2 and 3000))
  and (drawn is null or (jsonb_typeof(drawn) = 'array' and jsonb_array_length(drawn) between 2 and 300)));

-- Where a coordinate is on the picture, in percent; null before the picture is lined up. The same sum as lib/geo.ts
create or replace function private.on_picture(p_lat double precision, p_lng double precision) returns double precision[]
 language sql stable security definer set search_path to ''
as $$
  select array[
      (f->>'x')::float8 + (f->>'xe')::float8 * e + (f->>'xn')::float8 * n,
      (f->>'y')::float8 + (f->>'ye')::float8 * e + (f->>'yn')::float8 * n]
    from (select s.fit as f,
                 (p_lng - (s.fit->>'lng')::float8) * 111320 * cos(radians((s.fit->>'lat')::float8)) as e,
                 (p_lat - (s.fit->>'lat')::float8) * 110574 as n
            from public.map_setup s where s.fit is not null) t
   where p_lat is not null and p_lng is not null
$$;
revoke all on function private.on_picture(double precision, double precision) from public, anon, authenticated;

-- The website's map: only what an admin picked, on the website's own picture. No people, no coordinates, no place where
-- people sleep (kind "stay"), and nothing that falls outside the picture.
create or replace function public.website_map() returns jsonb language sql stable security definer set search_path to ''
as $$
  with every_spot as (
    select f.id, f.name, f.kind, f.note, 'finds/' || f.photo_path as photo,
           coalesce(at.p[1], f.map_x) as x, coalesce(at.p[2], f.map_y) as y
      from public.finds f left join lateral (select private.on_picture(f.lat, f.lng) as p) at on true
     where f.on_website and not f.hidden
    union all
    select p.id, p.name, 'place', p.description, p.photo_url, p.map_x, p.map_y
      from public.places p where p.on_website and p.kind <> 'stay'
  ), spots as (
    select id, name, kind, note, photo, round(x::numeric, 1) as x, round(y::numeric, 1) as y
      from every_spot where x between 0 and 100 and y between 0 and 100
  ), walks as (
    select t.id, t.name, t.note, jsonb_agg(jsonb_build_object('spot', s.id, 'clue', ts.clue) order by ts.position) as stops,
           case when t.walked is null then t.drawn else (
             select jsonb_agg(jsonb_build_array(round(q.p[1]::numeric, 1), round(q.p[2]::numeric, 1)) order by q.n)
               from (select w.n, private.on_picture((w.v->>0)::float8, (w.v->>1)::float8) as p
                       from jsonb_array_elements(t.walked) with ordinality as w(v, n)) q
              where q.p[1] between 0 and 100 and q.p[2] between 0 and 100) end as path
      from public.trails t join public.trail_stops ts on ts.trail_id = t.id
      join spots s on s.id = coalesce(ts.find_id, ts.place_id)
     where t.on_website group by t.id having count(*) >= 2
  )
  select jsonb_build_object(
    'map', case when exists (select 1 from spots) then (select m.website_url from public.map_setup m) end,
    'spots', coalesce((select jsonb_agg(to_jsonb(s) order by s.name) from spots s), '[]'::jsonb),
    'trails', coalesce((select jsonb_agg(to_jsonb(w) order by w.name) from walks w), '[]'::jsonb))
$$;
revoke all on function public.website_map() from public, anon, authenticated;
grant execute on function public.website_map() to service_role;

select private.watch_for_portal('map_setup');
commit;
