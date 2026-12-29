-- Protopia: what each role asks and changes on WhatsApp. Builds on 20270329900000_protopia_hub.sql; run it after
-- 20270416900000_protopia_chat_groups.sql.
--   1. The central tools learn what was added since: the regular week, guest checklists, accounts, the bulk list and stock
--      count, repeating tasks, treasure hunts, the chat and its groups, asking to join a circle, what the guest assistant knows.
--   2. Whoever lives or stays here can ask about life here and look after their own things: a short list of tables and
--      actions (leads a longer one), always with their own portal rights, found by the phone number on their profile or stay.
--      Off until whatsapp_team_settings.members_on. People ticked under "Ask and change anything" keep everything.
--   3. What is on in the next weeks, for the assistant that answers people who aren't here yet.
--   4. The surface 'try': a dry run for the portal's Try box. The database never changes anything for it.
-- Safe to run again.
begin;
set local lock_timeout = '4s';

-- who: member = everyone who lives or stays here, lead = circle and project leads too, empty = only people ticked for everything
alter table private.hub_tables add column if not exists who text check (who in ('member', 'lead')), add column if not exists member_ops text[] not null default '{}', add column if not exists lead_ops text[] not null default '{}';
alter table private.hub_actions add column if not exists who text check (who in ('member', 'lead'));
alter table public.whatsapp_team_settings add column if not exists members_on boolean not null default false;

-- ---------------------------------------------------------------- 1. what was added
insert into private.hub_tables (name, about, hide, ops, ask, cols, after) values
 ('regular_sessions', 'the regular week: what happens every week, such as movement, co-work, workshops, Town Hall. days 1 is Monday; every_weeks 2 is every second week; status suggested is only an idea. Single dates and exceptions are in events', '{calendar_names}', '{insert,update,delete}', '{delete}', '{name,about,kind,days,starts_at,ends_at,every_weeks,place,program,status,is_public,starts_on,ends_on}', null),
 ('trail_stops', 'the stops of a trail or treasure hunt, in order, each with its clue. The answers to riddles are only in the portal, so that nobody spoils a hunt', '{answer}', '{}', '{}', '{}', null),
 ('schedule_crew_weeks', 'how many people a crew gets in one week and for which project', '{}', '{}', '{}', '{}', null),
 ('schedule_type_rules', 'what each kind of guest does on the schedule: hours a week, how often', '{}', '{}', '{}', '{}', null),
 ('circle_join_requests', 'who asked to join a circle. Answer one with circle_join_answer', '{}', '{insert}', '{}', '{circle,note}', 'The circle''s leads see it in the portal.'),
 ('event_comments', 'what people wrote under an event', '{}', '{insert}', '{insert}', '{event_id,body}', null),
 ('project_updates', 'news people wrote on a project', '{}', '{}', '{}', '{}', null),
 ('meeting_action_links', 'which task came from which action item of a meeting', '{}', '{}', '{}', '{}', null),
 ('whatsapp_templates', 'WhatsApp templates and whether Meta approved them', '{components}', '{}', '{}', '{}', null),
 ('whatsapp_team_settings', 'what WhatsApp sends by itself: morning lists, bed messages, community invites, questions; on or off, and when', '{}', '{}', '{}', '{}', null)
on conflict (name) do update set about = excluded.about, hide = excluded.hide, ops = excluded.ops, ask = excluded.ask, cols = excluded.cols, after = excluded.after;
-- repeats: week, two_weeks or month
update private.hub_tables set about = 'tasks on the Operations board. status pending is an idea, backlog is to do. repeats makes the next one when it is done. A task belongs to a project by project_id or initiative_id', cols = array_append(array_remove(cols, 'repeats'), 'repeats') where name = 'deliverables';
update private.hub_tables set about = 'finds and art on the map: things people made, found or built, benches, geocaches. A new one needs a photo and a spot, so that is done on the map in the portal', cols = array_append(array_remove(cols, 'emoji'), 'emoji') where name = 'finds';
update private.hub_tables set about = 'trails on the map; treasure is yes for a treasure hunt. Its stops are in trail_stops', hide = '{walked,drawn}' where name = 'trails';
update private.hub_tables set ops = '{insert,update,delete}', ask = '{delete}', cols = '{name,section,times,note,days,per_day,active,hours,auto_fill,circle}', about = 'the duties and crews of the weekly schedule (kitchen, cleaning, filming, garden …) and how many people each needs. section meal, crew or role. auto_fill no: people are only put on it by name' where name = 'schedule_duties';

