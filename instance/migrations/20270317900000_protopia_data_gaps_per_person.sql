-- Roux, 26 Dec 00:29 UTC: everything that's missing about one person in one message, and "what are my options?".
--   One message: the email, number, food and leaving date still missing about someone. One reply may hold all, some or none.
--   Some: the rest is named, and dropped until tomorrow after two minutes of silence.
--   Options (a control from the website): next, pause, one question at a time, together again, a person they choose.
-- Functions that others also change are edited where they stand (the live copies have no comments). Needs 20270314900000.
-- Safe to run again.
begin;
alter table public.whatsapp_team_people
  add column if not exists gaps_single boolean not null default false,
  add column if not exists gaps_paused_until timestamptz,
  -- user_profiles.id or stay_people.id: the person they want next
  add column if not exists gaps_person uuid;

-- The gap itself first, then what else is missing about the same person
create or replace function private.data_gap_group(g public.data_gaps, p_user uuid)
 returns uuid[] language sql stable security definer set search_path to ''
as $$
  select array[g.id] || coalesce(array_agg(d.id order by case d.kind when 'email' then 1 when 'phone' then 2 when 'leaving' then 3 else 4 end), '{}')
    from public.data_gaps d
   where d.id <> g.id and g.kind in ('email', 'phone', 'diet', 'leaving') and d.kind in ('email', 'phone', 'diet', 'leaving')
     and (d.profile_id = g.profile_id or d.person_id = g.person_id) and d.status = 'open' and d.tries < 3
     and coalesce(d.ask_after, now()) <= now() and not p_user = any (d.unknown_by)
     and exists (select 1 from public.whatsapp_team_people t where t.user_id = p_user and t.anything and not t.gaps_single)
$$;
revoke all on function private.data_gap_group(public.data_gaps, uuid) from public, anon, authenticated;

create or replace function private.data_gap_short(p_kind text, p_es boolean)
 returns text language sql immutable set search_path to ''
as $$
  select case p_kind when 'email' then case when p_es then 'correo electrónico' else 'email address' end
                     when 'phone' then case when p_es then 'número de WhatsApp' else 'WhatsApp number' end
                     when 'diet' then case when p_es then 'comida' else 'food' end
                     when 'leaving' then case when p_es then 'día de salida' else 'leaving date' end else p_kind end
$$;
revoke all on function private.data_gap_short(text, boolean) from public, anon, authenticated;

create or replace function private.data_gap_send(p_id uuid, p_user uuid, p_by uuid)
 returns void language plpgsql security definer set search_path to ''
as $$
declare g public.data_gaps; p public.whatsapp_team_people; v_text text; v_ask uuid; v_ids uuid[]; es boolean; me boolean;
begin
  select * into g from public.data_gaps where id = p_id and status in ('open', 'check') for update;
  if g.id is null then raise exception 'This one isn''t open any more.' using errcode = 'P0001'; end if;
  select * into p from public.whatsapp_team_people where user_id = p_user;
  es := p.language = 'es';
  v_ids := private.data_gap_group(g, p_user);
  if cardinality(v_ids) = 1 then
    v_text := private.data_gap_text(g, p_user, p.language);
  else
    me := g.profile_id is not distinct from p_user;
    select case when es then 'Dato pendiente: faltan ' || cardinality(v_ids) || ' cosas sobre ' || case when me then 'ti' else g.about end
                else 'Data gap: ' || cardinality(v_ids) || ' things are missing about ' || case when me then 'you' else g.about end end || ':' || chr(10)
           || string_agg(x.n || '. ' || upper(left(x.s, 1)) || substr(x.s, 2) || case x.kind
                when 'phone' then case when es then ', con el código del país' else ', with the country code' end
                when 'diet' then case when es then ': de todo, vegetariano, vegano o sin gluten' else ': everything, vegetarian, vegan or gluten free' end else '' end, chr(10) order by x.n)
           || chr(10) || case when es then 'Responde lo que sepas en un solo mensaje. Escribe "opciones" para ver otras formas de seguir.'
                              else 'Send what you know in one message. Say "options" for other ways to do this.' end
      into v_text
      from (select row_number() over (order by case d.kind when 'email' then 1 when 'phone' then 2 when 'leaving' then 3 else 4 end) as n, d.kind, private.data_gap_short(d.kind, es) as s
              from public.data_gaps d where d.id = any (v_ids)) x;
  end if;
  insert into public.whatsapp_team_asks (kind, topic, user_id, phone, language, body, created_by)
  values ('question', 'data_gap', p.user_id, p.phone, p.language, v_text, p_by) returning id into v_ask;
  update public.whatsapp_team_asks set message_id = private.whatsapp_team_queue(v_ask, p.phone, v_text,
    case when p.only_gaps then 'protopia_team_alert' end, 'en', array[regexp_replace(v_text, '\s+', ' ', 'g')]) where id = v_ask;
  update public.data_gaps set status = 'asked', ask_id = v_ask, asked_to = p.user_id, asked_at = now(), tries = tries + 1, answer = null, answered_by = null, answered_at = null, via = null where id = any (v_ids);
  -- The person they chose is done once nothing else about them is open
  update public.whatsapp_team_people t set gaps_person = null
   where t.user_id = p_user and t.gaps_person is not null
     and not exists (select 1 from public.data_gaps d where d.status = 'open' and t.gaps_person in (d.profile_id, d.person_id) and coalesce(d.ask_after, now()) <= now());
