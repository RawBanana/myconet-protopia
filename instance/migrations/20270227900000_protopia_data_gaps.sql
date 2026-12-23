-- Protopia: data gaps (Roux, 23 Dec 2026: "they should be highlighted when we have data gaps, and we should work through
-- them as one of our priorities. We can even send an update with a question that just says data gap").
--
--   data_gaps          one row per missing fact: what, about whom, who was asked, the answer. The one list of what the
--                      portal doesn't know; the living brain adds to it with private.data_gap_add()
--   data_gap_settings  whether questions go out on WhatsApp, when, how many a day, and who is asked first
--   profile_contacts   a person's contact email and phone when their account has none or only a stand-in address.
--                      Never the sign-in email: a wrong one there would lock someone out
--
-- How it works: every 5 minutes private.data_gaps_sweep() compares the list with the portal's own data (a gap filled
-- anywhere closes itself) and, when sending is on, asks ONE question at a time per person, as an ordinary team question
-- (whatsapp_team_asks, topic 'data_gap'), so the website needs no change. When the answer comes back, a trigger reads it
-- and fills the field. What it can't read safely waits as 'check' on /data-gaps. Every saved answer can be undone.
--
-- Roux first (23 Dec): "every time I answer a question, you can ask me another question ... always focused on what's
-- next in our order of events". So for now every question goes to Roux: one at a time, the next within a minute or two of
-- an answer, no daily limit, and an unanswered one waits instead of piling up. That is whatsapp_team_people.only_gaps;
-- without an open question such a number is treated like any guest's, so Roux can still test the booking assistant.
-- The next question is the one the order of events needs first: who leads the two next steps and what the brain asks
-- about them, then people here, people arriving, events, projects.
--
-- Outside the 24-hour WhatsApp window Meta wants an approved template. protopia_team_checkin is refused for now;
-- protopia_team_alert is approved and takes one line of text, so an only_gaps person is asked with that. Others only
-- inside their window.
-- Who reads the list: admins and the hospitality lead; anyone sees the gaps about themselves. Safe to run again.

begin;

-- ── Tables ───────────────────────────────────────────────────────────────────
create table if not exists public.profile_contacts (
  profile_id  uuid primary key references public.user_profiles(id) on delete cascade,
  email       text check (email is null or (email = lower(email) and email ~ '^[^\s@]+@[^\s@]+\.[^\s@]+$')),
  phone       text check (phone is null or phone ~ '^\+[1-9][0-9]{6,14}$'),
  updated_at  timestamptz not null default now(),
  updated_by  uuid references public.user_profiles(id) on delete set null
);

create table if not exists public.data_gap_settings (
  id           boolean primary key default true check (id),
  -- Questions go out by themselves only when this is on
  whatsapp_on  boolean not null default false,
  ask_from     time not null default '09:30',
  ask_until    time not null default '18:00' check (ask_until > ask_from),
  -- Ask people about themselves first. Off: only the people below are asked
  ask_self     boolean not null default false,
  per_day      smallint not null default 5 check (per_day between 1 and 20),
  -- Asked in this order about people, and about events and projects. They must be on the team's WhatsApp list
  ask_people   uuid[] not null default '{}',
  ask_plans    uuid[] not null default '{}',
  updated_at   timestamptz not null default now(),
  updated_by   uuid references public.user_profiles(id) on delete set null
);

create table if not exists public.data_gaps (
  id            uuid primary key default gen_random_uuid(),
  -- kind and subject, once: 'email:<uuid>'
  key           text not null unique check (length(key) between 3 and 120),
  kind          text not null check (kind in ('email', 'phone', 'leaving', 'diet', 'event_lead', 'event_people', 'event_price', 'project_lead', 'step_lead', 'other')),
  -- Who or what it is about, as people read it
  about         text not null check (length(btrim(about)) between 1 and 160),
  -- Only for kind 'other': the question itself
  question      text check (length(question) <= 500),
  question_es   text check (length(question_es) <= 500),
  profile_id    uuid references public.user_profiles(id) on delete cascade,
  -- Someone on a stay with no profile
  person_id     uuid references public.stay_people(id) on delete cascade,
  year_item_id  uuid references public.year_items(id) on delete cascade,
  initiative_id uuid references public.initiatives(id) on delete cascade,
  -- A step in the order of events (brain_steps)
  step_id       uuid,
  -- 1 the next steps and people here now, 2 arriving soon, 3 events, 4 projects, 5 the rest
  priority      smallint not null default 5 check (priority between 1 and 9),
  source        text not null default 'portal' check (source in ('portal', 'brain', 'person')),
  -- open: nobody is being asked. asked: a question is out. check: answered, but the answer needs a person.
  -- answered: filled in. skipped: we don't need it. gone: filled in elsewhere, or no longer matters
  status        text not null default 'open' check (status in ('open', 'asked', 'check', 'answered', 'skipped', 'gone')),
  -- Ask this person first
  ask_user      uuid references public.user_profiles(id) on delete set null,
  ask_id        uuid references public.whatsapp_team_asks(id) on delete set null,
  asked_to      uuid references public.user_profiles(id) on delete set null,
  asked_at      timestamptz,
  tries         smallint not null default 0,
  -- "I'll ask them": not asked again before this
  ask_after     timestamptz,
  -- People who said they don't know: not asked again
  unknown_by    uuid[] not null default '{}',
  answer        text check (length(answer) <= 1000),
  answered_by   uuid references public.user_profiles(id) on delete set null,
  answered_at   timestamptz,
  via           text check (via in ('portal', 'whatsapp')),
  -- What was written, to undo it: { "old": …, "new": … }. Null when nothing was saved
  saved         jsonb,
  found_at      timestamptz not null default now(),
  check (kind <> 'other' or question is not null)
);
create index if not exists data_gaps_status on public.data_gaps (status, priority);
create index if not exists data_gaps_profile on public.data_gaps (profile_id);
create index if not exists data_gaps_ask on public.data_gaps (ask_id);

alter table public.profile_contacts enable row level security;
alter table public.data_gap_settings enable row level security;
alter table public.data_gaps enable row level security;
revoke all on public.profile_contacts, public.data_gap_settings, public.data_gaps from anon, authenticated;
grant select on public.profile_contacts, public.data_gaps to authenticated;
grant select, update (whatsapp_on, ask_from, ask_until, ask_self, per_day, ask_people, ask_plans) on public.data_gap_settings to authenticated;
grant all on public.profile_contacts, public.data_gap_settings, public.data_gaps to service_role;

drop policy if exists "contacts: the team and yourself" on public.profile_contacts;
create policy "contacts: the team and yourself" on public.profile_contacts for select to authenticated
  using ((select private.stays_host()) or profile_id = (select auth.uid()));