insert into private.hub_actions (name, fn, about, looks, ask, after) values
 ('guest_checklist', 'public.guest_checklist', 'what still has to happen for one stay, and who does it', true, false, null),
 ('guest_today', 'public.guest_today', 'what has to be done with guests today, tomorrow, or is late', true, false, null),
 ('guest_steps', 'public.guest_steps_list', 'the standard checklist for every guest', true, false, null),
 ('guest_step_mark', 'public.guest_step_mark', 'mark a step of a guest''s checklist: p_state done, skipped, or leave it out to take it back', false, false, null),
 ('guest_step_give', 'public.guest_step_give', 'give one guest''s step to someone (p_owner, a profile)', false, false, null),
 ('welcome_take', 'public.welcome_take', 'the person who writes welcomes this arrival (p_take false: not any more)', false, false, null),
 ('accounts', 'public.accounts_board', 'the accounts the community has elsewhere (websites, booking sites, social media): what for, whose, who holds the sign-in codes, what is missing. Never holds passwords', true, false, null),
 ('bulk_list', 'public.supply_bulk', 'dry goods we keep: the counts of the last months, what was bought since, what to buy', true, false, null),
 ('bulk_act', 'public.supply_bulk_act', 'the bulk list and stock count. b is {"action": …}: names (names [], store) for new dry goods, save (rows [{id, left, buy, unit, store}]) for what is left or to buy, rename (id, name), stop (id)', false, false, null),
 ('my_stay', 'private.hub_my_stay', 'the own stay of the person who writes: dates, room, price, deposit, what was paid, extra charges, what is still open', true, false, null),
 ('task_take', 'public.task_take', 'the person who writes takes a task nobody has (p_take false: gives it back)', false, false, null),
 ('report', 'private.hub_report', 'something is broken, missing or could be better at Protopia (a tap, a tool, an idea): puts it on the board for the team to look at. p_circle is the circle''s slug it belongs to, if clear', false, false, 'The team sees it on the Operations board.'),
 ('my_task', 'private.hub_my_task', 'the person who writes moves their own task: p_status backlog, in_progress, review or done; p_note is added under the notes', false, false, null),
 ('im_away', 'public.schedule_my_away', 'the person who writes is away on these days: no duties, no meals', false, false, null),
 ('im_not_away', 'public.schedule_my_away_cancel', 'take back days away (p_id from schedule_days_off)', false, false, null),
 ('im_coming', 'private.hub_rsvp', 'the person who writes comes to an event: p_answer going, maybe or no', false, false, null),
 ('my_food', 'private.hub_my_food', 'what the person who writes eats: p_diet a list of none (eats everything), vegetarian, vegan, gluten_free, other; p_allergies; what is left out stays', false, false, null),
 ('feedback', 'private.hub_feedback', 'feedback about the portal or this assistant, for the people who build it', false, false, null),
 ('circle_join_answer', 'public.decide_circle_join', 'answer someone who asked to join a circle', false, true, null),
 ('chat_topics', 'private.hub_chat_topics', 'the topics and groups of the portal chat this person is in', true, false, null),
 ('chat_read', 'private.hub_chat_read', 'what was written in a chat topic in the last days. Groups are private: those are only read in the portal', true, false, null),
 ('chat_say', 'private.hub_chat_say', 'write in a chat topic or group, as the person who writes', false, true, null),
 ('chat_group', 'private.hub_chat_group', 'start an own chat group with these people (profile ids)', false, true, null),
 ('chat_group_add', 'private.hub_chat_group_add', 'add people to a chat group; they see everything written before', false, true, null),
 ('gap_change', 'public.data_gap_change', 'another answer to a missing fact than the one saved', false, false, null),
 ('gap_act', 'public.data_gap_act', 'a missing fact: p_action skip, reopen, undo, or ask (asks p_user on WhatsApp)', false, true, null),
 ('brain_answer', 'public.brain_decide', 'yes or no to a suggestion of the brain (p_id from brain_signals)', false, true, null),
 ('guest_facts', 'private.hub_guest_facts', 'what the WhatsApp assistant for guests knows and tells them, by section', true, false, null),
 ('guest_facts_save', 'private.hub_guest_facts_save', 'change what the assistant tells guests: p_title a section (an existing one is replaced, so read guest_facts first and keep what still holds), p_text its whole text; empty removes it', false, true, null)
on conflict (name) do update set fn = excluded.fn, about = excluded.about, looks = excluded.looks, ask = excluded.ask, after = excluded.after;

-- Their own bookings. The money only for who booked, as in the portal
create or replace function private.hub_my_stay() returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('ref', s.ref, 'stage', s.stage, 'check_in', s.check_in, 'check_out', s.check_out, 'ongoing', s.ongoing, 'room', i.name, 'room_code', i.code,
      'with', (select string_agg(p.first_name, ', ' order by p.sort_order) from public.stay_people p where p.stay_id = s.id and p.profile_id is distinct from (select auth.uid()))))
    || case when private.my_booking(s.id) then jsonb_build_object('currency', s.currency, 'price', s.total_amount, 'deposit', s.deposit_amount,
      'paid', (select coalesce(sum(m.amount), 0) from public.stay_payments m where m.stay_id = s.id and m.checked_at is not null),
      'paid_not_checked_yet', (select coalesce(sum(m.amount), 0) from public.stay_payments m where m.stay_id = s.id and m.checked_at is null),
      'still_open', (select o.owed from private.stay_owed(s.id) o), 'extra_charges', (select coalesce(jsonb_agg(jsonb_build_object('for', c.kind, 'amount', c.amount, 'currency', c.currency, 'note', c.note)), '[]') from public.stay_charges c where c.stay_id = s.id)) else '{}' end order by s.check_in desc), '[]')
    from public.stays s left join public.booking_items i on i.id = s.item_id where private.my_stay(s.id) and s.closed_as is null and s.stage <> 'not_coming'
