-- Protopia: add a person from WhatsApp, and allergies
--
-- People on the say-anything list can add someone who is here, has dates, or comes for an event in the 2027 calendar.
-- A new person becomes a stay with their name on it (no sign-in account, no message to them, no role). Someone who is
-- already in the portal is found by name first; when it could be two people, nothing is saved and we ask which one.
-- Saying it again with other dates changes the dates. "Undo" takes all of it back.
-- Allergies and foods someone doesn't eat go to their food needs, which the kitchen reads.
-- The functions are edited in place, because the live ones are stored in another layout. Needs 20270317900000. Safe to run again.
begin;

-- Someone answered it another way: the question is dealt with and the next one may follow
create or replace function private.data_gap_known(p_ids uuid[])
 returns void language plpgsql security definer set search_path to ''
as $$
declare v_asks uuid[];
begin
  select array_agg(distinct ask_id) into v_asks from public.data_gaps where id = any (p_ids) and status = 'asked' and ask_id is not null;
  update public.data_gaps set status = 'gone', ask_id = null, asked_to = null where id = any (p_ids) and status in ('open', 'asked', 'check');
  update public.whatsapp_team_asks a set status = 'answered', answered_at = now()
   where a.id = any (v_asks) and a.status = 'sent' and not exists (select 1 from public.data_gaps g where g.ask_id = a.id and g.status = 'asked');
end $$;
revoke all on function private.data_gap_known(uuid[]) from public, anon, authenticated;

-- Everyone we know by name: profiles, and people on a stay who have none
create or replace function private.people_known()
 returns table(profile_id uuid, person_id uuid, first_name text, last_name text, name text) language sql stable security definer set search_path to ''
as $$
  select u.id, null::uuid, lower(btrim(u.first_name)), lower(btrim(coalesce(u.last_name, ''))), btrim(concat_ws(' ', btrim(u.first_name), nullif(btrim(u.last_name), '')))
    from public.user_profiles u
   where coalesce(btrim(u.first_name), '') <> '' and not exists (select 1 from public.presence t where t.profile_id = u.id and t.presence = 'test')
     and (u.approved or exists (select 1 from public.presence t where t.profile_id = u.id and t.presence = 'on_site'))
  union all
  select null, p.id, lower(btrim(p.first_name)), lower(btrim(coalesce(p.last_name, ''))), btrim(concat_ws(' ', btrim(p.first_name), nullif(btrim(p.last_name), '')))
    from public.stay_people p join public.stays s on s.id = p.stay_id
   where p.profile_id is null and s.stage not in ('left', 'not_coming') and coalesce(s.check_out, private.community_today()) >= private.community_today()
$$;
revoke all on function private.people_known() from public, anon, authenticated;

-- What was done, as {label, id, new} for the capture. new.ask: said to them when something was not done
create or replace function private.whatsapp_add_person(p_user uuid, i jsonb)
 returns jsonb language plpgsql security definer set search_path to ''
as $$
declare
  v_name text := left(regexp_replace(btrim(coalesce(i->>'name', '')), '\s+', ' ', 'g'), 120);
  v_first text := left(split_part(v_name, ' ', 1), 80); v_last text := nullif(left(btrim(substr(v_name, length(split_part(v_name, ' ', 1)) + 1)), 80), '');
  v_today date := private.community_today();
  v_in date := nullif(i->>'arriving', '')::date; v_out date := nullif(i->>'leaving', '')::date;
  v_here boolean := coalesce((i->>'here')::boolean, false); v_for boolean := coalesce((i->>'for_event')::boolean, false); v_leads boolean := coalesce((i->>'leads')::boolean, false);
  v_type text := case when i->>'stay_type' in ('guest', 'digital_nomad', 'volunteer', 'event', 'team', 'staff') then i->>'stay_type' end;
  v_email text := private.gap_read_email(i->>'email'); v_phone text := private.gap_read_phone(i->>'phone');
  y public.year_items; s public.stays;
  n int; v_profile uuid; v_person uuid; v_stay uuid; v_who text; v_near text; v_until date; v_open boolean := false; v_known boolean;
  v_did text[] := '{}'; v_ask text; v_new jsonb := '{}';
