-- Treasure hunts on the map (Roux, 29 Dec 2026). A find can have its own emoji, and can be a bench or a mystery sign. A
-- trail's stop can be a riddle that opens with its answer, and a trail can look like a treasure map. Run it before the
-- code that uses it: the code from before keeps working with it. Safe to run again.
begin;

alter table public.finds add column if not exists emoji text;
alter table public.finds drop constraint if exists finds_emoji;
-- One emoji, which can be several characters long (a family, a flag). The page checks that it is one
alter table public.finds add constraint finds_emoji check (length(emoji) between 1 and 16 and emoji !~ '[[:space:][:alpha:]<>&]');
comment on column public.finds.emoji is 'Shown on its pin instead of the icon of its kind; empty: the icon';
alter table public.finds drop constraint if exists finds_kind_check;
alter table public.finds add constraint finds_kind_check check (kind in ('find', 'art', 'special', 'bench', 'sign'));

-- Several right answers are split with commas. Whoever reads the trail can read the answer too: it is a game, not a secret
alter table public.trail_stops add column if not exists answer text;
alter table public.trail_stops drop constraint if exists trail_stops_answer;
alter table public.trail_stops add constraint trail_stops_answer check (answer is null or (length(answer) <= 120 and clue is not null));
comment on column public.trail_stops.answer is 'The clue is a riddle: the stop shows once someone types this';

alter table public.trails add column if not exists treasure boolean not null default false;
comment on column public.trails.treasure is 'Looks like an old treasure map, with an X at the last stop';

-- A trail and its stops saved together, with the caller's own rights. p_stops: [{find_id | place_id, clue, answer}], in
-- order. Without p_treasure (the code from before) the trail keeps its look
drop function if exists public.save_trail(uuid, text, text, jsonb);
create or replace function public.save_trail(p_id uuid, p_name text, p_note text, p_stops jsonb, p_treasure boolean default null)
 returns uuid language plpgsql security invoker set search_path to ''
as $$
declare v_id uuid := p_id;
begin
  if jsonb_typeof(p_stops) is distinct from 'array' or jsonb_array_length(p_stops) not between 2 and 30 then
    raise exception 'A trail has 2 to 30 stops.' using errcode = '22023';
  end if;
  if v_id is null then
    insert into public.trails (name, note, treasure) values (btrim(p_name), nullif(btrim(p_note), ''), coalesce(p_treasure, false)) returning id into v_id;
  else
    update public.trails set name = btrim(p_name), note = nullif(btrim(p_note), ''), treasure = coalesce(p_treasure, treasure) where id = v_id;
    if not found then raise exception 'That trail can’t be changed.' using errcode = '42501'; end if;
    delete from public.trail_stops where trail_id = v_id;
  end if;
  insert into public.trail_stops (trail_id, position, find_id, place_id, clue, answer)
  select v_id, s.n, (s.v->>'find_id')::uuid, (s.v->>'place_id')::uuid, nullif(btrim(s.v->>'clue'), ''), nullif(btrim(s.v->>'answer'), '')
    from jsonb_array_elements(p_stops) with ordinality as s(v, n);
  return v_id;
end $$;
revoke all on function public.save_trail(uuid, text, text, jsonb, boolean) from public, anon;
grant execute on function public.save_trail(uuid, text, text, jsonb, boolean) to authenticated;

-- The website's map: only what an admin picked, on the website's own picture. No people, no coordinates, no place where
-- people sleep (kind "stay"), and nothing that falls outside the picture.
create or replace function public.website_map() returns jsonb language sql stable security definer set search_path to ''
as $$
  with every_spot as (
    select f.id, f.name, f.kind, f.emoji, f.note, 'finds/' || f.photo_path as photo,
           coalesce(at.p[1], f.map_x) as x, coalesce(at.p[2], f.map_y) as y
      from public.finds f left join lateral (select private.on_picture(f.lat, f.lng) as p) at on true
     where f.on_website and not f.hidden
    union all
    select p.id, p.name, 'place', null, p.description, p.photo_url, p.map_x, p.map_y
      from public.places p where p.on_website and p.kind <> 'stay'
  ), spots as (
    select id, name, kind, emoji, note, photo, round(x::numeric, 1) as x, round(y::numeric, 1) as y
      from every_spot where x between 0 and 100 and y between 0 and 100
  ), walks as (
    select t.id, t.name, t.note, t.treasure, jsonb_agg(jsonb_build_object('spot', s.id, 'clue', ts.clue, 'answer', ts.answer) order by ts.position) as stops,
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

commit;