$$;
create or replace function private.hub_rsvp(p_event uuid, p_answer text) returns text language plpgsql set search_path = '' as $$
begin
  if p_answer = 'no' then delete from public.event_rsvps where event_id = p_event and user_id = (select auth.uid());
  elsif p_answer in ('going', 'maybe') then
    insert into public.event_rsvps (event_id, user_id, status) values (p_event, (select auth.uid()), p_answer) on conflict (event_id, user_id) do update set status = excluded.status;
  else raise exception 'going, maybe or no'; end if;
  return p_answer;
end $$;
create or replace function private.hub_my_task(p_task uuid, p_status text default null, p_note text default null) returns text language plpgsql set search_path = '' as $$
begin
  perform public.update_my_task(p_task, p_status, case when nullif(btrim(p_note), '') is not null then (select concat_ws(E'\n', nullif(d.notes, ''), btrim(p_note)) from public.deliverables d where d.id = p_task) end);
  return 'saved';
end $$;
-- Members don't put tasks on the board themselves: this waits there for the team, as an idea to review
create or replace function private.hub_report(p_what text, p_more text default null, p_circle text default null) returns text language plpgsql security definer set search_path = '' as $$
declare me uuid := (select auth.uid());
begin
  if not coalesce(private.accepted_person(me), false) then raise exception 'This is for people who live or stay here'; end if;
  if coalesce(btrim(p_what), '') = '' then raise exception 'What is it?'; end if;
  if (select count(*) from public.deliverables where created_by = me and needs_review and created_at > now() - interval '1 day') >= 10 then raise exception 'That is a lot for one day. Please tell the team in person'; end if;
  insert into public.deliverables (title, notes, circle, status, needs_review, source, created_by) values (left(btrim(p_what), 200), concat_ws(E'\n', nullif(left(btrim(p_more), 2000), ''), 'Told on WhatsApp by ' || (select btrim(concat_ws(' ', u.first_name, u.last_name)) from public.user_profiles u where u.id = me)),
    (select c.slug from public.circles c where c.slug = p_circle and c.archived_at is null), 'pending', true, 'person', me);
  return 'on the board';
end $$;
create or replace function private.hub_my_food(p_diet text[] default null, p_diet_other text default null, p_allergies text default null) returns text language plpgsql set search_path = '' as $$
begin
  if p_diet is null and p_diet_other is null and p_allergies is null then raise exception 'What do they eat?'; end if;
  insert into public.user_food as f (user_id, diet, diet_other, allergies) values ((select auth.uid()), coalesce(p_diet, '{}'), nullif(btrim(p_diet_other), ''), nullif(btrim(p_allergies), ''))
  on conflict (user_id) do update set diet = coalesce(p_diet, f.diet), diet_other = case when p_diet_other is null then f.diet_other else nullif(btrim(p_diet_other), '') end,
    allergies = case when p_allergies is null then f.allergies else nullif(btrim(p_allergies), '') end, updated_at = now();
  return 'saved';
end $$;
create or replace function private.hub_feedback(p_text text, p_broken boolean default false) returns text language plpgsql set search_path = '' as $$
begin
  if coalesce(btrim(p_text), '') = '' then raise exception 'What is the feedback?'; end if;
  insert into public.bug_reports (user_id, kind, message, page) values ((select auth.uid()), case when p_broken then 'bug' else 'feature' end, left(btrim(p_text), 4000), 'WhatsApp');
  return 'passed on';
end $$;

-- The chat keeps its own rules: private.chat_may() says who is in a topic. What is written in a group never leaves the chat,
-- because the WhatsApp inbox that would hold the answer is read by admins who may not be in that group
create or replace function private.hub_chat_topics() returns table(id uuid, name text, about text, own_group boolean, people bigint) language sql stable security definer set search_path = '' as $$
  select t.id, t.name, t.about, t.audience = 'group', case when t.audience = 'group' then (select count(*) from public.chat_members g where g.topic_id = t.id) end
    from public.chat_topics t where t.archived_at is null and private.chat_may(t.id) order by t.audience = 'group', t.sort, t.name
$$;
create or replace function private.hub_chat_read(p_topic uuid, p_days int default 3) returns table(at timestamptz, who text, body text) language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.chat_may(p_topic) then raise exception 'They aren''t in this topic'; end if;
  if exists (select 1 from public.chat_topics t where t.id = p_topic and t.audience = 'group') then raise exception 'What is written in a group is only read in the chat in the portal'; end if;
  return query select m.created_at, private.chat_name(m.author_id), left(m.body, 500) from public.chat_messages m
    where m.topic_id = p_topic and m.removed_at is null and m.body <> '' and m.created_at > now() - make_interval(days => least(greatest(p_days, 1), 30)) order by m.id desc limit 80;
end $$;
create or replace function private.hub_chat_name(p_topic uuid) returns text language sql stable security definer set search_path = '' as $$
  select t.name from public.chat_topics t where t.id = p_topic and private.chat_may(p_topic)
