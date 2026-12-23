-- Protopia: anyone logs their own time away, and the kitchen sees how many people eat each day
-- (after 20270210900000–0300).
--
-- Roux, 21 Dec 2026: "sometimes more permanent people might leave site for a while and we need to be able to update
-- the system, it's almost like holiday, plus we know what to cook". So:
--   - public.schedule_my_away(from, to, note): anyone signed in says they'll be away (schedule_days_off, kind 'away',
--     both days included). They stop counting as on site those days, and their slots go to others from today on.
--     public.schedule_my_away_cancel(id) takes it back. The team still adds days off and time away for anyone.
--   - public.schedule_headcount(from, to): per day, how many are on site and eating (adults, children: stays, the
--     team's word in presence, less anyone away) and their diets as numbers, from public.user_food.
--   - public.schedule_food(day): who needs what by name (diets, allergies), for the kitchen and that day's cooks.
-- Safe to run again.

-- The weeks a span touches, filled again from today (published ones keep the days already behind us)
create or replace function private.schedule_refill(p_from date, p_to date)
 returns void language plpgsql security definer set search_path to ''
as $$
declare
  v_today date := private.community_today();
  w date;
begin
  for w in select g::date from generate_series(
             greatest(p_from, v_today) - (extract(isodow from greatest(p_from, v_today))::int - 1),
             p_to, interval '7 days') g loop
    exit when w > v_today + 7 * 13;
    perform private.schedule_fill(w, greatest(w, v_today));
  end loop;
end $$;
revoke all on function private.schedule_refill(date, date) from public, anon, authenticated;

create or replace function public.schedule_my_away(p_from date, p_to date, p_note text default null)
 returns uuid language plpgsql security definer set search_path to ''
as $$
declare
  v_me uuid := (select auth.uid());
  v_name text;
  v_id uuid;
begin
  if v_me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  if p_from is null or p_to is null or p_to < p_from then
    raise exception 'The last day is before the first' using errcode = '22023';
  end if;
  if p_to < private.community_today() then raise exception 'That''s in the past' using errcode = '22023'; end if;
  if p_to > p_from + 366 then raise exception 'At most a year' using errcode = '22023'; end if;
  select coalesce(nullif(trim(sp.board_name), ''), nullif(trim(u.first_name), ''), u.username) into v_name
    from public.user_profiles u left join public.schedule_people sp on sp.profile_id = u.id where u.id = v_me;
  insert into public.schedule_days_off (profile_id, name, kind, starts_on, ends_on, note, created_by)
  values (v_me, coalesce(v_name, 'Me'), 'away', p_from, p_to, nullif(left(trim(coalesce(p_note, '')), 200), ''), v_me)
  returning id into v_id;
  perform private.schedule_refill(p_from, p_to);
  return v_id;
end $$;
revoke all on function public.schedule_my_away(date, date, text) from public, anon;
grant execute on function public.schedule_my_away(date, date, text) to authenticated;

create or replace function public.schedule_my_away_cancel(p_id uuid)
 returns void language plpgsql security definer set search_path to ''
as $$
declare o public.schedule_days_off;
begin
  delete from public.schedule_days_off
   where id = p_id and (profile_id = (select auth.uid()) or coalesce(private.stays_host(), false))
  returning * into o;
  if o.id is null then raise exception 'Not yours to take back' using errcode = '42501'; end if;
  perform private.schedule_refill(o.starts_on, o.ends_on);
end $$;
revoke all on function public.schedule_my_away_cancel(uuid) from public, anon;
grant execute on function public.schedule_my_away_cancel(uuid) to authenticated;

-- Who eats on a day: everyone on site (children too), less anyone away
create or replace function private.schedule_eaters(p_day date)
 returns table (profile_id uuid, name text, is_child boolean)
 language sql stable security definer set search_path to ''
as $$
  select o.profile_id, coalesce(nullif(trim(sp.board_name), ''), nullif(trim(u.first_name), ''), nullif(trim(o.first_name), ''), u.username, 'Guest'),
         o.is_child
    from private.on_site_on(p_day) o
    left join public.user_profiles u on u.id = o.profile_id
    left join public.schedule_people sp on sp.profile_id = o.profile_id
   where not exists (select 1 from public.schedule_days_off a
                      where a.kind = 'away' and p_day between a.starts_on and a.ends_on
                        and (a.profile_id = o.profile_id
                             or lower(trim(a.name)) = lower(coalesce(nullif(trim(sp.board_name), ''), nullif(trim(u.first_name), ''), o.first_name))))
$$;
revoke all on function private.schedule_eaters(date) from public, anon, authenticated;

-- How many eat each day, and their diets as numbers (Roux, 21 Dec: "the system must handle dietary stuff as well").
-- Diets come from what people said in the portal (public.user_food: vegetarian, vegan, gluten-free, other);
-- no_answer counts those who haven't said. Numbers only: anyone signed in may see them.
drop function if exists public.schedule_headcount(date, date);
create or replace function public.schedule_headcount(p_from date, p_to date)
 returns table (day date, adults int, children int, vegetarian int, vegan int, gluten_free int, other_diet int,
                allergies int, no_answer int)
 language sql stable security definer set search_path to ''
as $$
  select d::date,
         count(e.*) filter (where not e.is_child)::int,
         count(e.*) filter (where e.is_child)::int,
         count(*) filter (where 'vegetarian' = any(f.diet))::int,
         count(*) filter (where 'vegan' = any(f.diet))::int,
         count(*) filter (where 'gluten_free' = any(f.diet))::int,
         count(*) filter (where 'other' = any(f.diet))::int,
         count(*) filter (where nullif(lower(trim(f.allergies)), '') is not null and lower(trim(f.allergies)) not in ('none', 'no', 'n/a', '-'))::int,
         count(e.*) filter (where f.user_id is null or cardinality(f.diet) = 0)::int
    from generate_series(p_from, least(p_to, p_from + 90), interval '1 day') d
    left join lateral private.schedule_eaters(d::date) e on true
    left join public.user_food f on f.user_id = e.profile_id
   where (select auth.uid()) is not null
   group by 1 order by 1
$$;
revoke all on function public.schedule_headcount(date, date) from public, anon;
grant execute on function public.schedule_headcount(date, date) to authenticated;

-- Who needs what, by name, on one day: for the cooks. Only for those who may read food needs (admins, the hospitality
-- lead, the kitchen circle: private.reads_food_needs) and for whoever is on a meal that day.
create or replace function public.schedule_food(p_day date)
 returns table (name text, diet text[], diet_other text, allergies text)
 language sql stable security definer set search_path to ''
as $$
  select e.name, f.diet, f.diet_other, nullif(trim(f.allergies), '')
    from private.schedule_eaters(p_day) e
    join public.user_food f on f.user_id = e.profile_id
   where (coalesce(private.reads_food_needs(), false)
          or exists (select 1 from public.schedule_slots s join public.schedule_duties x on x.id = s.duty_id
                      where s.day = p_day and x.section = 'meal' and s.profile_id = (select auth.uid())))
     and ((cardinality(f.diet) > 0 and f.diet <> '{none}')
          or (nullif(lower(trim(f.allergies)), '') is not null and lower(trim(f.allergies)) not in ('none', 'no', 'n/a', '-')))
   order by e.name
$$;
revoke all on function public.schedule_food(date) from public, anon;
grant execute on function public.schedule_food(date) to authenticated;

