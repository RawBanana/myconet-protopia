-- Protopia: birthdays (Roux, 1 Jan 2027: the portal should know birthdays for guests who are here or coming, ask for
-- the missing ones as data gaps, and give a heads-up before each one).
--   birthdays           a day and a month, for a profile or for a guest who has none yet. No year, so no age anywhere
--   birthday_get, _set  read and write one: admins, the hospitality lead, and the person themself. Only the person decides
--                       whether everyone at Protopia sees it (shown); until then it's the team's only
--   birthdays_soon      who has their birthday in the next 7 days while they're here. For the team everyone, for other
--                       accepted people those who chose to show it. Never your own, so that a surprise stays one
--   data gaps           a kind 'birthday', for adults here now or with a confirmed stay ahead. On WhatsApp it goes along with
--                       what else is missing about someone, and alone only when nothing else is left to ask
-- No message goes to a guest from any of this. Functions others also change are edited where they stand. Needs
-- 20270513900000. Safe to run again.
begin;

create table if not exists public.birthdays (
  id          uuid primary key default gen_random_uuid(),
  profile_id  uuid unique references public.user_profiles(id) on delete cascade,
  person_id   uuid unique references public.stay_people(id) on delete cascade,
  month       smallint not null,
  day         smallint not null,
  shown       boolean not null default false,
  updated_at  timestamptz not null default now(),
  updated_by  uuid references public.user_profiles(id) on delete set null,
  check ((profile_id is null) <> (person_id is null)),
  -- 2000 is a leap year: 29 February is a birthday too
  check (month between 1 and 12 and day between 1 and extract(day from make_date(2000, month, 1) + interval '1 month' - interval '1 day'))
);
comment on table public.birthdays is 'Day and month only. Read and written through birthday_get, birthday_set and birthdays_soon';
alter table public.birthdays enable row level security;
revoke all on public.birthdays from anon, authenticated;
grant all on public.birthdays to service_role;

-- ── One birthday ─────────────────────────────────────────────────────────────
-- Also found when it was given for a guest who made a profile later
create or replace function private.birthday_of(p_profile uuid, p_person uuid default null)
 returns public.birthdays language sql stable security definer set search_path to ''
as $$
  select b.* from public.birthdays b
   where b.profile_id = p_profile or b.person_id = p_person
      or b.person_id in (select sp.id from public.stay_people sp where sp.profile_id = p_profile)
   order by b.profile_id is null, b.updated_at desc limit 1
$$;
revoke all on function private.birthday_of(uuid, uuid) from public, anon, authenticated;

-- p_md: 'MM-DD', or null to take it out
create or replace function private.birthday_save(p_profile uuid, p_person uuid, p_md text, p_by uuid, p_shown boolean default null)
 returns void language plpgsql security definer set search_path to ''
as $$
declare v_profile uuid := coalesce(p_profile, (select sp.profile_id from public.stay_people sp where sp.id = p_person)); v_was public.birthdays;
begin
  v_was := private.birthday_of(v_profile, p_person);
  delete from public.birthdays b where b.id <> v_was.id and (b.person_id = p_person or b.person_id in (select sp.id from public.stay_people sp where sp.profile_id = v_profile));
  if p_md is null then delete from public.birthdays where id = v_was.id; return; end if;
  if v_was.id is null then
    insert into public.birthdays (profile_id, person_id, month, day, shown, updated_by)
    values (v_profile, case when v_profile is null then p_person end, split_part(p_md, '-', 1)::smallint, split_part(p_md, '-', 2)::smallint, coalesce(p_shown, false), p_by);
  else
    update public.birthdays set profile_id = v_profile, person_id = case when v_profile is null then p_person end, month = split_part(p_md, '-', 1)::smallint,
           day = split_part(p_md, '-', 2)::smallint, shown = coalesce(p_shown, shown), updated_at = now(), updated_by = p_by where id = v_was.id;
  end if;
end $$;
revoke all on function private.birthday_save(uuid, uuid, text, uuid, boolean) from public, anon, authenticated;

-- The next time it's that day, from p_from on. 29 February is kept on the 28th in other years
create or replace function private.birthday_next(p_month int, p_day int, p_from date)
 returns date language sql immutable set search_path to ''
as $$
  select min(d) from (select make_date(y, p_month, least(p_day, extract(day from make_date(y, p_month, 1) + interval '1 month' - interval '1 day')::int)) as d
                        from generate_series(extract(year from p_from)::int, extract(year from p_from)::int + 1) y) x where d >= p_from
$$;
revoke all on function private.birthday_next(int, int, date) from public, anon, authenticated;