$$;
create or replace function private.hub_chat_say(p_topic uuid, p_text text) returns text language plpgsql set search_path = '' as $$
begin perform public.chat_post(p_topic, p_text, gen_random_uuid()); return 'written'; end $$;
create or replace function private.hub_chat_group(p_name text, p_people uuid[], p_about text default '') returns text language plpgsql set search_path = '' as $$
begin perform public.chat_group_save(null, p_name, p_about, p_people); return 'started'; end $$;
create or replace function private.hub_chat_group_add(p_topic uuid, p_people uuid[]) returns text language plpgsql set search_path = '' as $$
begin return public.chat_group_add(p_topic, p_people) || ' added'; end $$;

create or replace function private.hub_guest_facts() returns table(title text, body text) language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce((select public.is_admin()), false) then raise exception 'Only admins'; end if;
  return query select f->>'title', f->>'text' from public.whatsapp_ai_settings s, jsonb_array_elements(s.facts) f where s.id;
end $$;
create or replace function private.hub_guest_facts_save(p_title text, p_text text) returns text language plpgsql security definer set search_path = '' as $$
declare v jsonb; v_t text := left(btrim(coalesce(p_title, '')), 80); v_b text := left(btrim(translate(coalesce(p_text, ''), '<>', '')), 4000); n int;
begin
  if not coalesce((select public.is_admin()), false) then raise exception 'Only admins'; end if;
  if v_t = '' then raise exception 'Which section?'; end if;
  select facts into v from public.whatsapp_ai_settings where id for update;
  if v is null then raise exception 'The assistant isn''t set up'; end if;
  insert into public.whatsapp_ai_settings_history (settings, note, changed_by) select to_jsonb(s), 'Before a change on WhatsApp: ' || v_t, (select auth.uid()) from public.whatsapp_ai_settings s where s.id;
  select count(*) into n from jsonb_array_elements(v) f where lower(f->>'title') = lower(v_t);
  if n = 0 and v_b = '' then raise exception 'There is no section %', v_t; end if;
  v := case when n = 0 then v || jsonb_build_object('title', v_t, 'text', v_b)
    else (select coalesce(jsonb_agg(case when lower(f.x->>'title') = lower(v_t) then f.x || jsonb_build_object('text', v_b) else f.x end order by f.n), '[]')
            from jsonb_array_elements(v) with ordinality f(x, n) where v_b <> '' or lower(f.x->>'title') <> lower(v_t)) end;
  update public.whatsapp_ai_settings set facts = v, updated_at = now(), updated_by = (select auth.uid()) where id;
  return case when v_b = '' then 'removed' else 'saved' end;
end $$;

-- ---------------------------------------------------------------- 2. people who live or stay here
update private.hub_tables set who = case when name = any ('{user_profiles,user_food,stays,stay_people,booking_items,deliverables,projects,initiatives,events,event_rsvps,event_comments,year_items,schedule_slots,schedule_duties,schedule_regulars,schedule_days_off,schedule_weeks,schedule_crew_weeks,laundry_requests,laundry_settings,circles,org_units,org_unit_members,circle_join_requests,core_roles,core_role_people,playbook_pages,community_documents,community_values,brain_steps,proposals,places,finds,trails,trail_stops,badges,badge_awards,regular_sessions,camping_settings,project_updates}'::text[]) then 'member'
    when name = any ('{presence,stay_payments,stay_charges,stay_rooms,schedule_people,schedule_type_rules}'::text[]) then 'lead' end,
  member_ops = case when name in ('circle_join_requests', 'event_comments') then '{insert}'::text[] else '{}' end,
  lead_ops = case when name in ('circle_join_requests', 'event_comments') then '{insert}'::text[]
    when name in ('deliverables', 'projects', 'initiatives', 'events', 'regular_sessions', 'schedule_regulars', 'schedule_days_off', 'playbook_pages', 'org_unit_members') then ops else '{}' end;
update private.hub_actions set who = case when name = any ('{people_on_site,headcount,food_needs,shopping,coming_up,bulk_list,chat_topics,chat_read,guest_today,welcome_take,my_stay,task_take,my_task,report,im_away,im_not_away,im_coming,my_food,feedback,shopping_act,bulk_act,chat_say,chat_group,chat_group_add}'::text[]) then 'member'
    when name = any ('{people_here_between,bed_board,week_plan,week_review,schedule_people_on,handovers,focus,loose_ends,guest_checklist,guest_steps,guest_step_mark,guest_step_give,schedule_set_cell,schedule_crew,circle_join_answer,set_presence,stay_arrived,still_coming}'::text[]) then 'lead' end;

-- What someone may do on WhatsApp: null = everything they may in the portal, 'lead' or 'member' = the short lists
create or replace function private.hub_small(p_user uuid, p_surface text) returns text language sql stable security definer set search_path = '' as $$
  select case when p_surface in ('whatsapp', 'try') and not exists (select 1 from public.whatsapp_team_people t where t.user_id = p_user and t.anything)
    then case when (select u.role in ('circle_lead', 'project_lead', 'admin') from public.user_profiles u where u.id = p_user) then 'lead' else 'member' end end