end $$;
revoke all on function private.data_gap_send(uuid, uuid, uuid) from public, anon, authenticated;

-- What they say about the questions themselves. Returns the line to say back
create or replace function private.data_gap_control(p_user uuid, p_do text, p_person uuid default null)
 returns text language plpgsql security definer set search_path to ''
as $$
declare
  p public.whatsapp_team_people; es boolean; v_until timestamptz; v_who text; v_open int; v_tz text; v_had boolean;
begin
  select * into p from public.whatsapp_team_people where user_id = p_user;
  if p.user_id is null or p_do not in ('next', 'pause', 'one_by_one', 'together', 'person') then raise exception 'Nothing to do.'; end if;
  es := p.language = 'es';
  v_tz := coalesce((select timezone from public.whatsapp_team_settings where id), 'America/Costa_Rica');
  if p_do = 'person' then
    v_who := coalesce((select btrim(first_name) from public.user_profiles where id = p_person), (select btrim(first_name) from public.stay_people where id = p_person));
    update public.data_gaps set ask_after = now(), tries = 0 where status = 'open' and p_person in (profile_id, person_id);
    select count(*) into v_open from public.data_gaps where status = 'open' and p_person in (profile_id, person_id);
    -- Already being asked, or nothing to ask: the question that is out stays
    if v_open = 0 then
      if exists (select 1 from public.data_gaps where status = 'asked' and asked_to = p_user and p_person in (profile_id, person_id)) then
        return case when es then 'Es justo lo que te acabo de preguntar.' else 'That''s who I just asked about.' end; end if;
      return case when es then 'No falta nada sobre ' else 'Nothing is missing about ' end || coalesce(v_who, '?') || '.';
    end if;
  end if;
  v_until := ((((now() at time zone v_tz)::date + 1) + coalesce((select ask_from from public.data_gap_settings where id), '09:30'::time)) at time zone v_tz);
  update public.whatsapp_team_people set gaps_paused_until = case when p_do = 'pause' then v_until end,
         gaps_single = case p_do when 'one_by_one' then true when 'together' then false else gaps_single end,
         gaps_person = case when p_do = 'person' then p_person when p_do = 'next' then null else gaps_person end where user_id = p_user;
  update public.data_gaps set status = 'open', ask_id = null, asked_to = null, tries = greatest(tries - 1, 0),
         ask_after = case p_do when 'next' then now() + interval '20 hours' when 'pause' then v_until else now() end where status = 'asked' and asked_to = p_user;
  v_had := found;
  if p_do = 'pause' then
    update public.whatsapp_team_asks set status = 'closed' where user_id = p_user and topic = 'data_gap' and status = 'sent';
    -- No next question from an answer just before
    update public.whatsapp_team_asks set answered_at = answered_at - interval '15 minutes' where user_id = p_user and topic = 'data_gap' and status = 'answered' and answered_at > now() - interval '15 minutes';
    return case when es then 'Listo, no más preguntas hasta mañana. Escribe "siguiente" si quieres una antes.' else 'OK, no more questions until tomorrow. Say "next" if you want one before that.' end;
  end if;
  -- The next question follows our reply, as after an answer
  update public.whatsapp_team_asks set status = 'answered', answer = coalesce(answer, p_do), answered_at = now()
   where id = (select id from public.whatsapp_team_asks where user_id = p_user and topic = 'data_gap' order by created_at desc limit 1);
  update public.whatsapp_team_asks set status = 'closed' where user_id = p_user and topic = 'data_gap' and status = 'sent';
  return case p_do
    when 'next' then case when es then 'Listo, la siguiente.' || case when v_had then ' Vuelvo a esto mañana.' else '' end else 'OK, next one.' || case when v_had then ' I''ll come back to this tomorrow.' else '' end end
    when 'one_by_one' then case when es then 'Listo, una pregunta a la vez.' else 'OK, one question at a time from now on.' end
    when 'together' then case when es then 'Listo, todo sobre una persona en un solo mensaje.' else 'OK, everything about one person in one message from now on.' end
    else case when es then 'Listo, sigue ' || coalesce(v_who, '?') || '.' else 'OK, ' || coalesce(v_who, '?') || ' next.' end end;