begin
  if length(v_first) < 2 then raise exception 'no name'; end if;
  if nullif(i->>'event_id', '') is not null then select * into y from public.year_items where id = (i->>'event_id')::uuid; end if;

  -- Who: the same full name is the same person; anything close is asked
  select count(*), (array_agg(k.profile_id))[1], (array_agg(k.person_id))[1], max(k.name) into n, v_profile, v_person, v_who
    from private.people_known() k where lower(k.name) = lower(v_name);
  if n > 1 then return jsonb_build_object('label', v_name, 'new', jsonb_build_object('name', v_name, 'ask', 'There are ' || n || ' people called ' || v_name || ' in the portal, so I didn''t change anything. Please do this one in People.')); end if;
  v_known := n = 1;
  if not v_known and not coalesce((i->>'is_new')::boolean, false) then
    select string_agg(k.name, ' or ' order by k.name) into v_near from private.people_known() k
     where k.first_name = lower(v_first) and (k.last_name = '' or v_last is null or left(k.last_name, 4) = lower(left(v_last, 4)));
    if v_near is not null then
      return jsonb_build_object('label', 'add ' || v_name, 'new', jsonb_build_object('name', v_name, 'ask', 'Is ' || v_name || ' the same person as ' || v_near || ', who is already in the portal, or someone new?'));
    end if;
  end if;
  v_who := coalesce(v_who, v_name);

  -- Who leads the event
  if v_leads and y.id is not null then
    if y.lead_id is null and coalesce(btrim(y.lead_name), '') = '' then
      update public.year_items set lead_id = v_profile, lead_name = case when v_profile is null then left(v_who, 80) end where id = y.id;
      v_new := v_new || jsonb_build_object('lead_of', y.id, 'lead_id', v_profile, 'lead_name', case when v_profile is null then left(v_who, 80) end);
      perform private.data_gap_known(array(select g.id from public.data_gaps g where g.kind = 'event_lead' and g.year_item_id = y.id));
      v_did := v_did || ('leads "' || y.title || '"');
    elsif y.lead_id is distinct from v_profile or (v_profile is null and lower(btrim(y.lead_name)) <> lower(v_who)) then
      v_ask := '"' || y.title || '" already has ' || coalesce((select btrim(first_name) from public.user_profiles where id = y.lead_id), y.lead_name) || ' as its lead, so I left that.';
    end if;
  end if;

  -- When they are here: only what was said, or the days of the event they come for
  if v_for and y.id is not null and y.ends_on >= v_today then
    v_in := coalesce(v_in, y.starts_on); v_out := coalesce(v_out, y.ends_on); v_type := coalesce(v_type, 'event');
  end if;
  if v_known then
    select st.* into s from public.stays st join public.stay_people p on p.stay_id = st.id
     where (p.id = v_person or p.profile_id = v_profile) and st.stage not in ('left', 'not_coming') and st.check_out >= v_today
       and (v_in is null or st.check_in < coalesce(v_out, v_in + 1)) and (v_out is null or v_in is null or st.check_out > v_in)
     order by st.check_in limit 1;
  end if;
  if v_here and v_in is null and s.id is null then v_in := v_today; end if;
  if v_in is not null and v_out is null and s.id is null then v_out := greatest(v_in, v_today) + 30; v_open := true; end if;
  if v_out is not null and v_out <= coalesce(v_in, s.check_in, v_today - 1) then v_out := coalesce(v_in, s.check_in, v_today) + 1; end if;

  if s.id is not null and (v_in is not null or v_out is not null) then
    if s.source_channel = 'whatsapp' and s.source_note = 'Added on WhatsApp' and s.booking_id is null then
      v_stay := s.id; v_in := coalesce(v_in, s.check_in); v_out := coalesce(v_out, s.check_out); v_open := s.ongoing and nullif(i->>'leaving', '') is null;
      if (v_in, v_out) is distinct from (s.check_in, s.check_out) then
        update public.stays set check_in = v_in, check_out = v_out, ongoing = v_open where id = s.id;
        v_new := v_new || jsonb_build_object('stay_changed', s.id, 'was_in', s.check_in, 'was_out', s.check_out, 'was_ongoing', s.ongoing, 'in', v_in, 'out', v_out);
        v_did := v_did || ('here ' || to_char(v_in, 'FMDD Mon') || ' to ' || to_char(v_out, 'FMDD Mon'));
      end if;
    elsif (coalesce(v_in, s.check_in), coalesce(v_out, s.check_out)) is distinct from (s.check_in, s.check_out) then
      v_ask := concat_ws(' ', v_ask, v_who || ' already has a stay from ' || to_char(s.check_in, 'FMDD Mon') || ' to ' || to_char(s.check_out, 'FMDD Mon') || '. Its dates are part of the booking, so please change them in Stays.');
    end if;
  elsif v_in is not null and v_profile is not null and exists (select 1 from public.presence t where t.profile_id = v_profile and t.presence = 'on_site' and (t.ends_on is null or t.ends_on > v_in)) then
    v_ask := concat_ws(' ', v_ask, v_who || ' is already marked as here.');
  elsif v_in is not null then
    insert into public.stays (ref, booker_id, created_by, entered_via, check_in, check_out, ongoing, source_channel, source_by, source_note, stage, decided_by, decided_at, arrived_at, arrived_by)
    values ('', v_profile, p_user, 'hand', v_in, v_out, v_open, 'whatsapp', p_user, 'Added on WhatsApp', case when v_in <= v_today then 'on_site' else 'confirmed' end, p_user, now(),
            case when v_in <= v_today then now() end, case when v_in <= v_today then p_user end) returning id into v_stay;
    if v_person is null then
      insert into public.stay_people (stay_id, profile_id, is_booker, first_name, last_name, email) values (v_stay, v_profile, true, v_first, v_last, case when v_profile is null then v_email end) returning id into v_person;
    else
      insert into public.stay_people (stay_id, is_booker, first_name, last_name, email) select v_stay, true, p.first_name, p.last_name, coalesce(p.email, v_email) from public.stay_people p where p.id = v_person returning id into v_person;
    end if;
    if v_type is not null then insert into public.stay_staff (stay_id, guest_type, updated_by) values (v_stay, v_type, p_user); end if;
    insert into public.stay_events (stay_id, by, kind, body) values (v_stay, p_user, 'changed', 'Added on WhatsApp');
    v_new := v_new || jsonb_build_object('stay', v_stay);
    v_did := v_did || (case when v_in <= v_today then 'here now' else 'here ' || to_char(v_in, 'FMDD Mon') end || case when v_open then ', no leaving date yet' when v_in <= v_today then ' until ' || to_char(v_out, 'FMDD Mon') else ' to ' || to_char(v_out, 'FMDD Mon') end);
  end if;

  -- Contact details, where there are none yet
  if v_profile is not null and (v_email is not null or v_phone is not null) then
    if v_email is not null and private.contact_email(v_profile, null) is null then
      insert into public.profile_contacts as c (profile_id, email, updated_by) values (v_profile, v_email, p_user) on conflict (profile_id) do update set email = excluded.email, updated_at = now(), updated_by = excluded.updated_by;
      v_new := v_new || jsonb_build_object('email', v_email, 'profile', v_profile); v_did := v_did || 'email'::text; end if;
    if v_phone is not null and private.contact_phone(v_profile, null) is null then
      insert into public.profile_contacts as c (profile_id, phone, updated_by) values (v_profile, v_phone, p_user) on conflict (profile_id) do update set phone = excluded.phone, updated_at = now(), updated_by = excluded.updated_by;
      v_new := v_new || jsonb_build_object('phone', v_phone, 'profile', v_profile); v_did := v_did || 'WhatsApp number'::text; end if;
  elsif v_person is not null then
    if v_email is not null then
      update public.stay_people set email = v_email where id = v_person and (email is null or v_new ? 'stay');
      if found then v_did := v_did || 'email'::text; if not v_new ? 'stay' then v_new := v_new || jsonb_build_object('email', v_email, 'person', v_person); end if; end if; end if;
    if v_phone is not null and private.contact_phone(null, v_person) is null then
      insert into public.stay_contacts as c (person_id, phone) values (v_person, v_phone) on conflict (person_id) do update set phone = excluded.phone;
      v_did := v_did || 'WhatsApp number'::text; if not v_new ? 'stay' then v_new := v_new || jsonb_build_object('phone', v_phone, 'person', v_person); end if; end if;
  end if;

  if cardinality(v_did) = 0 and v_ask is null then
    v_ask := case when v_known then v_who || ' is already in the portal, and nothing was new.'
                  else 'When does ' || v_who || ' arrive and leave? Or say "here now". Then I''ll add them.' end;
  end if;
  return jsonb_build_object('label', case when cardinality(v_did) = 0 then 'add ' || v_who else left(case when v_known then '' else 'added ' end || v_who || ' (' || array_to_string(v_did, ', ') || ')', 300) end,
    'id', coalesce(v_stay, y.id), 'done', cardinality(v_did) > 0, 'open', cardinality(v_did) = 0 and not v_known,
    'new', v_new || jsonb_build_object('name', v_who) || jsonb_strip_nulls(jsonb_build_object('ask', v_ask)));