$$;
create or replace function private.hub_may(p_small text, p_who text) returns boolean language sql immutable set search_path = '' as $$ select coalesce(p_small is null or p_who = 'member' or p_who = p_small, false) $$;
-- Why someone with a short list can't do this; null when they can
create or replace function private.hub_small_no(p_user uuid, p_surface text, p_small text, p_tool text, a jsonb) returns text language sql stable security definer set search_path = '' as $$
  select case when p_surface <> 'try' and not coalesce((select members_on from public.whatsapp_team_settings where id), false) then 'This isn''t open for them yet.'
    when not coalesce(private.accepted_person(p_user), false) then 'This is for people who live or stay here.'
    when p_tool = 'read' and not exists (select 1 from private.hub_tables t where t.name = a->>'table' and private.hub_may(p_small, t.who)) then 'There is no table ' || coalesce(a->>'table', '(none)') || ' for them. Use one from the catalogue.'
    when p_tool = 'change' and not exists (select 1 from private.hub_tables t where t.name = a->>'table' and private.hub_may(p_small, t.who) and a->>'op' = any (case p_small when 'lead' then t.lead_ops else t.member_ops end)) then 'They can''t change that from here. Look for an action that does it, or tell them where in the portal.'
    when p_tool = 'do' and not exists (select 1 from private.hub_actions t where t.name = a->>'name' and private.hub_may(p_small, t.who)) then 'There is no action ' || coalesce(a->>'name', '(none)') || ' for them. Use one from the catalogue.' end
$$;
-- Whose number this is, when it is exactly one person who lives or stays here. With what waits for their yes or can be taken back
create or replace function public.whatsapp_member_context(p_phone text) returns jsonb language sql stable security definer set search_path = '' as $$
  with d as (select x.n from (select regexp_replace(coalesce(p_phone, ''), '\D', '', 'g') as n) x where (select members_on from public.whatsapp_team_settings where id)
      -- Enough for a day of questions; after that the assistant for guests answers, which has its own limit
      and (select count(*) from public.whatsapp_ai_runs r where r.contact_phone = x.n and r.action = 'member' and r.created_at > now() - interval '1 day') < 80),
    w as (select c.profile_id as id from public.profile_contacts c, d where length(d.n) >= 8 and regexp_replace(coalesce(c.phone, ''), '\D', '', 'g') = d.n
          union select t.user_id from public.whatsapp_team_people t, d where t.phone = d.n and not t.anything
          union select s.profile_id from public.stay_contacts c join public.stay_people s on s.id = c.person_id, d where length(d.n) >= 8 and s.profile_id is not null and not s.is_child and regexp_replace(coalesce(c.phone, ''), '\D', '', 'g') = d.n),
    p as (select (array_agg(w.id))[1] as id from w having count(*) = 1),
    u as (select p.id from p join public.user_profiles x on x.id = p.id where x.approved and private.accepted_person(p.id) and private.hub_small(p.id, 'whatsapp') is not null and not private.whatsapp_guest_test((select n from d)))
  select jsonb_build_object('user_id', u.id,
    'waiting', coalesce((select jsonb_agg(jsonb_build_object('id', h.id, 'label', h.label) order by h.created_at) from public.hub_calls h where h.user_id = u.id and h.surface = 'whatsapp' and h.status = 'pending' and h.created_at > now() - interval '1 day'), '[]'),
    'last', (select jsonb_build_object('id', h.id, 'label', h.label) from public.hub_calls h where h.user_id = u.id and h.surface = 'whatsapp' and h.status = 'done' and h.tool = 'change' and h.created_at > now() - interval '1 day' order by h.decided_at desc limit 1)) from u
$$;

-- ---------------------------------------------------------------- 3. what is on, for people who aren't here yet
create or replace function public.whatsapp_whats_on() returns text language sql stable security definer set search_path = '' as $$
  with z as (select private.hub_zone() as tz)
  select concat_ws(E'\n', 'Every week:',
    (select string_agg('- ' || r.name || ', ' || (select string_agg((array['Mon','Tue','Wed','Thu','Fri','Sat','Sun'])[x], ', ' order by x) from unnest(r.days) x) || ' ' || to_char(r.starts_at, 'HH24:MI') || coalesce(' to ' || to_char(r.ends_at, 'HH24:MI'), '') || case when r.every_weeks > 1 then ', every ' || r.every_weeks || ' weeks' else '' end || coalesce(', until ' || to_char(r.ends_on, 'FMDD Mon YYYY'), ''), E'\n' order by r.starts_at, r.name)
       from public.regular_sessions r where r.is_public and r.status = 'regular' and r.program is null and (r.starts_on is null or r.starts_on <= current_date + 21) and (r.ends_on is null or r.ends_on >= current_date)),
    'In the next three weeks:',
    (select string_agg('- ' || e.title || ', ' || to_char(e.starts_at at time zone z.tz, 'Dy FMDD Mon') || case when e.all_day then '' else ' ' || to_char(e.starts_at at time zone z.tz, 'HH24:MI') end, E'\n' order by e.starts_at)
       from (select x.* from public.events x where x.is_public and x.starts_at > now() and x.starts_at < now() + interval '21 days'
              and not exists (select 1 from public.regular_sessions r where lower(r.name) = lower(x.title) or lower(x.title) = any (select lower(n) from unnest(r.calendar_names) n)) order by x.starts_at limit 25) e, z))