end $$;
revoke all on function private.data_gap_control(uuid, text, uuid) from public, anon, authenticated;

-- Every minute, and right after our reply. A reply that held only a part: after two minutes the rest waits until tomorrow
create or replace function private.data_gaps_next()
 returns integer language plpgsql security definer set search_path to ''
as $$
declare q record;
begin
  for q in select a.id from public.whatsapp_team_asks a where a.topic = 'data_gap' and a.status = 'sent' and a.answered_at < now() - interval '2 minutes' for update skip locked loop
    update public.data_gaps set status = 'open', ask_id = null, asked_to = null, tries = greatest(tries - 1, 0), ask_after = now() + interval '20 hours' where ask_id = q.id and status = 'asked';
    update public.whatsapp_team_asks set status = 'answered', answered_at = now() where id = q.id;
  end loop;
  if exists (
    select 1 from public.whatsapp_team_people t
     where t.only_gaps and coalesce(t.gaps_paused_until, now()) <= now()
       and not exists (select 1 from public.data_gaps g where g.asked_to = t.user_id and g.status = 'asked')
       and exists (select 1 from public.whatsapp_team_asks a where a.user_id = t.user_id and a.topic = 'data_gap' and a.status = 'answered' and a.answered_at > now() - interval '15 minutes'))
  then return private.data_gaps_sweep(); end if;
  return 0;
end $$;
revoke all on function private.data_gaps_next() from public, anon, authenticated;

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

-- Between people the subject changes too: after one person, something that isn't about a person. Whoever they chose goes first
select pg_temp.edit('private.data_gaps_sweep()', 'gaps_person',
  'order by coalesce(case when d.kind = ''other'' then split_part(d.key, '':'', 1) else d.kind end = v_last, false)',
  'order by exists (select 1 from public.whatsapp_team_people t where t.gaps_person in (d.profile_id, d.person_id)) desc, coalesce(case when d.kind = ''other'' then split_part(d.key, '':'', 1) when d.kind in (''email'', ''phone'', ''diet'', ''leaving'') then ''person'' else d.kind end = v_last, false)',
  'split_part(l.key, '':'', 1) else l.kind end into v_last',
  'split_part(l.key, '':'', 1) when l.kind in (''email'', ''phone'', ''diet'', ''leaving'') then ''person'' else l.kind end into v_last');