drop policy if exists "gaps: the team and yourself" on public.data_gaps;
create policy "gaps: the team and yourself" on public.data_gaps for select to authenticated
  using ((select private.stays_host()) or profile_id = (select auth.uid()));
drop policy if exists "gap settings: the team reads" on public.data_gap_settings;
create policy "gap settings: the team reads" on public.data_gap_settings for select to authenticated using ((select private.stays_host()));
drop policy if exists "gap settings: admins change" on public.data_gap_settings;
create policy "gap settings: admins change" on public.data_gap_settings for update to authenticated
  using ((select private.my_role()) = 'admin') with check ((select private.my_role()) = 'admin');

create or replace function private.data_gap_settings_touch()
 returns trigger language plpgsql set search_path to ''
as $$ begin new.updated_at := now(); new.updated_by := (select auth.uid()); return new; end $$;
drop trigger if exists data_gap_settings_touch on public.data_gap_settings;
create trigger data_gap_settings_touch before update on public.data_gap_settings for each row execute function private.data_gap_settings_touch();

-- Asked only the data gap questions: no task lists, and without an open question their messages are a guest's
alter table public.whatsapp_team_people add column if not exists only_gaps boolean not null default false;

-- To start: whoever is already marked only_gaps is asked everything. Live that is Roux, added by hand on 23 Dec: this
-- repository is public, so no phone number here
insert into public.data_gap_settings (id, whatsapp_on, ask_people, ask_plans)
select true, cardinality(x.ids) > 0, x.ids, x.ids
  from (select array(select user_id from public.whatsapp_team_people where only_gaps) as ids) x
on conflict (id) do nothing;

-- ── What counts as known ─────────────────────────────────────────────────────
-- An address we can write to, or null for the stand-ins accounts were made with
create or replace function private.real_email(p text)
 returns text language sql immutable set search_path to ''
as $$
  select case when p is null or lower(p) ~ '(\.invalid$|@unclaimed\.|\.(portal|whatsapp)@protopia\.community$)' or p !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$'
    then null else lower(btrim(p)) end
$$;
revoke all on function private.real_email(text) from public, anon;

create or replace function private.contact_email(p_profile uuid, p_person uuid default null)
 returns text language sql stable security definer set search_path to ''
as $$
  select coalesce(
    (select c.email from public.profile_contacts c where c.profile_id = p_profile),
    (select private.real_email(u.email) from auth.users u where u.id = p_profile),
    (select private.real_email(sp.email) from public.stay_people sp
      where (sp.id = p_person or sp.profile_id = p_profile) and private.real_email(sp.email) is not null order by sp.created_at desc limit 1))
$$;
revoke all on function private.contact_email(uuid, uuid) from public, anon, authenticated;

create or replace function private.contact_phone(p_profile uuid, p_person uuid default null)
 returns text language sql stable security definer set search_path to ''
as $$
  select coalesce(
    (select c.phone from public.profile_contacts c where c.profile_id = p_profile),
    (select '+' || t.phone from public.whatsapp_team_people t where t.user_id = p_profile),
    (select sc.phone from public.stay_contacts sc join public.stay_people sp on sp.id = sc.person_id
      where (sp.id = p_person or sp.profile_id = p_profile) and sc.phone is not null order by sc.updated_at desc limit 1))
$$;
revoke all on function private.contact_phone(uuid, uuid) from public, anon, authenticated;

-- Everything missing right now
create or replace function private.data_gaps_now()
 returns table (key text, kind text, about text, profile_id uuid, person_id uuid, year_item_id uuid, initiative_id uuid, step_id uuid, priority smallint)
 language sql stable security definer set search_path to ''
as $$
  with today as (select private.community_today() as d),
  -- Adults here now, then those arriving in the next two weeks, once each
  who as (
    select distinct on (coalesce(w.profile_id, w.person_id)) w.* from (
      select o.profile_id, o.person_id, o.until, 1 as pr,
             coalesce(nullif(btrim(concat_ws(' ', u.first_name, u.last_name)), ''), nullif(btrim(concat_ws(' ', o.first_name, o.last_name)), ''), u.username) as name
        from private.on_site_now() o left join public.user_profiles u on u.id = o.profile_id where not o.is_child
      union all
      select p.profile_id, p.id, s.check_out, 2,
             coalesce(nullif(btrim(concat_ws(' ', u.first_name, u.last_name)), ''), btrim(concat_ws(' ', p.first_name, p.last_name)))
        from public.stays s join public.stay_people p on p.stay_id = s.id left join public.user_profiles u on u.id = p.profile_id, today
       where s.stage in ('confirmed', 'deposit_paid', 'fully_paid', 'arriving') and not p.is_child
         and s.check_in > today.d and s.check_in <= today.d + 14
         and not exists (select 1 from public.presence t where t.profile_id = p.profile_id and t.presence = 'test')
    ) w order by coalesce(w.profile_id, w.person_id), w.pr
  )
  select 'email:' || coalesce(w.profile_id, w.person_id), 'email', left(w.name, 160), w.profile_id, case when w.profile_id is null then w.person_id end, null::uuid, null::uuid, null::uuid, w.pr::smallint
    from who w where private.contact_email(w.profile_id, w.person_id) is null
  union all
  select 'phone:' || coalesce(w.profile_id, w.person_id), 'phone', left(w.name, 160), w.profile_id, case when w.profile_id is null then w.person_id end, null, null, null, w.pr::smallint
    from who w where private.contact_phone(w.profile_id, w.person_id) is null
  union all
  -- What they eat: the kitchen counts on it. An empty answer counts as none given
  select 'diet:' || w.profile_id, 'diet', left(w.name, 160), w.profile_id, null, null, null, null, w.pr::smallint
    from who w where w.pr = 1 and w.profile_id is not null
     and not exists (select 1 from public.user_food f where f.user_id = w.profile_id and (cardinality(f.diet) > 0 or coalesce(btrim(f.diet_other), '') <> ''))
  union all
  -- Here on the team's word with no end, and no stay that says when. Staff and the owner's team live here
  select 'leaving:' || w.profile_id, 'leaving', left(w.name, 160), w.profile_id, null, null, null, null, w.pr::smallint
    from who w, today where w.pr = 1 and w.until is null and w.profile_id is not null
     and exists (select 1 from public.presence t where t.profile_id = w.profile_id and t.presence = 'on_site')
     and coalesce((select sp.stay_type from public.schedule_people sp where sp.profile_id = w.profile_id), '') not in ('team', 'staff')
     and not exists (select 1 from public.stay_people p join public.stays s on s.id = p.stay_id
                      where p.profile_id = w.profile_id and s.check_out > today.d and s.stage in ('confirmed', 'deposit_paid', 'fully_paid', 'arriving', 'on_site'))
  union all
  select k.kind || ':' || y.id, k.kind, y.title, null, null, y.id, null, null, 3::smallint
    from public.year_items y, today, lateral (values
      ('event_lead', y.lead_id is null and coalesce(btrim(y.lead_name), '') = ''),
      ('event_people', y.people is null),
      ('event_price', coalesce(btrim(y.price), '') = '')) k(kind, missing)
   where k.missing and y.status in ('held', 'confirmed') and y.starts_on between today.d and today.d + 90
  union all
  select 'project_lead:' || i.id, 'project_lead', left(i.title, 160), null, null, null, i.id, null, 4::smallint
    from public.initiatives i where i.status = 'active' and i.lead_user_id is null
  union all
  -- Who leads each step of the order of events: the two next ones first
  select 'step_lead:' || b.id, 'step_lead', left(b.title, 160), null, null, null, null, b.id, (case when b.n <= 2 then 1 else 5 end)::smallint
    from (select b.*, row_number() over (order by b.sort, b.created_at) as n from public.brain_steps b where b.layer = 'path' and not b.parked) b
    left join public.initiatives i on i.id = b.initiative_id
   where b.lead_id is null and i.lead_user_id is null