create or replace function public.birthday_get(p_profile uuid default null, p_person uuid default null)
 returns jsonb language plpgsql stable security definer set search_path to ''
as $$
declare b public.birthdays;
begin
  if (select auth.uid()) is null or not (coalesce(private.stays_host(), false) or coalesce(p_profile = (select auth.uid()) and p_person is null, false)) then
    raise exception 'Only the team and the person themself can see this' using errcode = '42501'; end if;
  b := private.birthday_of(p_profile, p_person);
  return case when b.id is not null then jsonb_build_object('month', b.month, 'day', b.day, 'shown', b.shown) end;
end $$;

create or replace function public.birthday_set(p_profile uuid default null, p_person uuid default null, p_month int default null, p_day int default null, p_shown boolean default null)
 returns void language plpgsql security definer set search_path to ''
as $$
declare me uuid := (select auth.uid()); v_profile uuid;
begin
  if me is null or not (coalesce(private.stays_host(), false) or coalesce(p_profile = me and p_person is null, false)) then
    raise exception 'Only the team and the person themself can change this' using errcode = '42501'; end if;
  if (p_profile is null) = (p_person is null) then raise exception 'Say whose birthday: a profile or a guest' using errcode = '22023'; end if;
  if p_shown is not null and p_profile is distinct from me then raise exception 'Only the person themself decides who sees it' using errcode = '42501'; end if;
  if (p_month is null) <> (p_day is null) then raise exception 'Give the day and the month' using errcode = '22023'; end if;
  if p_month is not null then
    begin perform make_date(2000, p_month, p_day); exception when others then raise exception 'That day doesn''t exist' using errcode = '22023'; end;
  end if;
  if p_profile is not null and not exists (select 1 from public.user_profiles where id = p_profile)
     or p_person is not null and not exists (select 1 from public.stay_people where id = p_person) then raise exception 'No such person' using errcode = 'P0002'; end if;
  perform private.birthday_save(p_profile, p_person, lpad(p_month::text, 2, '0') || '-' || lpad(p_day::text, 2, '0'), me, p_shown);
  v_profile := coalesce(p_profile, (select sp.profile_id from public.stay_people sp where sp.id = p_person));
  if p_month is not null then
    perform private.data_gap_known(array(select g.id from public.data_gaps g where g.kind = 'birthday' and (g.profile_id = v_profile or g.person_id = p_person)));
  elsif p_profile = me then
    -- Someone who takes their own birthday out isn't asked for it again
    update public.data_gaps set status = 'skipped', answered_by = me, answered_at = now(), answer = null, saved = null, ask_id = null, asked_to = null where kind = 'birthday' and profile_id = me;
  end if;
end $$;

-- ── Coming up ────────────────────────────────────────────────────────────────
-- here_then: they're here on the day. Otherwise they leave before it, and only the team hears about it
create or replace function private.birthdays_ahead(p_days int)
 returns table (profile_id uuid, person_id uuid, name text, on_day date, until date, here_then boolean, shown boolean)
 language sql stable security definer set search_path to ''
as $$
  with today as (select private.community_today() as d),
  who as (
    select distinct on (coalesce(w.profile_id, w.person_id)) w.* from (
      select o.profile_id, o.person_id, o.until, null::date as starts, 1 as pr, o.first_name, o.last_name from private.on_site_now() o where not coalesce(o.is_child, false)
      union all
      select p.profile_id, p.id, s.check_out, s.check_in, 2, p.first_name, p.last_name
        from public.stays s join public.stay_people p on p.stay_id = s.id, today
       where s.stage in ('confirmed', 'deposit_paid', 'fully_paid', 'arriving') and not p.is_child and s.check_in > today.d and s.check_in <= today.d + p_days
         and not exists (select 1 from public.presence t where t.profile_id = p.profile_id and t.presence = 'test')
    ) w order by coalesce(w.profile_id, w.person_id), w.pr, w.starts
  )
  select w.profile_id, case when w.profile_id is null then w.person_id end,
         coalesce(nullif(btrim(concat_ws(' ', u.first_name, u.last_name)), ''), nullif(btrim(concat_ws(' ', w.first_name, w.last_name)), ''), u.username, 'A guest'),
         n.d, w.until, t.here_then, b.shown
    from who w cross join today left join public.user_profiles u on u.id = w.profile_id
    cross join lateral private.birthday_of(w.profile_id, w.person_id) b
    cross join lateral (select private.birthday_next(b.month, b.day, today.d) as d) n
    cross join lateral (select coalesce(w.until is null or w.until >= n.d, false)
        -- The next stay covers it: changing rooms, or coming back
        or exists (select 1 from public.stays s join public.stay_people p on p.stay_id = s.id where p.profile_id = w.profile_id and n.d between s.check_in and s.check_out
                      and s.stage in ('confirmed', 'deposit_paid', 'fully_paid', 'arriving', 'on_site')) as here_then) t
   where b.id is not null and n.d <= today.d + p_days and (w.starts is null or w.starts <= n.d)
