-- Protopia: "dairy free" as a diet, next to vegetarian, vegan and gluten free. Several diets at once were already possible
-- (user_food.diet is a list); this adds the word, reads it in answers, and counts it for the kitchen.
-- Safe to run again. Needs 20270210900400, 20270227900000 and 20270422900000.

alter table public.user_food drop constraint if exists user_food_diet_check;
alter table public.user_food add constraint user_food_diet_check
  check (diet <@ array['none', 'vegetarian', 'vegan', 'gluten_free', 'dairy_free', 'other']::text[]);

-- user_food.diet from an answer in words. Null when it isn't one of the choices, or says what someone is not
create or replace function private.gap_read_diet(p text)
 returns text[] language plpgsql immutable set search_path to ''
as $$
declare
  t text := lower(coalesce(p, ''));
  out text[] := '{}';
begin
  -- "no restrictions", "sin restricciones": eats everything. Any other "not" is for a person to read
  if t ~ '\m(everything|anything|omnivore|omnivorous|de todo|omnívor[oa])\M' or t ~ '\m(no|sin|without)( any)? (dietary )?(restriction|restricci)' then
    return case when t ~ '\m(except|but|apart from|excepto|menos|pero|vegan|vegetarian)\M'
      or (t ~ '\mnot?\M' and t !~ '\m(no|without)( any)? (dietary )?restriction') then null else array['none'] end;
  end if;
  if t ~ '(\m(not|no longer|isn.t|doesn.t|no es|ya no)\M|allerg|alerg)' then return null; end if;
  if t ~ '\m(vegan|vegana|vegano)\M' then out := out || 'vegan'::text;
  elsif t ~ '\m(vegetarian|vegetarianos?|vegetarianas?|veggie)\M' then out := out || 'vegetarian'::text; end if;
  if t ~ '(gluten[ -]?free|sin gluten|coeliac|celiac|celíac)' then out := out || 'gluten_free'::text; end if;
  if t ~ '(dairy[ -]?free|lactose[ -]?free|sin l[aá]cteos|sin lactosa|no dairy)' then out := out || 'dairy_free'::text; end if;
  return case when cardinality(out) > 0 then out end;
end $$;

-- How many eat each day, and their diets as numbers; dairy_free is new
drop function if exists public.schedule_headcount(date, date);
create or replace function public.schedule_headcount(p_from date, p_to date)
 returns table (day date, adults int, children int, vegetarian int, vegan int, gluten_free int, dairy_free int, other_diet int,
                allergies int, no_answer int)
 language sql stable security definer set search_path to ''
as $$
  select d::date,
         count(e.*) filter (where not e.is_child)::int,
         count(e.*) filter (where e.is_child)::int,
         count(*) filter (where 'vegetarian' = any(f.diet))::int,
         count(*) filter (where 'vegan' = any(f.diet))::int,
         count(*) filter (where 'gluten_free' = any(f.diet))::int,
         count(*) filter (where 'dairy_free' = any(f.diet))::int,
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

-- WhatsApp: the same words for what someone eats
update private.hub_actions set about = 'what the person who writes eats: p_diet a list of none (eats everything), vegetarian, vegan, gluten_free, dairy_free, other (several at once is fine); p_allergies; what is left out stays'
 where name = 'my_food';