$$;
revoke all on function private.data_gaps_now() from public, anon, authenticated;

-- Brings the list up to date. Writes only what changed, so open pages aren't told to read again for nothing
create or replace function private.data_gaps_refresh()
 returns void language plpgsql security definer set search_path to ''
as $$
begin
  create temp table if not exists _gaps_now on commit drop as select * from private.data_gaps_now() limit 0;
  truncate pg_temp._gaps_now;
  insert into pg_temp._gaps_now select * from private.data_gaps_now();

  insert into public.data_gaps (key, kind, about, profile_id, person_id, year_item_id, initiative_id, step_id, priority)
  select n.key, n.kind, n.about, n.profile_id, n.person_id, n.year_item_id, n.initiative_id, n.step_id, n.priority from pg_temp._gaps_now n
  on conflict (key) do nothing;

  update public.data_gaps g set about = n.about, priority = n.priority
    from pg_temp._gaps_now n where n.key = g.key and (g.about, g.priority) is distinct from (n.about, n.priority);

  -- Missing again: someone left and came back, or took the saved answer out. An answer such as "no end date" saved
  -- nothing (saved is null) and stays answered
  update public.data_gaps g set status = 'open', ask_id = null, asked_to = null, asked_at = null, tries = 0, ask_after = null, answer = null, answered_by = null, answered_at = null, via = null, saved = null
    from pg_temp._gaps_now n
   where n.key = g.key and (g.status = 'gone' or (g.status = 'answered' and g.saved is not null));

  -- Filled in elsewhere, or no longer matters. The brain's own questions close only with an answer
  update public.data_gaps g set status = 'gone'
   where g.kind <> 'other' and g.status in ('open', 'asked', 'check') and not exists (select 1 from pg_temp._gaps_now n where n.key = g.key);
  -- The question on WhatsApp no longer needs an answer
  update public.whatsapp_team_asks a set status = 'closed'
    from public.data_gaps g where g.ask_id = a.id and a.status = 'sent' and g.status in ('gone', 'answered', 'skipped');
end $$;
revoke all on function private.data_gaps_refresh() from public, anon, authenticated;

-- ── The question ─────────────────────────────────────────────────────────────
create or replace function private.data_gap_text(g public.data_gaps, p_to uuid, p_lang text)
 returns text language sql stable security definer set search_path to ''
as $$
  select case when p_lang = 'es' then 'Dato que falta: ' else 'Data gap: ' end || q.t || ' ' ||
         case when p_lang = 'es' then 'Responde solo con el dato, o di que no lo sabes.' else 'Just reply with the answer, or say you don''t know.' end
    from (select case
      when p_lang = 'es' then case g.kind
        when 'email' then case when me.is_me then '¿cuál es tu correo electrónico?' else '¿cuál es el correo electrónico de ' || g.about || '?' end
        when 'phone' then case when me.is_me then '¿cuál es tu número de WhatsApp, con el código del país?' else '¿cuál es el número de WhatsApp de ' || g.about || ', con el código del país?' end
        when 'diet' then case when me.is_me then '¿qué comes: de todo, vegetariano, vegano o sin gluten?' else '¿qué come ' || g.about || ': de todo, vegetariano, vegano o sin gluten?' end
        when 'leaving' then case when me.is_me then '¿qué día te vas de Protopia?' else '¿qué día se va ' || g.about || ' de Protopia?' end
        when 'event_lead' then '¿quién lidera "' || g.about || '"?'
        when 'event_people' then '¿cuántas personas esperamos en "' || g.about || '"?'
        when 'event_price' then '¿cuánto cuesta "' || g.about || '" por persona?'
        when 'step_lead' then '¿quién lidera "' || g.about || '"?'
        when 'project_lead' then '¿quién lidera el proyecto "' || g.about || '"?'
        else coalesce(g.question_es, g.question) end
      else case g.kind
        when 'email' then case when me.is_me then 'what is your email address?' else 'what is the email address of ' || g.about || '?' end
        when 'phone' then case when me.is_me then 'what is your WhatsApp number, with the country code?' else 'what is the WhatsApp number of ' || g.about || ', with the country code?' end
        when 'diet' then case when me.is_me then 'what do you eat: everything, vegetarian, vegan or gluten free?' else 'what does ' || g.about || ' eat: everything, vegetarian, vegan or gluten free?' end
        when 'leaving' then case when me.is_me then 'what day do you leave Protopia?' else 'what day does ' || g.about || ' leave Protopia?' end
        when 'event_lead' then 'who leads "' || g.about || '"?'
        when 'event_people' then 'how many people do we expect at "' || g.about || '"?'
        when 'event_price' then 'what does "' || g.about || '" cost per person?'
        when 'step_lead' then 'who leads "' || g.about || '"?'
        when 'project_lead' then 'who leads the project "' || g.about || '"?'
        else g.question end
      end as t from (select g.profile_id is not null and g.profile_id = p_to as is_me) me) q
$$;
revoke all on function private.data_gap_text(public.data_gaps, uuid, text) from public, anon, authenticated;

-- ── Reading an answer ────────────────────────────────────────────────────────
-- Each returns null unless there is exactly one clear value
create or replace function private.gap_read_email(p text)
 returns text language sql immutable set search_path to ''
as $$
  select case when count(distinct e) = 1 then min(e) end
    from (select private.real_email(rtrim(m[1], '.')) as e from regexp_matches(lower(coalesce(p, '')), '([a-z0-9._%+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+)', 'g') m) x
$$;
-- A number with its country code. Eight digits alone are Costa Rican
create or replace function private.gap_read_phone(p text)
 returns text language sql immutable set search_path to ''