-- A break they asked for
select pg_temp.edit('private.data_gap_cannot_ask(uuid)', 'gaps_paused_until',
  'if exists (select 1 from public.data_gaps g where g.asked_to = p_user and g.status = ''asked'')',
  'if p.gaps_paused_until > now() then return n || '' asked for a break from the questions until tomorrow.''; end if;
  if exists (select 1 from public.data_gaps g where g.asked_to = p_user and g.status = ''asked'')');
-- A message about several things stays open until all of them are dealt with
select pg_temp.edit('private.data_gaps_refresh()', 'o.ask_id',
  'g.ask_id = a.id and a.status = ''sent'' and g.status in (''gone'', ''answered'', ''skipped'')',
  'g.ask_id = a.id and a.status = ''sent'' and g.status in (''gone'', ''answered'', ''skipped'') and not exists (select 1 from public.data_gaps o where o.ask_id = a.id and o.status = ''asked'')');
select pg_temp.edit('private.data_gap_fill(uuid,text,text,uuid,text)', 'o.ask_id',
  'set status = ''closed'' where id = g.ask_id and status = ''sent''',
  'set status = ''closed'' where id = g.ask_id and status = ''sent'' and not exists (select 1 from public.data_gaps o where o.ask_id = g.ask_id and o.status = ''asked'' and o.id <> g.id)');
select pg_temp.edit('public.data_gap_act(uuid,text,uuid)', 'o.ask_id',
  'set status = ''closed'' where id = g.ask_id and status = ''sent''',
  'set status = ''closed'' where id = g.ask_id and status = ''sent'' and not exists (select 1 from public.data_gaps o where o.ask_id = g.ask_id and o.status = ''asked'' and o.id <> g.id)');
select pg_temp.edit('private.whatsapp_capture_place(uuid,uuid,jsonb)', 'o.ask_id',
  'where id = g.ask_id and status = ''sent'')',
  'where id = g.ask_id and status = ''sent'') and not exists (select 1 from public.data_gaps o where o.ask_id = g.ask_id and o.status = ''asked'' and o.id <> g.id)',
  'elsif g.status = ''check'' then', 'elsif g.status = ''skipped'' then v_label := left(g.about || '' has no '' || private.data_gap_short(g.kind, false), 200); v_place := ''portal'';
    elsif g.status = ''check'' then');
select pg_temp.edit('public.whatsapp_anything_apply(text,uuid,text,jsonb)', 'data_gap_control',
  'v_can_undo boolean := false;', 'v_can_undo boolean := false; v_ask_id uuid; v_before int := 0; v_left text; v_after int;',
  'for i in select * from jsonb_array_elements(coalesce(p_items, ''[]'')) limit 20 loop',
  'select g.ask_id, count(*) into v_ask_id, v_before from public.data_gaps g join public.whatsapp_team_asks a on a.id = g.ask_id where g.asked_to = p.user_id and g.status = ''asked'' and a.status = ''sent'' group by g.ask_id order by max(g.asked_at) desc limit 1;
  for i in select * from jsonb_array_elements(coalesce(p_items, ''[]'')) limit 20 loop',
  'elsif i->>''kind'' = ''confirm'' then',
  'elsif i->>''kind'' = ''gaps'' then
      v_other := v_other || private.data_gap_control(p.user_id, i->>''do'', nullif(i->>''person_id'', '''')::uuid);
      insert into public.whatsapp_captures (message_id, user_id, kind, said, label, place, status) values (p_message, p.user_id, ''passed_on'', left(coalesce(nullif(btrim(p_text), ''''), ''(questions)''), 4000), left(''questions: '' || (i->>''do''), 300), ''the questions'', ''sorted'');
    elsif i->>''kind'' = ''confirm'' then',
  'end loop;', 'end loop;
  if v_before > 1 then
    select count(*), string_agg(private.data_gap_short(g.kind, p.language = ''es''), '', '' order by g.kind) || ''|'' || max(g.about) into v_after, v_left from public.data_gaps g where g.ask_id = v_ask_id and g.status = ''asked'';
    if v_after = 0 then
      update public.whatsapp_team_asks set status = ''answered'', answered_at = now() where id = v_ask_id and status = ''sent'';
    elsif v_after < v_before then
      update public.whatsapp_team_asks set answered_at = now() where id = v_ask_id and status = ''sent'';
      v_other := v_other || case when p.language = ''es'' then ''Aún falta sobre '' || split_part(v_left, ''|'', 2) || '': '' || split_part(v_left, ''|'', 1) || ''. Envíalo ahora o escribe "siguiente".''
        else ''Still missing about '' || split_part(v_left, ''|'', 2) || '': '' || split_part(v_left, ''|'', 1) || ''. Send it now, or say "next".'' end;
    end if;
  end if;');
commit;