end $$;
revoke all on function private.whatsapp_add_person(uuid, jsonb) from public, anon, authenticated;

create or replace function private.whatsapp_add_person_undo(n jsonb, p_by uuid)
 returns void language plpgsql security definer set search_path to ''
as $$
begin
  if n ? 'stay' then
    if exists (select 1 from public.stays where id = (n->>'stay')::uuid and booking_id is not null) then raise exception 'They have a bed booked now, so the stay stays. Change it in Stays.' using errcode = 'P0001'; end if;
    delete from public.stays where id = (n->>'stay')::uuid and source_channel = 'whatsapp';
  end if;
  if n ? 'stay_changed' then
    update public.stays set check_in = (n->>'was_in')::date, check_out = (n->>'was_out')::date, ongoing = (n->>'was_ongoing')::boolean
     where id = (n->>'stay_changed')::uuid and check_in = (n->>'in')::date and check_out = (n->>'out')::date;
  end if;
  if n ? 'lead_of' then
    update public.year_items set lead_id = null, lead_name = null where id = (n->>'lead_of')::uuid and lead_id is not distinct from (n->>'lead_id')::uuid and lead_name is not distinct from (n->>'lead_name');
  end if;
  if n ? 'profile' then
    update public.profile_contacts set email = case when email = n->>'email' then null else email end, phone = case when phone = n->>'phone' then null else phone end, updated_at = now(), updated_by = p_by where profile_id = (n->>'profile')::uuid;
  end if;
  if n ? 'person' then
    update public.stay_people set email = null where id = (n->>'person')::uuid and email = n->>'email';
    update public.stay_contacts set phone = null where person_id = (n->>'person')::uuid and phone = n->>'phone';
  end if;