as $$
  select case when count(distinct n) = 1 then min(n) end from (
    select case when d ~ '^00' then '+' || substr(d, 3) when raw ~ '^\s*\+' then '+' || d when length(d) = 8 and d ~ '^[2-8]' then '+506' || d
                when d ~ '^506[2-8][0-9]{7}$' then '+' || d end as n
      from (select m[1] as raw, regexp_replace(m[1], '\D', '', 'g') as d from regexp_matches(coalesce(p, ''), '(\+?[0-9][0-9 ().-]{6,20}[0-9])', 'g') m) y
  ) x where n is null or n ~ '^\+[1-9][0-9]{6,14}$' having bool_and(n is not null)
$$;
-- "15 January", "Jan 15th", "2027-01-15", "el 15 de enero": the next such day, within a year
create or replace function private.gap_read_date(p text, p_today date)
 returns date language plpgsql immutable set search_path to ''
as $$
declare
  months constant text[] := array['jan|ene', 'feb', 'mar', 'apr|abr', 'may', 'jun', 'jul', 'aug|ago', 'sep', 'oct', 'nov', 'dec|dic'];
  t text := lower(coalesce(p, ''));
  word constant text := '(jan(?:uary)?|ene(?:ro)?|feb(?:ruary|rero)?|mar(?:ch|zo)?|apr(?:il)?|abr(?:il)?|may(?:o)?|june?|junio|july?|julio|aug(?:ust)?|ago(?:sto)?|sept?(?:ember|iembre)?|oct(?:ober|ubre)?|nov(?:ember|iembre)?|dec(?:ember)?|dic(?:iembre)?)';
  found date[] := '{}';
  m text[]; mon int; d date; y int;
begin
  -- "15 or 16 January", "maybe the 3rd": for a person to read
  if t ~ '\m(or|between|maybe|perhaps|around|probably|o|entre|quiz[aá]s?|tal vez|como el)\M' then return null; end if;
  for m in select regexp_matches(t, '\m(20[0-9]{2})-([0-9]{2})-([0-9]{2})\M', 'g') loop
    begin found := found || make_date(m[1]::int, m[2]::int, m[3]::int); exception when others then return null; end;
  end loop;
  if found = '{}' then
    for m in
      select array[x[1], x[2], x[3]] from regexp_matches(t, '\m([0-9]{1,2})(?:st|nd|rd|th)?(?: of| de)? ' || word || '\M(?:,? (?:de |del )?(20[0-9]{2}))?', 'g') x
      union
      select array[x[2], x[1], x[3]] from regexp_matches(t, '\m' || word || ' (?:the )?([0-9]{1,2})(?:st|nd|rd|th)?\M(?:,? (20[0-9]{2}))?', 'g') x
    loop
      mon := null;
      for i in 1..12 loop if m[2] ~ ('^(' || months[i] || ')') then mon := i; end if; end loop;
      y := coalesce(m[3]::int, extract(year from p_today)::int);
      begin
        d := make_date(y, mon, m[1]::int);
        if m[3] is null and d < p_today then d := make_date(y + 1, mon, m[1]::int); end if;
      exception when others then return null; end;
      if not d = any (found) then found := found || d; end if;
    end loop;
  end if;
  if cardinality(found) <> 1 or found[1] <= p_today or found[1] > p_today + 366 then return null; end if;
  return found[1];
end $$;
-- user_food.diet. Null when it isn't one of the choices, or says what someone is not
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
  return case when cardinality(out) > 0 then out end;
end $$;
-- One person named in the answer; "me" is whoever answered
create or replace function private.gap_read_person(p text, p_by uuid)
 returns uuid language plpgsql stable security definer set search_path to ''
as $$
declare ids uuid[];
begin
  select array_agg(u.id) into ids from public.user_profiles u
   where length(btrim(u.first_name)) >= 2 and u.approved
     and coalesce(p, '') ~* ('\m' || regexp_replace(btrim(u.first_name), '([.*+?^${}()|\[\]\\])', '\\\1', 'g') || '\M')
     and not exists (select 1 from public.presence t where t.profile_id = u.id and t.presence = 'test');
  if cardinality(ids) = 1 then return ids[1]; end if;
  if ids is null and coalesce(p, '') ~* '^\W*(i|me|i am|i''m|i will|i''ll|yo|soy yo)\M' then return p_by; end if;
  -- The short form of the answerer's own name: "Roux" for Androux
  if ids is null and exists (select 1 from public.user_profiles u, regexp_split_to_table(lower(coalesce(p, '')), '\W+') w
                              where u.id = p_by and length(w) >= 4 and lower(btrim(u.first_name)) like '%' || w) then return p_by; end if;
  return null;
end $$;
revoke all on function private.gap_read_email(text), private.gap_read_phone(text), private.gap_read_date(text, date), private.gap_read_diet(text),
  private.gap_read_person(text, uuid) from public, anon, authenticated;

-- ── Filling it in ────────────────────────────────────────────────────────────
-- p_text: the answer; p_raw: their exact words when p_text is a summary. Returns the gap's new status
create or replace function private.data_gap_fill(p_id uuid, p_text text, p_raw text, p_by uuid, p_via text)
 returns text language plpgsql security definer set search_path to ''
as $$
declare
  g public.data_gaps;
  t text := left(btrim(coalesce(p_text, '')), 1000);
  raw text := btrim(coalesce(p_raw, ''));
  v text; v_old jsonb; v_new jsonb; v_date date; v_diet text[]; v_id uuid; v_n int;
  v_status text := 'check';
