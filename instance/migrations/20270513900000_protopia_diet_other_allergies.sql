-- Data gaps: what someone eats can also say "other" with words (no cilantro) and their allergies, in one answer.
-- The page writes "vegan and gluten free; other: no cilantro; allergies: peanuts".
-- * private.gap_read_diet reads the diets before the first ";", and adds 'other' when "other:" has words
-- * a trigger on data_gaps puts the words into user_food.diet_other and user_food.allergies once the answer is saved,
--   (an empty box keeps what was saved), and on undo brings back what was there before, unless it was changed since
-- Needs 20270512900000. Safe to run again.

create or replace function private.gap_read_diet(p text)
 returns text[] language plpgsql immutable set search_path to ''
as $$
declare
  t text := lower(coalesce(p, ''));
  v_other text := nullif(btrim(substring(t from '(?:^|;)\s*other:\s*([^;]*)')), '');
  out text[] := '{}';
begin
  -- The parts after "other:" and "allergies:" are not diets
  t := btrim(regexp_replace(t, '(^|;)\s*(other|allergies):[^;]*', '', 'g'));
  if t = '' and v_other is not null then return array['other']; end if;
  -- "no restrictions", "sin restricciones": eats everything. Any other "not" is for a person to read
  if t ~ '\m(everything|anything|omnivore|omnivorous|de todo|omnívor[oa])\M' or t ~ '\m(no|sin|without)( any)? (dietary )?(restriction|restricci)' then
    return case when t ~ '\m(except|but|apart from|excepto|menos|pero|vegan|vegetarian)\M'
      or (t ~ '\mnot?\M' and t !~ '\m(no|without)( any)? (dietary )?restriction') then null
      when v_other is not null then array['other'] else array['none'] end;
  end if;
  if t ~ '(\m(not|no longer|isn.t|doesn.t|no es|ya no)\M|allerg|alerg)' then return null; end if;
  if t ~ '\m(vegan|vegana|vegano)\M' then out := out || 'vegan'::text;
  elsif t ~ '\m(vegetarian|vegetarianos?|vegetarianas?|veggie)\M' then out := out || 'vegetarian'::text; end if;
  if t ~ '(gluten[ -]?free|sin gluten|coeliac|celiac|celíac)' then out := out || 'gluten_free'::text; end if;
  if t ~ '(dairy[ -]?free|lactose[ -]?free|sin l[aá]cteos|sin lactosa|no dairy)' then out := out || 'dairy_free'::text; end if;
  if v_other is not null then out := out || 'other'::text; end if;
  return case when cardinality(out) > 0 then out end;
end $$;
revoke all on function private.gap_read_diet(text) from public, anon, authenticated;

-- The words after "other:" or "allergies:" in an answer, as written
create or replace function private.gap_diet_part(p text, p_tag text)
 returns text language sql immutable set search_path to ''
as $$
  select nullif(btrim(substring(coalesce(p, '') from '(?i)(?:^|;)\s*' || p_tag || ':\s*([^;]*)')), '')
$$;
revoke all on function private.gap_diet_part(text, text) from public, anon, authenticated;

create or replace function private.data_gap_diet_extras()
 returns trigger language plpgsql security definer set search_path to ''
as $$
declare v_other text; v_all text; f public.user_food;
begin
  if new.kind <> 'diet' or new.profile_id is null then return new; end if;
  if new.status = 'answered' and old.status is distinct from 'answered' then
    v_other := left(private.gap_diet_part(new.answer, 'other'), 200);
    v_all := left(private.gap_diet_part(new.answer, 'allergies'), 500);
    if v_other is not null or v_all is not null then
      select * into f from public.user_food where user_id = new.profile_id;
      -- An empty box keeps what was saved. What was there before is kept with the answer, for undo
      update public.user_food set diet_other = coalesce(v_other, diet_other), allergies = coalesce(v_all, allergies), updated_at = now()
       where user_id = new.profile_id;
      update public.data_gaps set saved = coalesce(saved, '{}'::jsonb)
             || jsonb_build_object('old_other', f.diet_other, 'old_allergies', f.allergies, 'new_other', v_other, 'new_allergies', v_all)
       where id = new.id;
    end if;
  elsif old.status = 'answered' and new.status is distinct from 'answered' and old.saved ? 'new_other' then
    -- Undo: what was there before comes back, unless someone changed it since
    update public.user_food set
           diet_other = case when old.saved->>'new_other' is not null and diet_other = old.saved->>'new_other' then old.saved->>'old_other' else diet_other end,
           allergies = case when old.saved->>'new_allergies' is not null and allergies = old.saved->>'new_allergies' then old.saved->>'old_allergies' else allergies end,
           updated_at = now()
     where user_id = old.profile_id;
  end if;
  return new;
end $$;
revoke all on function private.data_gap_diet_extras() from public, anon, authenticated;

drop trigger if exists data_gap_diet_extras on public.data_gaps;
create trigger data_gap_diet_extras after update of status on public.data_gaps
  for each row execute function private.data_gap_diet_extras();