$$;

-- ---------------------------------------------------------------- 4. the root, with the short list and the dry run
drop function if exists private.hub_catalogue();
create or replace function private.hub_catalogue(p_small text default null) returns text language sql stable security definer set search_path = '' as $$
  select 'TABLES' || E'\n' || (select string_agg(t.name || ': ' || t.about
      || case when cardinality(case p_small when 'member' then t.member_ops when 'lead' then t.lead_ops else t.ops end) > 0 then ' [' || array_to_string(case p_small when 'member' then t.member_ops when 'lead' then t.lead_ops else t.ops end, ', ') || '; may set ' || array_to_string(t.cols, ', ') || ']' else '' end
      || E'\n  ' || (select string_agg(c.name || case when c.vals is not null then ' ' || c.vals when c.ref is not null and c.ref not in ('auth.users') then ' →' || regexp_replace(c.ref, '^public\.', '')
             when c.type = 'text' then '' else ' ' || replace(replace(replace(c.type, 'timestamp with time zone', 'time'), 'without time zone', ''), 'boolean', 'yes/no') end, ', ')
           from private.hub_cols(t.name) c), E'\n' order by t.name) from private.hub_tables t where private.hub_may(p_small, t.who))
    || E'\n\nACTIONS THAT LOOK UP\n' || (select string_agg(a.name || '(' || replace(pg_get_function_identity_arguments(a.fn::regproc), ' without time zone', '') || '): ' || a.about, E'\n' order by a.name) from private.hub_actions a where a.looks and private.hub_may(p_small, a.who))
    || E'\n\nACTIONS THAT CHANGE\n' || (select string_agg(a.name || '(' || replace(pg_get_function_arguments(a.fn::regproc), '::' || 'text', '') || '): ' || a.about, E'\n' order by a.name) from private.hub_actions a where not a.looks and private.hub_may(p_small, a.who))
$$;
create or replace function private.hub_names(p_ids uuid[]) returns jsonb language sql stable set search_path = '' as $$
  select coalesce(jsonb_object_agg(id, name), '{}') from (
    select id, btrim(concat_ws(' ', first_name, last_name)) as name from public.user_profiles where id = any (p_ids)
    union all select s.id, 'stay ' || s.ref || coalesce(' of ' || (select btrim(concat_ws(' ', p.first_name, p.last_name)) from public.stay_people p where p.stay_id = s.id order by p.is_booker desc, p.sort_order limit 1), '') from public.stays s where s.id = any (p_ids)
    union all select id, btrim(concat_ws(' ', first_name, last_name)) from public.stay_people where id = any (p_ids)
    union all select id, coalesce(code || ' ' || name, name) from public.booking_items where id = any (p_ids)
    union all select id, title from public.deliverables where id = any (p_ids)
    union all select id, title from public.projects where id = any (p_ids)
    union all select id, title from public.initiatives where id = any (p_ids)
    union all select id, title from public.events where id = any (p_ids)
    union all select id, title from public.year_items where id = any (p_ids)
    union all select id, title from public.brain_steps where id = any (p_ids)
    union all select id, name from public.schedule_duties where id = any (p_ids)
    union all select id, name from public.org_units where id = any (p_ids)
    union all select id, name from public.places where id = any (p_ids)
    union all select id, name from public.finds where id = any (p_ids)
    union all select id, name from public.trails where id = any (p_ids)
    union all select id, amount || ' ' || currency || ' for ' || (select ref from public.stays where id = stay_id) from public.stay_payments where id = any (p_ids)
  ) x where coalesce(name, '') <> ''