begin
  select * into g from public.data_gaps where id = p_id for update;
  if g.id is null then raise exception 'That gap is gone.' using errcode = 'P0002'; end if;
  if g.status not in ('open', 'asked', 'check') then raise exception 'This one is already filled in.' using errcode = 'P0001'; end if;
  if t = '' then raise exception 'Write the answer first.' using errcode = 'P0001'; end if;

  -- From someone who is asked everything, "I'll find out", "later" or "I don't know" means: the next one, and this one again later
  if p_via = 'whatsapp' and exists (select 1 from public.whatsapp_team_people where user_id = p_by and only_gaps) and private.gap_read_email(raw) is null and private.gap_read_phone(raw) is null
     and (t || ' ' || raw) ~* '\m(don.?t know|do not know|doesn.?t know|does not know|not sure|no idea|find out|(i.?ll|i will|will|let me|need to|going to|have to) (ask|check)|later|skip|not now)\M' then
    update public.data_gaps set status = 'open', ask_id = null, asked_to = null, tries = greatest(tries - 1, 0), ask_after = now() + interval '20 hours' where id = g.id;
    return 'open';
  end if;
  -- They don't know: remembered, and someone else is asked
  if p_via = 'whatsapp' and (t || ' ' || raw) ~* '\m(don.?t know|do not know|doesn.?t know|does not know|not sure|no idea|no s[eé]|ni idea|no lo s[eé])' and private.gap_read_email(raw) is null then
    update public.data_gaps set status = 'open', ask_id = null, asked_to = null,
           unknown_by = case when p_by is null or p_by = any (unknown_by) then unknown_by else unknown_by || p_by end where id = g.id;
    return 'open';
  end if;

  if g.kind = 'email' then
    v := coalesce(private.gap_read_email(t), private.gap_read_email(raw));
    if v is not null and g.profile_id is not null then
      select to_jsonb(c.email) into v_old from public.profile_contacts c where c.profile_id = g.profile_id;
      insert into public.profile_contacts as c (profile_id, email, updated_by) values (g.profile_id, v, p_by)
      on conflict (profile_id) do update set email = excluded.email, updated_at = now(), updated_by = excluded.updated_by;
      v_new := to_jsonb(v);
    elsif v is not null then
      select to_jsonb(p.email) into v_old from public.stay_people p where p.id = g.person_id;
      update public.stay_people set email = v where id = g.person_id;
      v_new := to_jsonb(v);
    end if;
  elsif g.kind = 'phone' then
    v := coalesce(private.gap_read_phone(t), private.gap_read_phone(raw));
    if v is not null and g.profile_id is not null then
      select to_jsonb(c.phone) into v_old from public.profile_contacts c where c.profile_id = g.profile_id;
      insert into public.profile_contacts as c (profile_id, phone, updated_by) values (g.profile_id, v, p_by)
      on conflict (profile_id) do update set phone = excluded.phone, updated_at = now(), updated_by = excluded.updated_by;
      v_new := to_jsonb(v);
    elsif v is not null then
      select to_jsonb(c.phone) into v_old from public.stay_contacts c where c.person_id = g.person_id;
      insert into public.stay_contacts as c (person_id, phone) values (g.person_id, v)
      on conflict (person_id) do update set phone = excluded.phone;
      v_new := to_jsonb(v);
    end if;
  elsif g.kind = 'diet' then
    v_diet := coalesce(private.gap_read_diet(t), private.gap_read_diet(raw));
    if v_diet is not null then
      select to_jsonb(f.diet) into v_old from public.user_food f where f.user_id = g.profile_id;
      insert into public.user_food as f (user_id, diet) values (g.profile_id, v_diet)
      on conflict (user_id) do update set diet = excluded.diet, updated_at = now();
      v_new := to_jsonb(v_diet);
    end if;
  elsif g.kind = 'leaving' then
    v_date := coalesce(private.gap_read_date(t, private.community_today()), private.gap_read_date(raw, private.community_today()));
    if v_date is not null then
      update public.presence set ends_on = v_date where profile_id = g.profile_id and presence = 'on_site' and ends_on is null;
      if found then v_new := to_jsonb(v_date); end if;
    elsif (t || ' ' || raw) ~* '\m(no (end|leaving|fixed) date|ongoing|indefinite|indefinitely|stays for good|not leaving|lives here|vive aqu[ií]|sin fecha|indefinido)' then
      v_status := 'answered';
    end if;
  elsif g.kind in ('event_lead', 'project_lead', 'step_lead') then
    v_id := private.gap_read_person(t, p_by);
    if v_id is null then v_id := private.gap_read_person(raw, p_by); end if;
    if v_id is not null and g.kind = 'event_lead' then
      update public.year_items set lead_id = v_id where id = g.year_item_id;
      v_new := to_jsonb(v_id);
    elsif v_id is not null and g.kind = 'step_lead' then
      update public.brain_steps set lead_id = v_id where id = g.step_id;
      v_new := to_jsonb(v_id);
    elsif v_id is not null then
      update public.initiatives set lead_user_id = v_id where id = g.initiative_id;
      v_new := to_jsonb(v_id);
    end if;
  elsif g.kind = 'event_people' then
    select case when count(*) = 1 then min(m[1])::int end into v_n from regexp_matches(t, '\m([0-9]{1,3})\M', 'g') m;
    if v_n between 1 and 500 then
      update public.year_items set people = v_n where id = g.year_item_id;
      v_new := to_jsonb(v_n);
    end if;
  elsif g.kind = 'event_price' then
    if length(t) <= 120 and t ~* '([0-9]|\mfree\M|gratis|donation|donaci)' then
      update public.year_items set price = t where id = g.year_item_id;
      v_new := to_jsonb(t);
    end if;
  else
    v_status := 'answered';
    -- The brain keeps it as a fact
    if to_regclass('public.brain_notes') is not null then
      insert into public.brain_notes (body, kind, source, sorted_at, created_by) values (left(g.question || ' ' || t, 12000), 'fact', 'person', now(), p_by) returning id into v_id;
      v_new := to_jsonb(v_id);
    end if;
  end if;

  if v_new is not null then v_status := 'answered'; end if;
  update public.data_gaps set status = v_status, answer = t, answered_by = p_by, answered_at = now(), via = p_via,
         saved = case when v_new is not null then jsonb_build_object('old', v_old, 'new', v_new) end
   where id = g.id;
  -- Answered in the portal while the question was out on WhatsApp
  if g.ask_id is not null and p_via = 'portal' then
    update public.whatsapp_team_asks set status = 'closed' where id = g.ask_id and status = 'sent';
  end if;
  return v_status;
end $$;
revoke all on function private.data_gap_fill(uuid, text, text, uuid, text) from public, anon, authenticated;

-- The answer to a WhatsApp question arrived (whatsapp_team_apply). Never stops the reply
create or replace function private.data_gap_ask_answered()
 returns trigger language plpgsql security definer set search_path to ''
as $$
declare v_gap uuid;
begin
  select id into v_gap from public.data_gaps where ask_id = new.id and status = 'asked';
  if v_gap is not null then
    begin
      perform private.data_gap_fill(v_gap, coalesce(nullif(btrim(new.answer_summary), ''), new.answer), new.answer, new.user_id, 'whatsapp');
    exception when others then
      raise warning 'data gap %: %', v_gap, sqlerrm;
      update public.data_gaps set status = 'check', answer = left(coalesce(new.answer_summary, new.answer), 1000), answered_by = new.user_id, answered_at = now(), via = 'whatsapp' where id = v_gap;
    end;
  end if;
  return null;
end $$;
revoke all on function private.data_gap_ask_answered() from public, anon, authenticated;
drop trigger if exists data_gap_ask_answered on public.whatsapp_team_asks;
create trigger data_gap_ask_answered after update of status on public.whatsapp_team_asks
  for each row when (new.topic = 'data_gap' and new.status = 'answered' and old.status = 'sent') execute function private.data_gap_ask_answered();

-- ── Asking ───────────────────────────────────────────────────────────────────
-- Null when this person can be asked now, else why not, in words
create or replace function private.data_gap_cannot_ask(p_user uuid)
 returns text language plpgsql stable security definer set search_path to ''