end $$;
revoke all on function private.whatsapp_add_person_undo(jsonb, uuid) from public, anon, authenticated;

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

select pg_temp.edit('private.whatsapp_capture_place(uuid,uuid,jsonb)', 'whatsapp_add_person',
  'elsif k = ''needs_ok'' then',
  'elsif k = ''person_add'' then
    v_new := private.whatsapp_add_person(p_user, i);
    v_label := v_new->>''label''; v_id := (v_new->>''id'')::uuid; v_link := ''/people''; v_table := ''stays''; v_place := ''People'';
    v_status := case when (v_new->>''done'')::boolean then ''saved'' when coalesce((v_new->>''open'')::boolean, true) then ''to_sort'' else ''sorted'' end;
    v_new := v_new->''new'';
    -- What we asked back about them is dealt with now
    if v_status <> ''to_sort'' then update public.whatsapp_captures set status = ''sorted'', decided_at = now() where user_id = p_user and kind = ''person_add'' and status = ''to_sort'' and lower(split_part(new->>''name'', '' '', 1)) = lower(split_part(v_new->>''name'', '' '', 1)); end if;

  elsif k = ''needs_ok'' then',
  'elsif i->>''field'' = ''diet'' then',
  'elsif i->>''field'' = ''allergies'' then
      v := case when v ~* ''^(none|no|nothing|ninguna?|sin alergias|no (known )?allerg\w*)\W*$'' then ''None'' else left(v, 400) end;
      select jsonb_build_object(''value'', f.allergies) into v_old from public.user_food f where f.user_id = pr.id;
      -- An allergy we knew is never lost to a new one
      if v <> ''None'' and coalesce(nullif(btrim(v_old->>''value''), ''''), ''None'') !~* ''^(none|no|n/a|-)$'' and position(lower(v) in lower(v_old->>''value'')) = 0 then v := left(btrim(v_old->>''value'') || '', '' || v, 500); end if;
      insert into public.user_food as f (user_id, allergies) values (pr.id, v) on conflict (user_id) do update set allergies = excluded.allergies, updated_at = now();
      if v <> ''None'' then perform private.data_gap_known(array(select q.id from public.data_gaps q where q.kind = ''diet'' and q.profile_id = pr.id)); end if;
      v_new := jsonb_build_object(''field'', ''allergies'', ''value'', v);
    elsif i->>''field'' = ''diet'' then');
select pg_temp.edit('private.whatsapp_capture_undo(uuid,uuid)', 'whatsapp_add_person_undo',
  'elsif c.kind = ''brain'' then', 'elsif c.kind = ''person_add'' then perform private.whatsapp_add_person_undo(n, p_by);
  elsif c.kind = ''brain'' then',
  'when ''leaving'' then update public.presence', 'when ''allergies'' then update public.user_food set allergies = o->>''value'', updated_at = now() where user_id = c.made_id and allergies = n->>''value'';
      when ''leaving'' then update public.presence');
select pg_temp.edit('public.whatsapp_anything_apply(text,uuid,text,jsonb)', '''ask''',
  'if c.status = ''saved'' then v_saved', 'if c.new ? ''ask'' then v_other := v_other || (c.new->>''ask''); end if;
      if c.status = ''to_sort'' and c.new ? ''ask'' then null;
      elsif c.status = ''saved'' then v_saved');
select pg_temp.edit('private.data_gaps_now()', 'f.allergies',
  'or coalesce(btrim(f.diet_other), '''') <> ''''', 'or coalesce(btrim(f.diet_other), '''') <> '''' or lower(coalesce(btrim(f.allergies), '''')) not in ('''', ''none'', ''no'', ''n/a'', ''-'')');
-- What a message can be about: also the events with their days, and people on a stay who have no profile
select pg_temp.edit('public.whatsapp_team_open_asks(text)', '''staying''',
  '''shopping'', private.supply_list(null),', '''shopping'', private.supply_list(null),
    ''events'', coalesce((select jsonb_agg(jsonb_build_object(''id'', y.id, ''text'', y.title || '': '' || y.starts_on || '' to '' || y.ends_on || coalesce('', led by '' || coalesce((select btrim(u.first_name) from public.user_profiles u where u.id = y.lead_id), y.lead_name), '', no lead yet'')) order by y.starts_on)
                          from (select * from public.year_items where status in (''idea'', ''held'', ''confirmed'') and starts_on is not null and ends_on >= private.community_today() order by starts_on limit 40) y), ''[]''::jsonb),
    ''staying'', coalesce((select jsonb_agg(jsonb_build_object(''id'', k.person_id, ''text'', k.name || '': '' || s.check_in || '' to '' || s.check_out) order by s.check_in)
                           from private.people_known() k join public.stay_people sp on sp.id = k.person_id join public.stays s on s.id = sp.stay_id where s.check_in is not null and s.check_out is not null), ''[]''::jsonb),');
commit;