$$;
create or replace function public.hub_call(p_user uuid, p_surface text, p_tool text, p_args jsonb default '{}', p_message uuid default null) returns jsonb language plpgsql as $$
declare v jsonb; c public.hub_calls; r jsonb; v_ref text; v_role text := pg_catalog.current_setting('role'); v_claims text := pg_catalog.current_setting('request.jwt.claims', true); v_sql text; v_left int := 0; v_n int; k text; v_set jsonb; v_small text; v_no text;
begin
  if not exists (select 1 from public.user_profiles u where u.id = p_user and u.approved) then return jsonb_build_object('error', 'This person isn''t in the portal.'); end if;
  -- On WhatsApp only the people ticked under Admin > WhatsApp > Team get everything; others who live or stay here the short list
  v_small := private.hub_small(p_user, p_surface);
  if v_small is not null then v_no := private.hub_small_no(p_user, p_surface, v_small, p_tool, p_args); if v_no is not null then return jsonb_build_object('error', v_no); end if; end if;
  -- An admin who tries a question as somebody else doesn't get to see that person's chats
  if p_surface = 'try' and p_tool = 'do' and p_args->>'name' like 'chat%' then return jsonb_build_object('error', 'The chat isn''t part of trying. On WhatsApp this works.'); end if;
  if p_tool = 'catalogue' then
    return (select jsonb_build_object('person', btrim(concat_ws(' ', u.first_name, u.last_name)), 'person_id', u.id, 'role', u.role, 'today', (now() at time zone private.hub_zone())::date, 'small', v_small, 'text', private.hub_catalogue(v_small),
      -- The same message handled a second time: what it did the first time
      'already', coalesce((select jsonb_agg(jsonb_build_object('id', h.id, 'label', h.label, 'status', case h.status when 'pending' then 'waits for their yes' else 'done' end) order by h.created_at) from public.hub_calls h where h.message_id = p_message and h.user_id = p_user and h.status in ('done', 'pending')), '[]')) from public.user_profiles u where u.id = p_user);
  elsif p_tool = 'read' then return private.hub_read(p_user, p_args);
  elsif p_tool in ('change', 'do') then
    -- The same message handled twice does things once
    v_ref := case when p_message is not null then md5(p_message::text || p_tool || p_args::text) end;
    select * into c from public.hub_calls x where x.ref = v_ref and x.status <> 'failed';
    if c.id is not null then return jsonb_build_object('status', case c.status when 'pending' then 'waits for their yes' else c.status end, 'id', c.id, 'label', c.label); end if;
    v := case when p_tool = 'do' then private.hub_do(p_user, p_args, false) else private.hub_change(p_user, p_args, false) end;
    if v ? 'error' or v ? 'looks' then return v - 'looks'; end if;
    -- Trying a question in the portal: what would happen, and nothing does
    if p_surface = 'try' then return jsonb_strip_nulls(jsonb_build_object('status', case when (v->>'ask')::boolean then 'waits for their yes' else 'done' end, 'id', gen_random_uuid(), 'label', v->>'label')); end if;
    if (select count(*) from public.hub_calls x where x.user_id = p_user and x.created_at > now() - interval '1 day') >= (case when v_small is null then 300 else 60 end) then return jsonb_build_object('error', 'That is a lot of changes for one day. Please do the rest in the portal.'); end if;
    if not (v->>'ask')::boolean then
      v := case when p_tool = 'do' then private.hub_do(p_user, p_args, true) else private.hub_change(p_user, p_args, true) end;
    end if;
    insert into public.hub_calls (user_id, surface, message_id, ref, tool, args, label, status, rows, result, error, decided_at)
    values (p_user, p_surface, p_message, case when v ? 'error' then null else v_ref end, p_tool, p_args, coalesce(v->>'label', left(p_args::text, 300)), case when v ? 'error' then 'failed' when (v->>'ask')::boolean then 'pending' else 'done' end,
            case when (v->>'ask')::boolean then '[]' else coalesce(v->'rows', '[]') end, v->'result', v->>'error', case when not coalesce((v->>'ask')::boolean, false) then now() end) returning * into c;
    if c.status = 'failed' then return jsonb_build_object('error', c.error); end if;
    return jsonb_strip_nulls(jsonb_build_object('status', case when c.status = 'pending' then 'waits for their yes' else 'done' end, 'id', c.id, 'label', c.label, 'after', case when c.status = 'done' then v->>'after' end, 'result', v->'result', 'new_id', case when c.args->>'op' = 'insert' then c.rows->0->'key'->'id' end));
  end if;

  if p_surface = 'try' then return jsonb_build_object('error', 'Trying only looks: there is nothing to say yes to or take back.'); end if;
  select * into c from public.hub_calls x where x.id = nullif(p_args->>'id', '')::uuid and x.user_id = p_user for update;
  if c.id is null then return jsonb_build_object('error', 'I can''t find that change.'); end if;
  if p_tool = 'cancel' then
    if c.status <> 'pending' then return jsonb_build_object('error', 'That isn''t waiting any more.'); end if;
    update public.hub_calls set status = 'cancelled', decided_at = now() where id = c.id;
    return jsonb_build_object('status', 'cancelled', 'label', c.label);
  elsif p_tool = 'confirm' then
    if c.status = 'done' then return jsonb_build_object('status', 'done', 'label', c.label); end if;
    if c.status <> 'pending' then return jsonb_build_object('error', 'That isn''t waiting any more.'); end if;
    if c.created_at < now() - interval '1 day' then
      update public.hub_calls set status = 'cancelled', decided_at = now() where id = c.id;
      return jsonb_build_object('error', 'That was from more than a day ago, so I dropped it. Please ask again.'); end if;
    v := case when c.tool = 'do' then private.hub_do(p_user, c.args, false) else private.hub_change(p_user, c.args, false) end;
    -- What they said yes to must still be what happens
    if not v ? 'error' and v->>'label' <> c.label then
      update public.hub_calls set label = v->>'label' where id = c.id;
      return jsonb_build_object('status', 'waits for their yes', 'id', c.id, 'label', v->>'label', 'changed', true); end if;
    if not v ? 'error' then v := case when c.tool = 'do' then private.hub_do(p_user, c.args, true) else private.hub_change(p_user, c.args, true) end; end if;
    update public.hub_calls set status = case when v ? 'error' then 'failed' else 'done' end, rows = coalesce(v->'rows', '[]'), result = v->'result', error = v->>'error', decided_at = now(), ref = case when v ? 'error' then null else ref end where id = c.id;
    if v ? 'error' then return jsonb_build_object('error', v->>'error', 'label', c.label); end if;
    return jsonb_strip_nulls(jsonb_build_object('status', 'done', 'id', c.id, 'label', c.label, 'after', v->>'after'));
  elsif p_tool = 'undo' then
    if c.status <> 'done' then return jsonb_build_object('error', 'That isn''t something to undo.'); end if;
    if c.tool = 'do' then return jsonb_build_object('error', 'I can''t take this one back by itself: ' || c.label || '. Tell me what it should be instead.'); end if;
    begin
      perform private.hub_as(p_user);
      for r in select x from jsonb_array_elements(c.rows) with ordinality e(x, n) order by n desc loop
        v_sql := (select string_agg(format('x.%I = %L', y.key, y.value #>> '{}'), ' and ') from jsonb_each(r->'key') y);
        if c.args->>'op' = 'update' then
          -- Only what is still as this change left it
          select jsonb_object_agg(y, coalesce(r->'before'->y, 'null')) into v_set from jsonb_object_keys(c.args->'values') y where r->'before'->y is distinct from r->'after'->y;
          if v_set is null then continue; end if;
          execute format('update public.%I x set %s from jsonb_populate_record(null::public.%I, %L::jsonb) b, jsonb_populate_record(null::public.%I, %L::jsonb) w where %s and %s', c.args->>'table',
            (select string_agg(format('%I = b.%I', y, y), ', ') from jsonb_object_keys(v_set) y), c.args->>'table', v_set, c.args->>'table', r->'after', v_sql,
            (select string_agg(format('x.%I is not distinct from w.%I', y, y), ' and ') from jsonb_object_keys(v_set) y));
        elsif c.args->>'op' = 'insert' then execute format('delete from public.%I x where %s', c.args->>'table', v_sql);
        else execute format('insert into public.%1$I (%2$s) select %2$s from jsonb_populate_record(null::public.%1$I, %3$L::jsonb)', c.args->>'table', (select string_agg(format('%I', y), ', ') from jsonb_object_keys(r->'before') y), r->'before');
        end if;
        get diagnostics v_n = row_count;
        if v_n = 0 then v_left := v_left + 1; end if;
      end loop;
      perform private.hub_back(v_role, v_claims);
      if v_left > 0 and v_left = jsonb_array_length(c.rows) then raise exception 'it was changed again since, or you may not'; end if;
    exception when others then return jsonb_build_object('error', 'I couldn''t undo it: ' || left(sqlerrm, 300), 'label', c.label);
    end;
    update public.hub_calls set status = 'undone', decided_at = now() where id = c.id;
    return jsonb_build_object('status', 'undone', 'label', c.label) || case when v_left > 0 then jsonb_build_object('after', v_left || ' of them had changed since, so I left those.') else '{}' end;
  end if;
  return jsonb_build_object('error', 'There is no tool ' || p_tool);
end $$;

-- "write in chat topic General", not its id
do $$ declare d text := pg_get_functiondef('private.hub_do(uuid,jsonb,boolean)'::regprocedure); a text := $a$if h.name = 'send_whatsapp' then perform$a$;
begin
  if position('hub_chat_name' in d) = 0 then
    if position(a in d) = 0 then raise exception 'private.hub_do isn''t the version this expects'; end if;
    execute replace(d, a, $b$if v_args->>'p_topic' is not null then v_names := v_names || jsonb_build_object(v_args->>'p_topic', coalesce(private.hub_chat_name((v_args->>'p_topic')::uuid), 'a topic they aren''t in')); end if;
    $b$ || a);
  end if;
end $$;

do $$ declare f regprocedure; begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'private'::regnamespace and (p.proname in ('hub_catalogue', 'hub_small', 'hub_small_no', 'hub_may', 'hub_my_stay', 'hub_rsvp', 'hub_report', 'hub_my_task', 'hub_my_food', 'hub_feedback') or p.proname like 'hub\_chat%' or p.proname like 'hub\_guest%')
           or p.pronamespace = 'public'::regnamespace and p.proname in ('hub_call', 'whatsapp_member_context', 'whatsapp_whats_on') loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
-- Used while acting as the person; each checks who that is
grant execute on function private.hub_my_stay(), private.hub_report(text, text, text), private.hub_my_task(uuid, text, text), private.hub_rsvp(uuid, text), private.hub_my_food(text[], text, text), private.hub_feedback(text, boolean), private.hub_chat_topics(), private.hub_chat_read(uuid, int), private.hub_chat_name(uuid),
  private.hub_chat_say(uuid, text), private.hub_chat_group(text, uuid[], text), private.hub_chat_group_add(uuid, uuid[]), private.hub_guest_facts(), private.hub_guest_facts_save(text, text) to authenticated;
commit;