as $$
declare p public.whatsapp_team_people; n text;
begin
  n := coalesce((select nullif(btrim(first_name), '') from public.user_profiles where id = p_user), 'This person');
  select * into p from public.whatsapp_team_people where user_id = p_user;
  if p.user_id is null then return n || ' isn''t on the team''s WhatsApp list yet.'; end if;
  if not private.whatsapp_team_may_send(p.phone) then return 'WhatsApp is in test mode, and ' || n || ' isn''t on the test list.'; end if;
  if exists (select 1 from public.data_gaps g where g.asked_to = p_user and g.status = 'asked') then return n || ' already has a question to answer.'; end if;
  if p.only_gaps then
    -- The template reaches them any time. Two that didn't arrive: stop for a day rather than try every gap
    if (select count(*) from public.whatsapp_team_asks q join public.whatsapp_messages m on m.id = q.message_id
         where q.user_id = p_user and q.topic = 'data_gap' and m.status = 'failed' and q.created_at > now() - interval '1 day') >= 2 then
      return 'WhatsApp couldn''t deliver the last questions to ' || n || '. We''ll try again tomorrow.'; end if;
    return null;
  end if;
  if not private.whatsapp_team_window_open(p.phone) then return n || ' hasn''t written to our WhatsApp number in the last day, so WhatsApp won''t deliver a question yet.'; end if;
  return null;
end $$;
revoke all on function private.data_gap_cannot_ask(uuid) from public, anon, authenticated;

create or replace function private.data_gap_send(p_id uuid, p_user uuid, p_by uuid)
 returns void language plpgsql security definer set search_path to ''
as $$
declare g public.data_gaps; p public.whatsapp_team_people; v_text text; v_ask uuid;
begin
  select * into g from public.data_gaps where id = p_id and status in ('open', 'check') for update;
  if g.id is null then raise exception 'This one isn''t open any more.' using errcode = 'P0001'; end if;
  select * into p from public.whatsapp_team_people where user_id = p_user;
  v_text := private.data_gap_text(g, p_user, p.language);
  insert into public.whatsapp_team_asks (kind, topic, user_id, phone, language, body, created_by)
  values ('question', 'data_gap', p.user_id, p.phone, p.language, v_text, p_by) returning id into v_ask;
  update public.whatsapp_team_asks set message_id = private.whatsapp_team_queue(v_ask, p.phone, v_text,
    case when p.only_gaps then 'protopia_team_alert' end, 'en', array[regexp_replace(v_text, '\s+', ' ', 'g')]) where id = v_ask;
  update public.data_gaps set status = 'asked', ask_id = v_ask, asked_to = p.user_id, asked_at = now(), tries = tries + 1, answer = null, answered_by = null, answered_at = null, via = null where id = g.id;
end $$;
revoke all on function private.data_gap_send(uuid, uuid, uuid) from public, anon, authenticated;

-- Who to ask, best first: whoever was chosen, the person themself, then the people in the settings
create or replace function private.data_gap_askers(g public.data_gaps)
 returns table (user_id uuid, n bigint) language sql stable security definer set search_path to ''
as $$
  select x.id, min(x.n) from (
    select g.ask_user as id, 0::bigint as n
    union all select g.profile_id, 1 from public.data_gap_settings s where s.ask_self
    union all select a.id, 1 + a.ord from public.data_gap_settings s, unnest(case when g.kind in ('event_lead', 'event_people', 'event_price', 'project_lead', 'step_lead', 'other') then s.ask_plans else s.ask_people end) with ordinality a(id, ord)
  ) x join public.whatsapp_team_people t on t.user_id = x.id
   where not x.id = any (g.unknown_by) group by x.id
$$;
revoke all on function private.data_gap_askers(public.data_gaps) from public, anon, authenticated;

create or replace function private.data_gaps_sweep()
 returns integer language plpgsql security definer set search_path to ''
as $$
declare
  s public.data_gap_settings;
  g public.data_gaps;
  a record;
  v_local timestamp;
  v_hours int;
  v_in_hours boolean;
  v_sent int := 0;
begin
  if not pg_try_advisory_xact_lock(hashtext('protopia-data-gaps')) then return 0; end if;
  perform private.data_gaps_refresh();
  select * into s from public.data_gap_settings where id;
  v_local := now() at time zone coalesce((select timezone from public.whatsapp_team_settings where id), 'America/Costa_Rica');
  v_hours := coalesce((select open_hours from public.whatsapp_team_settings where id), 36);

  -- No answer in time, or it never arrived: back on the list
  with late as (
    update public.data_gaps d set status = 'open', ask_id = null
      from public.whatsapp_team_asks q
     where d.status = 'asked' and q.id = d.ask_id
       and (q.status = 'closed'
            -- Someone who is asked everything answers when they have time: the question waits
            or (q.created_at < now() - make_interval(hours => v_hours) and not exists (select 1 from public.whatsapp_team_people t where t.user_id = d.asked_to and t.only_gaps))
            or exists (select 1 from public.whatsapp_messages m where m.id = q.message_id and m.status = 'failed'))
    returning q.id)
  update public.whatsapp_team_asks set status = 'closed' where id in (select id from late) and status = 'sent';
  update public.data_gaps set status = 'open' where status = 'asked' and ask_id is null;

  if not s.whatsapp_on then return 0; end if;
  v_in_hours := v_local::time between s.ask_from and s.ask_until;
  for g in
    select * from public.data_gaps d
     where d.status = 'open' and d.tries < 3 and coalesce(d.ask_after, now()) <= now()
       -- Who leads a later step can wait until its turn
       and not (d.kind = 'step_lead' and d.priority > 1)
       and (d.asked_at is null or d.asked_at < now() - interval '2 days' or cardinality(d.unknown_by) > 0 or d.ask_after is not null)
     order by d.priority, case d.kind when 'step_lead' then 0 when 'other' then 1 when 'email' then 2 when 'leaving' then 3 when 'diet' then 4 else 5 end,
              (select b.sort from public.brain_steps b where b.id = d.step_id), d.about
  loop
    for a in select k.user_id from private.data_gap_askers(g) k join public.whatsapp_team_people t on t.user_id = k.user_id
              -- Someone who just answered gets the next one whatever the hour
              where (t.only_gaps and exists (select 1 from public.whatsapp_team_asks q where q.user_id = t.user_id and q.topic = 'data_gap' and q.status = 'answered' and q.answered_at > now() - interval '15 minutes'))
                 or (v_in_hours and (t.only_gaps or extract(dow from v_local)::smallint = any (t.days))) order by k.n loop
      if private.data_gap_cannot_ask(a.user_id) is null
         and (exists (select 1 from public.whatsapp_team_people t where t.user_id = a.user_id and t.only_gaps) or (select count(*) from public.whatsapp_team_asks q where q.user_id = a.user_id and q.topic = 'data_gap'
                and (q.created_at at time zone coalesce((select timezone from public.whatsapp_team_settings where id), 'America/Costa_Rica'))::date = v_local::date) < s.per_day) then
        begin
          perform private.data_gap_send(g.id, a.user_id, null);
          v_sent := v_sent + 1;
          exit;
        exception when others then raise warning 'data gap %: %', g.key, sqlerrm;
        end;
      end if;
    end loop;
  end loop;
  return v_sent;