$$;
revoke all on function private.birthdays_ahead(int) from public, anon, authenticated;

create or replace function public.birthdays_soon()
 returns jsonb language plpgsql stable security definer set search_path to ''
as $$
declare me uuid := (select auth.uid()); team boolean := coalesce(private.stays_host(), false);
begin
  if me is null or not (team or coalesce(private.accepted_person(me), false)) then return '[]'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', coalesce(a.profile_id::text, 's-' || a.person_id), 'name', a.name, 'day', a.on_day, 'until', case when team then a.until end,
                 'here', a.here_then, 'shown', a.shown) order by a.on_day, a.name), '[]')
            from private.birthdays_ahead(7) a where a.profile_id is distinct from me and (team or a.shown and a.here_then));
end $$;

revoke all on function public.birthday_get(uuid, uuid), public.birthday_set(uuid, uuid, int, int, boolean), public.birthdays_soon() from public, anon;
grant execute on function public.birthday_get(uuid, uuid), public.birthday_set(uuid, uuid, int, int, boolean), public.birthdays_soon() to authenticated;

-- ── Data gaps ────────────────────────────────────────────────────────────────
-- The kinds as they stand, plus this one
do $$ declare c text; begin
  select pg_get_constraintdef(oid) into c from pg_constraint where conrelid = 'public.data_gaps'::regclass and conname = 'data_gaps_kind_check';
  if c is null then raise exception 'data_gaps_kind_check is missing'; end if;
  if position('birthday' in c) = 0 then
    if position('''email''::text' in c) = 0 then raise exception 'data_gaps_kind_check differs: %', c; end if;
    execute 'alter table public.data_gaps drop constraint data_gaps_kind_check, add constraint data_gaps_kind_check ' || replace(c, '''email''::text', '''email''::text, ''birthday''::text');
  end if;
end $$;

-- "12 March", "March 12th, 1990", "el 12 de marzo", "1990-03-12", "25/12": 'MM-DD', null unless it is one clear day. 3/4 could be two days
create or replace function private.gap_read_birthday(p text)
 returns text language plpgsql immutable set search_path to ''
as $$
declare
  months constant text[] := array['jan|ene', 'feb', 'mar', 'apr|abr', 'may', 'jun', 'jul', 'aug|ago', 'sep', 'oct', 'nov', 'dec|dic'];
  word constant text := '(jan(?:uary)?|ene(?:ro)?|feb(?:ruary|rero)?|mar(?:ch|zo)?|apr(?:il)?|abr(?:il)?|may(?:o)?|june?|junio|july?|julio|aug(?:ust)?|ago(?:sto)?|sept?(?:ember|iembre)?|oct(?:ober|ubre)?|nov(?:ember|iembre)?|dec(?:ember)?|dic(?:iembre)?)';
  t text := lower(coalesce(p, '')); found text[] := '{}'; m text[]; mon int; v text;
begin
  if t ~ '\m(or|between|maybe|perhaps|around|probably|o|entre|quiz[aá]s?|tal vez|como el)\M' then return null; end if;
  for m in
    select array[x[2], x[1]] from regexp_matches(t, '\m[0-9]{4}-([0-9]{2})-([0-9]{2})\M', 'g') x
    union all select array[x[1], x[2]] from regexp_matches(t, '\m([0-9]{1,2})(?:st|nd|rd|th)?(?: of| de)? ' || word || '\M', 'g') x
    union all select array[x[2], x[1]] from regexp_matches(t, '\m' || word || ' (?:the )?([0-9]{1,2})(?:st|nd|rd|th)?\M', 'g') x
    union all select case when x[2]::int > 12 then array[x[2], x[1]] when x[1]::int > 12 or x[1]::int = x[2]::int then array[x[1], x[2]] else array['0', '0'] end
                from regexp_matches(t, '(?:^|[^0-9/.-])([0-9]{1,2})[/.]([0-9]{1,2})(?:[/.][0-9]{2,4})?(?![0-9/])', 'g') x
  loop
    mon := case when m[2] ~ '^[0-9]+$' then m[2]::int end;
    for i in 1..12 loop if mon is null and m[2] ~ ('^(' || months[i] || ')') then mon := i; end if; end loop;
    begin v := to_char(make_date(2000, mon, m[1]::int), 'MM-DD'); exception when others then return null; end;
    if v is null then return null; end if;
    if not v = any (found) then found := found || v; end if;
  end loop;
  return case when cardinality(found) = 1 then found[1] end;
end $$;
revoke all on function private.gap_read_birthday(text) from public, anon, authenticated;

-- Priority 1 here now, 2 arriving in the next two weeks, 6 later
create or replace function private.birthday_gaps()
 returns table (key text, kind text, about text, profile_id uuid, person_id uuid, year_item_id uuid, initiative_id uuid, step_id uuid, priority smallint)
 language sql stable security definer set search_path to ''
as $$
  with today as (select private.community_today() as d)
  select distinct on (coalesce(w.profile_id, w.person_id)) 'birthday:' || coalesce(w.profile_id, w.person_id), 'birthday',
         left(coalesce(nullif(btrim(concat_ws(' ', u.first_name, u.last_name)), ''), nullif(btrim(concat_ws(' ', w.first_name, w.last_name)), ''), u.username, 'A guest'), 160),
         w.profile_id, case when w.profile_id is null then w.person_id end, null::uuid, null::uuid, null::uuid, w.pr::smallint
    from (select o.profile_id, o.person_id, o.first_name, o.last_name, 1 as pr from private.on_site_now() o where not coalesce(o.is_child, false)
          union all
          select p.profile_id, p.id, p.first_name, p.last_name, case when s.check_in <= today.d + 14 then 2 else 6 end
            from public.stays s join public.stay_people p on p.stay_id = s.id, today
           where s.stage in ('confirmed', 'deposit_paid', 'fully_paid', 'arriving') and not p.is_child and s.check_in > today.d
             and not exists (select 1 from public.presence t where t.profile_id = p.profile_id and t.presence = 'test')) w
    left join public.user_profiles u on u.id = w.profile_id
   where (private.birthday_of(w.profile_id, w.person_id)).id is null
   order by coalesce(w.profile_id, w.person_id), w.pr
$$;
revoke all on function private.birthday_gaps() from public, anon, authenticated;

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

select pg_temp.edit('private.data_gaps_now()', 'birthday_gaps', 'union all select * from private.stay_money_gaps()',
  'union all select * from private.stay_money_gaps()
  union all select * from private.birthday_gaps()');
select pg_temp.edit('private.data_gap_short(text,boolean)', 'birthday', 'when ''diet'' then', 'when ''birthday'' then case when p_es then ''cumpleaños'' else ''birthday'' end when ''diet'' then');
select pg_temp.edit('private.data_gap_text(public.data_gaps,uuid,text)', 'birthday',
  'when ''diet'' then case when me.is_me then ''¿qué comes', 'when ''birthday'' then case when me.is_me then ''¿qué día es tu cumpleaños? El día y el mes bastan.'' else ''¿qué día es el cumpleaños de '' || g.about || ''? El día y el mes bastan.'' end
        when ''diet'' then case when me.is_me then ''¿qué comes',
  'when ''diet'' then case when me.is_me then ''what do you eat', 'when ''birthday'' then case when me.is_me then ''when is your birthday? The day and month are enough.'' else ''when is the birthday of '' || g.about || ''? The day and month are enough.'' end
        when ''diet'' then case when me.is_me then ''what do you eat');
-- Along with the rest about one person, as its last line
select pg_temp.edit('private.data_gap_group(public.data_gaps,uuid)', 'birthday', '''diet'', ''leaving'')', '''diet'', ''leaving'', ''birthday'')', 'when ''leaving'' then 3 else 4 end', 'when ''leaving'' then 3 when ''birthday'' then 5 else 4 end');
select pg_temp.edit('private.data_gap_send(uuid,uuid,uuid)', 'birthday', 'when ''leaving'' then 3 else 4 end', 'when ''leaving'' then 3 when ''birthday'' then 5 else 4 end');
select pg_temp.edit('private.data_gap_fill(uuid,text,text,uuid,text)', 'birthday',
  'if g.kind in (''email'', ''phone'') and private.gap_read_email(', 'if g.kind = ''birthday'' and t ~* ''\m(rather not|prefers? not|does not want|doesn.?t want|prefier[eo] no)\M'' then
    update public.data_gaps set status = ''skipped'', answer = t, ask_id = null, asked_to = null, answered_at = now(), answered_by = p_by, via = p_via where id = g.id;
    if g.ask_id is not null and p_via = ''portal'' then
      update public.whatsapp_team_asks set status = ''closed'' where id = g.ask_id and status = ''sent'' and not exists (select 1 from public.data_gaps o where o.ask_id = g.ask_id and o.status = ''asked'');
    end if;
    return ''skipped'';
  end if;
  if g.kind in (''email'', ''phone'') and private.gap_read_email(',
  'elsif g.kind = ''leaving'' then', 'elsif g.kind = ''birthday'' then
    v := coalesce(private.gap_read_birthday(t), private.gap_read_birthday(raw));
    if v is not null then
      select to_jsonb(to_char(make_date(2000, b.month, b.day), ''MM-DD'')) into v_old from private.birthday_of(g.profile_id, g.person_id) b where b.id is not null;
      perform private.birthday_save(g.profile_id, g.person_id, v, p_by);
      v_new := to_jsonb(v);
    end if;
  elsif g.kind = ''leaving'' then');
-- Undo, only while it is still what the answer wrote
select pg_temp.edit('public.data_gap_act(uuid,text,uuid)', 'birthday', 'elsif g.kind = ''leaving'' then update',
  'elsif g.kind = ''birthday'' then
        if (select to_char(make_date(2000, b.month, b.day), ''MM-DD'') from private.birthday_of(g.profile_id, g.person_id) b where b.id is not null) = g.saved->>''new'' then
          perform private.birthday_save(g.profile_id, g.person_id, v_old #>> ''{}'', me); end if;
      elsif g.kind = ''leaving'' then update');
select pg_temp.edit('private.whatsapp_capture_place(uuid,uuid,jsonb)', 'birthday', 'when ''diet'' then ''what '' || g.about', 'when ''birthday'' then g.about || ''''''s birthday'' when ''diet'' then ''what '' || g.about',
  'elsif g.status = ''skipped'' then v_label := left(', 'elsif g.status = ''skipped'' and g.kind = ''birthday'' then v_label := left(g.about || ''''''s birthday: not asked again'', 200); v_place := ''portal'';
    elsif g.status = ''skipped'' then v_label := left(');
-- Alone only after everything else, and not for someone who comes much later. One that got no answer for most of a day gives
-- way to what came up since, and after three tries it only waits on the page
select pg_temp.edit('private.data_gaps_sweep()', 'birthday',
  'end nulls last, coalesce(', 'end nulls last, d.kind = ''birthday'', coalesce(',
  'and not (d.kind = ''step_lead'' and d.priority > 1)', 'and not (d.kind = ''step_lead'' and d.priority > 1)
       and not (d.kind = ''birthday'' and d.priority > 2)',
  'for g in', 'if v_in_hours then
    update public.whatsapp_team_asks q set status = ''closed''
      from public.data_gaps d where d.ask_id = q.id and d.kind = ''birthday'' and d.status = ''asked'' and d.asked_at < now() - interval ''20 hours'' and q.status = ''sent''
       and not exists (select 1 from public.data_gaps o where o.ask_id = q.id and o.kind <> ''birthday'' and o.status = ''asked'');
    update public.data_gaps d set status = ''open'', ask_id = null, asked_to = null, ask_after = now() + interval ''20 hours''
      from public.whatsapp_team_asks q where q.id = d.ask_id and q.status = ''closed'' and d.kind = ''birthday'' and d.status = ''asked'';
  end if;
  for g in');
-- Nice to know, so not what the "data gaps" light counts
do $$ begin
  if to_regprocedure('private.brain_measure_data_gaps()') is not null then
    perform pg_temp.edit('private.brain_measure_data_gaps()', 'birthday', 'where status in', 'where kind <> ''birthday'' and status in');
  end if;
end $$;

-- ── The same from WhatsApp and /api/mcp ──────────────────────────────────────
insert into private.hub_actions (name, fn, about, looks, ask, after) values
 ('birthdays_soon', 'public.birthdays_soon', 'whose birthday is in the next 7 days while they are here. here false: they leave before it', true, false, null),
 ('birthday_get', 'public.birthday_get', 'one person''s birthday, day and month: p_profile, or p_person for a guest with no profile', true, false, null),
 ('birthday_set', 'public.birthday_set', 'save someone''s birthday: p_profile, or p_person for a guest with no profile, with p_month and p_day. Never ask for a year or an age. Leave p_shown out', false, false, null)
on conflict (name) do update set fn = excluded.fn, about = excluded.about, looks = excluded.looks, ask = excluded.ask, after = excluded.after;
update private.hub_actions set who = 'lead' where name = 'birthdays_soon';

select private.data_gaps_refresh();
commit;
notify pgrst, 'reload schema';