end $$;
revoke all on function private.data_gaps_sweep() from public, anon, authenticated;

-- Every minute, and only when someone who is asked everything has just answered: their next question
create or replace function private.data_gaps_next()
 returns integer language sql security definer set search_path to ''
as $$
  select case when exists (
    select 1 from public.whatsapp_team_people t
     where t.only_gaps and not exists (select 1 from public.data_gaps g where g.asked_to = t.user_id and g.status = 'asked')
       and exists (select 1 from public.whatsapp_team_asks q where q.user_id = t.user_id and q.topic = 'data_gap' and q.status = 'answered' and q.answered_at > now() - interval '15 minutes'))
    then private.data_gaps_sweep() else 0 end
$$;
revoke all on function private.data_gaps_next() from public, anon, authenticated;

-- ── The website's question: is this a team number, and what is open? ─────────
-- As in 20270206900000, plus only_gaps: null unless a data gap question is open (the message then goes on to laundry and
-- the booking assistant, as for any guest), never a task list, and the question stays open until it's answered
create or replace function public.whatsapp_team_open_asks(p_phone text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_phone text := regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g');
  p public.whatsapp_team_people;
  v_hours int := coalesce((select open_hours from public.whatsapp_team_settings where id), 36);
  v_list public.whatsapp_team_asks;
begin
  select * into p from public.whatsapp_team_people where phone = v_phone;
  if not found then return null; end if;
  if p.only_gaps and not exists (select 1 from public.whatsapp_team_asks a where a.phone = v_phone and a.kind = 'question' and a.topic = 'data_gap' and a.status = 'sent') then return null; end if;
  if not p.only_gaps then
  select * into v_list from public.whatsapp_team_asks a
   where a.phone = v_phone and a.kind in ('daily_tasks', 'on_demand') and a.status <> 'closed' and a.created_at > now() - make_interval(hours => v_hours)
   order by a.created_at desc limit 1;
  -- No list open: they wrote on their own. Note their current open tasks as an on-demand list, so a reply like
  -- "4 is done, and we need to buy nails" can update or add tasks any time (Roux, 15 Dec)
  if v_list.id is null then
    insert into public.whatsapp_team_asks (kind, user_id, phone, language, body, task_ids)
    values ('on_demand', p.user_id, v_phone, p.language, '(They wrote first: no list was sent)',
            array(select t.id from private.whatsapp_team_top_tasks(p.user_id, 10) t))
    returning * into v_list;
  end if;
  end if;
  return jsonb_build_object(
    'person', coalesce((select nullif(trim(first_name), '') from public.user_profiles where id = p.user_id), ''),
    'language', p.language,
    'tasks_ask_id', v_list.id,
    'tasks', coalesce((
      select jsonb_agg(jsonb_build_object('id', d.id, 'title', d.title, 'status', d.status, 'due_date', d.due_date, 'priority', d.priority) order by t.n)
      from unnest(v_list.task_ids) with ordinality t(id, n)
      join public.deliverables d on d.id = t.id), '[]'::jsonb),
    'questions', coalesce((
      select jsonb_agg(jsonb_build_object('ask_id', q.id, 'text', q.body) order by q.created_at)
      from (select * from public.whatsapp_team_asks a
             where a.phone = v_phone and a.kind = 'question' and a.status = 'sent'
               and (a.created_at > now() - make_interval(hours => v_hours) or (p.only_gaps and a.topic = 'data_gap'))
             order by a.created_at desc limit 5) q), '[]'::jsonb),
    -- The recent conversation (Roux, 15 Dec: replies must read the chat, including our own messages), oldest first
    'history', coalesce((
      select jsonb_agg(jsonb_build_object('at', h.created_at, 'from', case when h.direction = 'inbound' then 'them' else 'us' end,
                                          'text', left(h.text, 600)) order by h.created_at)
      from (select m.created_at, m.direction, coalesce(nullif(trim(m.body), ''), '[' || coalesce(m.message_type, 'message') || ']') as text
              from public.whatsapp_messages m
             where regexp_replace(coalesce(m.contact_phone, ''), '[^0-9]', '', 'g') = v_phone
               and m.created_at > now() - interval '24 hours'
               and coalesce(m.message_type, 'text') <> 'reaction'
               and coalesce(m.status, '') <> 'failed'
             order by m.created_at desc limit 12) h), '[]'::jsonb),
    'team_number', true);
end;
$$;

revoke all on function public.whatsapp_team_open_asks(text) from public, anon, authenticated;
grant execute on function public.whatsapp_team_open_asks(text) to service_role;

-- ── What the portal calls ────────────────────────────────────────────────────
create or replace function public.data_gap_answer(p_id uuid, p_text text)
 returns text language plpgsql security definer set search_path to ''
as $$
declare me uuid := (select auth.uid());
begin
  if me is null or not ((select private.stays_host()) or exists (select 1 from public.data_gaps where id = p_id and profile_id = me)) then
    raise exception 'Only the team can fill this in.' using errcode = '42501'; end if;
  return private.data_gap_fill(p_id, p_text, null, me, 'portal');
end $$;

-- action: 'skip' (we don't need it), 'reopen', 'undo' (put back what was there before the answer), 'ask' (on WhatsApp now)
create or replace function public.data_gap_act(p_id uuid, p_action text, p_user uuid default null)
 returns void language plpgsql security definer set search_path to ''
as $$
declare
  me uuid := (select auth.uid());
  g public.data_gaps;
  v_old jsonb; v_to uuid; v_why text;
begin
  if not coalesce((select private.stays_host()), false) then raise exception 'Only the team can do this.' using errcode = '42501'; end if;
  select * into g from public.data_gaps where id = p_id for update;
  if g.id is null then raise exception 'That gap is gone.' using errcode = 'P0002'; end if;
  if p_action = 'skip' and g.status in ('open', 'asked', 'check') then
    update public.data_gaps set status = 'skipped', answered_by = me, answered_at = now() where id = g.id;
    update public.whatsapp_team_asks set status = 'closed' where id = g.ask_id and status = 'sent';
  elsif p_action = 'reopen' and g.status = 'skipped' then
    update public.data_gaps set status = 'open', ask_id = null, asked_to = null, tries = 0, answered_by = null, answered_at = null where id = g.id;
  elsif p_action = 'undo' and g.status = 'answered' then
    v_old := nullif(g.saved->'old', 'null'::jsonb);
    if g.saved is not null then
      -- Only if it is still what the answer wrote: a later change stays
      if g.kind = 'email' and g.profile_id is not null then update public.profile_contacts set email = v_old #>> '{}', updated_at = now(), updated_by = me where profile_id = g.profile_id and email = g.saved->>'new';
      elsif g.kind = 'email' then update public.stay_people set email = v_old #>> '{}' where id = g.person_id and email = g.saved->>'new';
      elsif g.kind = 'phone' and g.profile_id is not null then update public.profile_contacts set phone = v_old #>> '{}', updated_at = now(), updated_by = me where profile_id = g.profile_id and phone = g.saved->>'new';
      elsif g.kind = 'phone' then update public.stay_contacts set phone = v_old #>> '{}' where person_id = g.person_id and phone = g.saved->>'new';
      elsif g.kind = 'diet' then update public.user_food set diet = coalesce(array(select jsonb_array_elements_text(v_old)), '{}'), updated_at = now() where user_id = g.profile_id and to_jsonb(diet) = g.saved->'new';
      elsif g.kind = 'leaving' then update public.presence set ends_on = null where profile_id = g.profile_id and ends_on = (g.saved->>'new')::date;
      elsif g.kind = 'event_lead' then update public.year_items set lead_id = null where id = g.year_item_id and lead_id = (g.saved->>'new')::uuid;
      elsif g.kind = 'event_people' then update public.year_items set people = null where id = g.year_item_id and people = (g.saved->>'new')::int;
      elsif g.kind = 'event_price' then update public.year_items set price = null where id = g.year_item_id and price = g.saved->>'new';
      elsif g.kind = 'project_lead' then update public.initiatives set lead_user_id = null where id = g.initiative_id and lead_user_id = (g.saved->>'new')::uuid;
      elsif g.kind = 'step_lead' then update public.brain_steps set lead_id = null where id = g.step_id and lead_id = (g.saved->>'new')::uuid;
      elsif g.kind = 'other' then delete from public.brain_notes where id = (g.saved->>'new')::uuid;
      end if;
    end if;
    update public.data_gaps set status = 'open', ask_id = null, asked_to = null, tries = 0, ask_after = null, answer = null, answered_by = null, answered_at = null, via = null, saved = null where id = g.id;
  elsif p_action = 'ask' then
    if g.status not in ('open', 'check') then raise exception 'This one isn''t open.' using errcode = 'P0001'; end if;
    -- The one chosen, or the first who can be asked now
    if p_user is not null then v_to := p_user;
    else
      select k.user_id into v_to from private.data_gap_askers(g) k where private.data_gap_cannot_ask(k.user_id) is null order by k.n limit 1;
      if v_to is null then select k.user_id into v_to from private.data_gap_askers(g) k order by k.n limit 1; end if;
    end if;
    if v_to is null then raise exception 'Nobody left to ask. Fill it in here, or add someone in the settings.' using errcode = 'P0001'; end if;
    v_why := private.data_gap_cannot_ask(v_to);
    if v_why is not null then raise exception '%', v_why using errcode = 'P0001'; end if;
    perform private.data_gap_send(g.id, v_to, me);
  else raise exception 'Nothing to do.' using errcode = 'P0001';
  end if;
end $$;
revoke all on function public.data_gap_answer(uuid, text), public.data_gap_act(uuid, text, uuid) from public, anon;
grant execute on function public.data_gap_answer(uuid, text), public.data_gap_act(uuid, text, uuid) to authenticated;

-- The team's WhatsApp list with who can be asked now, for the page
create or replace function public.data_gap_people()
 returns table (user_id uuid, name text, cannot text) language sql stable security definer set search_path to ''
as $$
  select t.user_id, coalesce(nullif(btrim(u.first_name), ''), u.username), private.data_gap_cannot_ask(t.user_id)
    from public.whatsapp_team_people t join public.user_profiles u on u.id = t.user_id
   where (select private.stays_host()) order by 2
$$;
revoke all on function public.data_gap_people() from public, anon;
grant execute on function public.data_gap_people() to authenticated;

-- ── The living brain ─────────────────────────────────────────────────────────
-- Something the brain (or a job) doesn't know: p_key once per question, e.g. 'brain:rain-campsite'. Returns the gap
create or replace function private.data_gap_add(p_key text, p_about text, p_question text, p_question_es text default null, p_ask uuid default null, p_priority int default 5)
 returns uuid language sql security definer set search_path to ''
as $$
  insert into public.data_gaps as g (key, kind, about, question, question_es, ask_user, priority, source)
  values (p_key, 'other', left(p_about, 160), left(p_question, 500), left(p_question_es, 500), p_ask, p_priority, 'brain')
  on conflict (key) do update set about = excluded.about, question = excluded.question, question_es = excluded.question_es, ask_user = excluded.ask_user, priority = excluded.priority
  returning g.id
$$;
revoke all on function private.data_gap_add(text, text, text, text, uuid, int) from public, anon, authenticated;

create or replace function private.brain_measure_data_gaps()
 returns numeric language sql stable security definer set search_path to ''
as $$ select count(*)::numeric from public.data_gaps where status in ('open', 'asked', 'check') $$;
revoke all on function private.brain_measure_data_gaps() from public, anon, authenticated;

do $$ begin
  if to_regclass('public.brain_measures') is not null then
    insert into public.brain_measures (key, label, unit, better, admin_only, link, sort, hint)
    values ('data_gaps', 'Data gaps', '', 'down', false, '/data-gaps', 200, 'Things the portal doesn''t know yet, such as an email address or a leaving date.')
    on conflict (key) do update set label = excluded.label, better = excluded.better, link = excluded.link, sort = excluded.sort, hint = excluded.hint;
    insert into public.brain_rules (key, measure, op, threshold, title, why, action)
    values ('data_gaps', 'data_gaps', '>=', 1, '{value} things are missing from the portal',
            'Everything else, from meals to calendar invites, works from these answers.', '{"kind":"link","href":"/data-gaps","label":"Fill them in"}')
    on conflict (key) do nothing;
  end if;
  if to_regprocedure('private.watch_for_portal(text)') is not null then
    perform private.watch_for_portal('data_gaps');
    perform private.watch_for_portal('data_gap_settings');
    perform private.watch_for_portal('profile_contacts');
  end if;
end $$;

select private.data_gaps_refresh();

select cron.unschedule('protopia-data-gaps') where exists (select 1 from cron.job where jobname = 'protopia-data-gaps');
select cron.schedule('protopia-data-gaps', '*/5 * * * *', 'select private.data_gaps_sweep()');

select cron.unschedule('protopia-data-gaps-next') where exists (select 1 from cron.job where jobname = 'protopia-data-gaps-next');
select cron.schedule('protopia-data-gaps-next', '* * * * *', 'select private.data_gaps_next()');

commit;
