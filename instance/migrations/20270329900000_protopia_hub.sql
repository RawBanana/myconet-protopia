-- Protopia: one set of tools for everything (Roux, 28 Dec 2026: "one central root into everything… one of the surfaces is WhatsApp")
--
-- public.hub_call() is that root. WhatsApp uses it today, and /api/mcp opens the same tools to Claude and other AI apps.
--   read      look something up: rows, or counts and sums
--   change    add, change or delete rows
--   do        one of the portal's own functions (confirm a stay, assign a bed, fill the schedule)
--   confirm   carry out what waited for a yes          cancel   drop it          undo   put a change back
--   catalogue what there is: tables, columns, actions
-- Rules:
--   * It always acts as the person: the same role and the same row rules as when they are signed in to the portal. Nothing
--     here gives anyone more than the portal gives them.
--   * Only tables in private.hub_tables and actions in private.hub_actions, only the columns listed. No free SQL.
--   * Deleting, money, bookings, messages to other people and more than 5 rows at once wait for the person's yes.
--   * Every change is kept in public.hub_calls with what was there before, so it can be undone.
--   * Who is an admin, who may use this, and approval rules of beds are left out on purpose: change those in the portal.
-- To add something later: a row in one of the two lists. Safe to run again.
begin;

create table if not exists private.hub_tables (
  name text primary key, about text not null,
  hide text[] not null default '{}',            -- columns never shown
  ops text[] not null default '{}',             -- insert, update, delete
  ask text[] not null default '{}',             -- which of those wait for a yes
  cols text[] not null default '{}',            -- columns that may be set
  after text                                    -- said after a change
);
create table if not exists private.hub_actions (
  name text primary key, fn text not null, about text not null,
  looks boolean not null default false,         -- only looks something up: not kept, never asks
  ask boolean not null default true, after text
);
create table if not exists public.hub_calls (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.user_profiles(id) on delete cascade,
  surface text not null check (surface in ('whatsapp', 'mcp', 'portal')),
  message_id uuid, ref text unique,
  tool text not null check (tool in ('change', 'do')),
  args jsonb not null, label text not null,
  status text not null check (status in ('pending', 'done', 'failed', 'cancelled', 'undone')),
  rows jsonb not null default '[]', result jsonb, error text,
  created_at timestamptz not null default now(), decided_at timestamptz
);
create index if not exists hub_calls_person on public.hub_calls (user_id, created_at desc);
alter table public.hub_calls enable row level security;
revoke all on public.hub_calls from anon, authenticated;
grant select on public.hub_calls to authenticated;
drop policy if exists "people read their own, admins all" on public.hub_calls;
create policy "people read their own, admins all" on public.hub_calls for select to authenticated using (user_id = (select auth.uid()) or (select public.is_admin()));
create table if not exists private.hub_keys (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references public.user_profiles(id) on delete cascade,
  hash text not null unique, label text not null, created_at timestamptz not null default now(), used_at timestamptz, stopped_at timestamptz
);
revoke all on private.hub_tables, private.hub_actions, private.hub_keys from public, anon, authenticated;
grant select on private.hub_tables, private.hub_actions to service_role;
grant select, insert, update on public.hub_calls to service_role;

-- ---------------------------------------------------------------- what there is
delete from private.hub_tables;
insert into private.hub_tables (name, about, hide, ops, ask, cols, after) values
 ('user_profiles', 'people: names and roles', '{}', '{update}', '{}', '{first_name,last_name,headline,public_bio,website_url,instagram,linkedin,twitter}', null),
 ('profile_contacts', 'contact email and phone of people', '{}', '{insert,update}', '{}', '{profile_id,email,phone}', null),
 ('presence', 'who the team marked as on site or away, by hand (use people_on_site for who is here)', '{}', '{}', '{}', '{}', null),
 ('user_food', 'diet and allergies', '{}', '{insert,update}', '{}', '{user_id,diet,diet_other,allergies}', null),
 ('user_bio', 'skills, interests, goals people wrote about themselves', '{}', '{}', '{}', '{}', null),
 ('user_offers', 'what people offer', '{}', '{}', '{}', '{}', null),
 ('user_requests', 'what people ask for', '{}', '{}', '{}', '{}', null),
 ('stays', 'every stay and booking request, by stage; ref like PROTO-1234; guests are in stay_people. To cancel one: stage not_coming, closed_as cancelled, closed_at now', '{signature_path,agreements_version,purge_after}', '{update}', '{update}', '{check_in,check_out,item_id,ongoing,wish,hours_per_week,skills,total_amount,deposit_amount,deal_note,pay_link,balance_link,hold_until,source_note,stage,closed_as,closed_at}', 'No email goes to the guest from here.'),
 ('stay_people', 'the guests on each stay', '{photo_path}', '{insert,update,delete}', '{delete}', '{stay_id,profile_id,first_name,last_name,email,is_child,age}', null),
 ('stay_contacts', 'phone and arrival plans of guests (person_id is stay_people.id)', '{purge_after}', '{insert,update}', '{}', '{person_id,phone,arrival}', null),
 ('stay_emergency', 'emergency contacts of guests', '{purge_after}', '{}', '{}', '{}', null),
 ('stay_staff', 'the team''s next step and guest type for a stay', '{}', '{insert,update}', '{}', '{stay_id,next_step,next_step_on,guest_type,role}', null),
 ('stay_events', 'log of a stay: notes, calls, emails; add a note with kind note', '{}', '{insert}', '{}', '{stay_id,kind,body}', null),
 ('stay_payments', 'payments of stays; counted once checked_at is set. Record a new one with payment_received', '{screenshot_path,wise_seen}', '{}', '{}', '{}', null),
 ('stay_charges', 'extra charges on a stay: food, laundry, other', '{}', '{insert,delete}', '{insert,delete}', '{stay_id,kind,amount,currency,note}', null),
 ('stay_incoming_payments', 'money that arrived in Wise and which stay it belongs to', '{message_id}', '{}', '{}', '{}', null),
 ('booking_items', 'rooms, beds, campsites and things to book; code like D1-1', '{photos,photo_drawn,photo_url,map_x,map_y}', '{update}', '{update}', '{name,description,capacity,is_active,location,tags,stay_prices}', null),
 ('bookings', 'which bed, room or thing is taken when', '{}', '{}', '{}', '{}', null),
 ('deliverables', 'tasks on the Operations board. status pending is an idea, backlog is to do', '{source_item}', '{insert,update,delete}', '{delete}', '{title,notes,assignee_id,assignee_name,due_date,due_time,status,progress,circle,project_id,initiative_id,priority,tags}', null),
 ('projects', 'groups of tasks inside a circle (the board calls them tasks with subtasks)', '{}', '{insert,update}', '{}', '{title,description,status,circle,lead_user_id,deadline,needs,initiative_id,tags}', null),
 ('initiatives', 'projects: the big efforts above tasks', '{}', '{insert,update,delete}', '{delete}', '{title,description,status,lead_user_id,start_date,target_date}', null),
 ('events', 'the calendar', '{google_ical_uid,external_uid}', '{insert,update,delete}', '{delete}', '{title,description,location,online_url,starts_at,ends_at,all_day,kind,is_public,circle,category,notes}', 'It shows on the portal''s calendar. The Google calendar copy only follows when the event is saved there.'),
 ('event_rsvps', 'who comes to which event', '{}', '{}', '{}', '{}', null),
 ('year_items', 'the 2027 calendar: retreats, residencies, programs, with their lead', '{}', '{insert,update,delete}', '{delete}', '{title,blurb,notes,layer,status,starts_on,ends_on,when_text,decide_by,lead_id,lead_name,people,price,interest_open}', null),
 ('year_interest', 'people who signed up for a program, such as the incubator', '{}', '{}', '{}', '{}', null),
 ('schedule_slots', 'the weekly schedule: who does which duty on which day. Change it with schedule_set_cell', '{}', '{}', '{}', '{}', null),
 ('schedule_duties', 'the duties of the weekly schedule and how many people each needs', '{}', '{update}', '{}', '{name,section,times,note,days,per_day,active,hours}', null),
 ('schedule_people', 'what each person does on the schedule and how often', '{}', '{insert,update}', '{}', '{profile_id,in_rota,board_name,likes,note,avoid_duties,max_per_week,sections,light,hours_per_week}', null),
 ('schedule_regulars', 'people who always do a duty on certain days', '{}', '{insert,update,delete}', '{delete}', '{duty_id,profile_id,name,days,starts_on,ends_on,note}', null),
 ('schedule_days_off', 'days off', '{}', '{insert,update,delete}', '{delete}', '{profile_id,name,kind,starts_on,ends_on,note}', null),
 ('schedule_weeks', 'which weeks of the schedule are published', '{}', '{}', '{}', '{}', null),
 ('laundry_requests', 'laundry: requests, weight, what is owed', '{}', '{update}', '{update}', '{room,note,bags,status,weight_kg,amount,paid_note}', 'The guest gets no WhatsApp about this from here.'),
 ('laundry_settings', 'laundry price', '{staff_phones}', '{update}', '{update}', '{price_per_kg,currency}', null),
 ('circles', 'the circles (teams)', '{icon}', '{update}', '{update}', '{name}', null),
 ('org_units', 'the org chart: circles and roles, with their description', '{}', '{insert,update,delete}', '{delete}', '{kind,circle,name,description}', null),
 ('org_unit_members', 'who is in which part of the org chart', '{}', '{insert,update,delete}', '{delete}', '{unit_id,user_id,role,title}', null),
 ('core_roles', 'core team roles', '{}', '{}', '{}', '{}', null),
 ('core_role_people', 'who holds a core team role or backs it up', '{}', '{}', '{}', '{}', null),
 ('playbook_pages', 'the Playbook: how things work here. audience says who reads a page', '{}', '{insert,update,delete}', '{delete}', '{slug,section,title,summary,body,audience}', null),
 ('community_documents', 'the document library', '{file_name}', '{}', '{}', '{}', null),
 ('community_values', 'the community''s values', '{}', '{}', '{}', '{}', null),
 ('community_settings', 'settings of the community: volunteer limit', '{logo_url,banner_url,share_image_url,site_map_url}', '{update}', '{update}', '{volunteer_limit}', null),
 ('brain_steps', 'the order of events: what comes first and what it unlocks', '{}', '{insert,update}', '{}', '{title,why,unlocks,lead_id,initiative_id,parked,layer,effort}', null),
 ('brain_checks', 'how each step of the order of events is measured', '{}', '{insert,update,delete}', '{delete}', '{step_id,label,done_at}', null),
 ('brain_notes', 'what the brain remembers: facts, decisions, lessons, ideas', '{}', '{insert,update,delete}', '{delete}', '{body,kind,step_id}', null),
 ('brain_signals', 'what the brain suggests', '{}', '{}', '{}', '{}', null),
 ('data_gaps', 'facts that are still missing, and the answers', '{}', '{}', '{}', '{}', null),
 ('meeting_transcripts', 'meetings: summary, action items, transcript (long: ask for summary first)', '{audio_path,notes_emailed_at,notes_email_count,notes_email_error,sweep_attempts,processing_started_at,processing_error}', '{}', '{}', '{}', null),
 ('proposals', 'proposals people vote on', '{}', '{}', '{}', '{}', null),
 ('proposal_votes', 'the votes', '{}', '{}', '{}', '{}', null),
 ('places', 'places on the map', '{photos,photo_drawn,photo_url,map_x,map_y}', '{update}', '{}', '{name,kind,description,circle,on_website}', null),
 ('finds', 'finds and art on the map', '{photo_path,map_x,map_y}', '{update}', '{}', '{name,kind,note,hidden,on_website}', null),
 ('trails', 'trails on the map', '{}', '{update}', '{}', '{name,note,on_website}', null),
 ('camping_settings', 'camping: open or not, sizes, prices, notice', '{}', '{}', '{}', '{}', null),
 ('camping_listings', 'camping websites we are listed on', '{}', '{update}', '{}', '{status,needs,words,listing_url,live_on}', null),
 ('badge_awards', 'badges people earned', '{link}', '{}', '{}', '{}', null),
 ('badges', 'the badges there are', '{}', '{}', '{}', '{}', null),
 ('points_log', 'points people earned', '{}', '{}', '{}', '{}', null),
 ('bug_reports', 'feedback about the portal', '{browser,screenshot_path}', '{update}', '{}', '{status}', null),
 ('whatsapp_messages', 'WhatsApp messages with everyone who writes to us; send one with send_whatsapp', '{raw,template_components,media_id,media_mime_type,media_storage_path,media_stored_at,media_attempts,media_next_attempt_at,media_error,client_ref,wa_message_id,reply_to_wa_message_id}', '{}', '{}', '{}', null),
 ('whatsapp_contacts', 'names, labels and notes for WhatsApp numbers', '{}', '{update}', '{}', '{name_by_team,labels,note}', null),
 ('whatsapp_ai_conversations', 'where each guest is with the booking assistant', '{injection_strikes,last_message_id}', '{}', '{}', '{}', null),
 ('whatsapp_ai_questions', 'questions guests asked, answered or still open', '{message_id}', '{}', '{}', '{}', null),
 ('whatsapp_team_people', 'team numbers on WhatsApp', '{}', '{}', '{}', '{}', null),
 ('whatsapp_captures', 'what WhatsApp messages from the team saved, and what still has to be sorted', '{old,new}', '{}', '{}', '{}', null),
 ('hub_calls', 'what was changed through this assistant', '{args,rows,result,ref}', '{}', '{}', '{}', null);

delete from private.hub_actions;
insert into private.hub_actions (name, fn, about, looks, ask, after) values
 ('people_on_site', 'public.people_on_site', 'who is here now', true, false, null),
 ('people_here_between', 'public.schedule_on_site', 'who is here on each day between two dates', true, false, null),
 ('bed_board', 'public.bed_board', 'every bed and room with who sleeps there on a day', true, false, null),
 ('beds_by_week', 'public.year_beds', 'places and how many are taken, per week', true, false, null),
 ('still_coming', 'public.still_coming_list', 'arrivals to check: are they still coming', true, false, null),
 ('schedule_people_on', 'public.schedule_people_on', 'who can be on the schedule on a day', true, false, null),
 ('headcount', 'public.schedule_headcount', 'how many people eat here per day, with diets', true, false, null),
 ('food_needs', 'public.schedule_food', 'diets and allergies of people here on a day', true, false, null),
 ('week_plan', 'public.schedule_week_plan', 'the plan of a week: crews and projects (p_week is the Monday)', true, false, null),
 ('week_review', 'public.schedule_week_review', 'how a week went', true, false, null),
 ('shopping', 'public.supply_board', 'shopping list, delivery days, what was bought and what it cost, with the ids', true, false, null),
 ('coming_up', 'public.coming_up', 'what the public calendar shows', true, false, null),
 ('role_gaps', 'public.core_cover', 'when a core team role has nobody', true, false, null),
 ('handovers', 'public.handover_board', 'people who leave and what they still hold', true, false, null),
 ('volunteers', 'public.stay_volunteers', 'the volunteer limit against a stay', true, false, null),
 ('measures', 'public.brain_now', 'the community''s numbers now and before: beds filled, answer times, money', true, false, null),
 ('focus', 'public.brain_focus', 'the steps in focus: now and next', true, false, null),
 ('camping_results', 'public.camping_results', 'how camping does', true, false, null),
 ('loose_ends', 'public.ties_now', 'what is stuck or stopped', true, false, null),
 ('inbox', 'private.hub_inbox', 'emails and Instagram messages of the last days, newest first; p_search filters', true, false, null),
 ('send_whatsapp', 'private.hub_send_whatsapp', 'send someone a WhatsApp message. p_to is a phone number with country code, or the id of a profile or guest. Only possible within 24 hours of their last message', false, true, null),
 ('stay_confirm', 'public.stay_confirm', 'approve a booking request with its price and deposit; holds the room', false, true, 'The guest hasn''t been emailed. To send them their link, open the stay and press Send the link again: {portal}/admin/stays/{p_stay}'),
 ('stay_decline', 'public.stay_decline', 'say no to a booking request; p_reason is for the team only', false, true, 'The guest hasn''t been told. {portal}/admin/stays/{p_stay}'),
 ('stay_change_dates', 'public.stay_change_dates', 'move a confirmed or running stay to other dates, with its bed', false, true, 'The guest hasn''t been told about the new dates.'),
 ('stay_postpone', 'public.stay_postpone', 'put a booked stay on hold without dates; the deposit is kept', false, true, null),
 ('stay_pick_dates', 'public.stay_pick_dates', 'give a postponed stay new dates', false, true, 'The guest hasn''t been told about the new dates.'),
 ('stay_assign_bed', 'public.stay_assign_bed', 'give a stay a bed or room (p_item from booking_items), or the best free one', false, true, null),
 ('stay_arrived', 'public.stay_arrived', 'they are here: mark the arrival', false, false, null),
 ('stay_still_coming', 'public.still_coming', 'answer whether an arrival still comes; no cancels the stay', false, true, null),
 ('stay_skip_payment', 'public.stay_skip_payment', 'let a stay go ahead without a deposit', false, true, null),
 ('stay_ongoing', 'public.stay_set_ongoing', 'a person stays on without an end date, or not any more', false, true, null),
 ('payment_received', 'private.hub_payment_received', 'record money received for a stay. p_method: wise, cash, card, bank, other', false, true, 'The guest hasn''t been emailed about it.'),
 ('payment_checked', 'public.stay_payment_check', 'a payment the guest reported has arrived', false, true, 'The guest hasn''t been emailed about it.'),
 ('set_presence', 'public.set_presence', 'mark someone on_site or away by hand, with a note why; leave p_presence out to clear it', false, false, null),
 ('schedule_set_cell', 'public.schedule_set_cell', 'who does a duty on a day: p_names replaces everyone there now, by the names on the board', false, false, null),
 ('schedule_crew', 'public.schedule_crew_set', 'how many people a duty gets in a week, and for which project', false, false, null),
 ('schedule_publish', 'public.schedule_publish', 'publish a week of the schedule, or take it back', false, true, null),
 ('schedule_fill', 'public.schedule_build', 'fill a week of the schedule automatically (p_week is the Monday)', false, true, null),
 ('shopping_act', 'public.supply_act', 'change shopping and deliveries. b is {"action": …}: add (name, qty, category, note, urgent), edit or drop (id, …), bought (ids, amount, currency), not_bought or missing (ids), price (id, amount), used_up (ids), trip (id, status or on_date, from_time, to_time), trip_new (name, on_date, from_time, to_time)', false, false, null),
 ('camping_open', 'public.camping_open', 'open or close camping for bookings', false, true, null),
 ('camping_save', 'public.camping_save', 'change the camping settings', false, true, null),
 ('core_role_save', 'public.core_role_save', 'add or change a core team role and its people', false, false, null),
 ('give_badge', 'public.give_badge', 'give someone a badge (p_badge is the badge''s key)', false, true, null),
 ('hand_over', 'public.handover_give', 'pass on work of someone who leaves. p_items [{"kind", "id"}] from handovers', false, true, null),
 ('order_steps', 'public.brain_order', 'put the steps in the order of events in this order: every step id', false, true, null),
 ('sort_capture', 'public.whatsapp_capture_act', 'deal with a WhatsApp message part that still has to be sorted', false, false, null),
 ('answer_gap', 'public.data_gap_answer', 'answer a missing fact', false, false, null);

-- ---------------------------------------------------------------- acting as someone
-- No "set" clause on the functions that switch person: Postgres would undo the switch when they return
create or replace function private.hub_as(p_user uuid) returns void language plpgsql as $$
begin
  perform pg_catalog.set_config('request.jwt.claims', pg_catalog.jsonb_build_object('sub', p_user, 'role', 'authenticated')::text, true),
          pg_catalog.set_config('request.jwt.claim.sub', p_user::text, true), pg_catalog.set_config('request.jwt.claim.role', 'authenticated', true),
          pg_catalog.set_config('role', 'authenticated', true);
end $$;
create or replace function private.hub_back(p_role text, p_claims text) returns void language plpgsql as $$
begin
  perform pg_catalog.set_config('role', p_role, true), pg_catalog.set_config('request.jwt.claims', coalesce(p_claims, ''), true),
          pg_catalog.set_config('request.jwt.claim.sub', '', true), pg_catalog.set_config('request.jwt.claim.role', '', true);
end $$;

create or replace function private.hub_zone() returns text language sql stable security definer set search_path = '' as $$
  select coalesce((select time_zone from public.community_settings where id limit 1), 'America/Costa_Rica')
$$;
-- "2027-01-05 09:00" is meant in the community's time
create or replace function private.hub_time(p text) returns timestamptz language sql stable set search_path = '' as $$
  select case when p is null or btrim(p) = '' then null when lower(btrim(p)) = 'now' then now()
              when p ~ '([Zz]|[+-]\d\d(:?\d\d)?)$' and p ~ '\d:\d' then p::timestamptz else p::timestamp at time zone private.hub_zone() end
$$;

-- What ids stand for, for whoever is asking (runs with their rights)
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
    union all select id, amount || ' ' || currency || ' for ' || (select ref from public.stays where id = stay_id) from public.stay_payments where id = any (p_ids)
  ) x where coalesce(name, '') <> ''
$$;
create or replace function private.hub_ids(p text) returns uuid[] language sql immutable set search_path = '' as $$
  select coalesce(array_agg(distinct m[1]::uuid), '{}') from regexp_matches(coalesce(p, ''), '([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})', 'g') m
$$;
-- A value in words: ids by name, short
create or replace function private.hub_say(v jsonb, p_names jsonb) returns text language sql immutable set search_path = '' as $$
  select case when v is null or v = 'null' or v = '""' then 'empty' when v = 'true' then 'yes' when v = 'false' then 'no'
              when jsonb_typeof(v) = 'array' then coalesce((select string_agg(coalesce(p_names->>x, left(x, 80)), ', ') from jsonb_array_elements_text(v) x), 'empty')
              else coalesce(p_names->>(v #>> '{}'), case when length(v #>> '{}') > 160 then left(v #>> '{}', 160) || '…' else v #>> '{}' end) end
$$;
create or replace function private.hub_word(c text) returns text language sql immutable set search_path = '' as $$
  select replace(regexp_replace(regexp_replace(c, '^p_', ''), '_id$', ''), '_', ' ')
$$;

create or replace function private.hub_cols(p_table text) returns table(name text, type text, ref text, vals text) language sql stable security definer set search_path = '' as $$
  select a.attname::text, format_type(a.atttypid, a.atttypmod),
         (select f.confrelid::regclass::text from pg_constraint f where f.conrelid = a.attrelid and f.contype = 'f' and f.conkey = array[a.attnum] limit 1),
         (select string_agg(m[1], '|') from pg_constraint k, regexp_matches(pg_get_constraintdef(k.oid), '''([^'']+)''::text', 'g') m
           where k.conrelid = a.attrelid and k.contype = 'c' and k.conkey = array[a.attnum] and pg_get_constraintdef(k.oid) ~ '= ANY \(ARRAY\[')
    from pg_attribute a where a.attrelid = ('public.' || quote_ident(p_table))::regclass and a.attnum > 0 and not a.attisdropped
     and has_column_privilege('authenticated', a.attrelid, a.attnum, 'select')
     and not a.attname = any (coalesce((select t.hide from private.hub_tables t where t.name = p_table), '{}'))
   order by a.attnum
$$;
create or replace function private.hub_key_cols(p_table text) returns text[] language sql stable security definer set search_path = '' as $$
  select array_agg(a.attname::text order by k.n) from pg_index i cross join lateral unnest(i.indkey::int2[]) with ordinality k(attnum, n)
    join pg_attribute a on a.attrelid = i.indrelid and a.attnum = k.attnum where i.indrelid = ('public.' || quote_ident(p_table))::regclass and i.indisprimary
$$;

-- The whole catalogue as text, for a prompt
create or replace function private.hub_catalogue() returns text language sql stable security definer set search_path = '' as $$
  select 'TABLES' || E'\n' || (select string_agg(t.name || ': ' || t.about
      || case when cardinality(t.ops) > 0 then ' [' || array_to_string(t.ops, ', ') || '; may set ' || array_to_string(t.cols, ', ') || ']' else '' end
      || E'\n  ' || (select string_agg(c.name || case when c.vals is not null then ' ' || c.vals when c.ref is not null and c.ref not in ('auth.users') then ' →' || regexp_replace(c.ref, '^public\.', '')
             when c.type = 'text' then '' else ' ' || replace(replace(replace(c.type, 'timestamp with time zone', 'time'), 'without time zone', ''), 'boolean', 'yes/no') end, ', ')
           from private.hub_cols(t.name) c), E'\n' order by t.name) from private.hub_tables t)
    || E'\n\nACTIONS THAT LOOK UP\n' || (select string_agg(a.name || '(' || replace(pg_get_function_identity_arguments(a.fn::regproc), ' without time zone', '') || '): ' || a.about, E'\n' order by a.name) from private.hub_actions a where a.looks)
    || E'\n\nACTIONS THAT CHANGE\n' || (select string_agg(a.name || '(' || replace(pg_get_function_arguments(a.fn::regproc), '::' || 'text', '') || '): ' || a.about, E'\n' order by a.name) from private.hub_actions a where not a.looks)
$$;

-- ---------------------------------------------------------------- look something up
create or replace function private.hub_read(p_user uuid, a jsonb) returns jsonb language plpgsql as $$
declare
  t text := a->>'table'; v_role text := pg_catalog.current_setting('role'); v_claims text := pg_catalog.current_setting('request.jwt.claims', true);
  v_cols text[]; v_have text[]; v_types jsonb; c text; w jsonb; op text; ty text; v_where text := ''; v_sql text; v_by text[]; v_order text := '';
  v_rows jsonb; v_total bigint; v_limit int := least(greatest(coalesce((a->>'limit')::int, 25), 1), 100); v_names jsonb; v_one boolean; v_cut boolean := false;
begin
  if not exists (select 1 from private.hub_tables h where h.name = t) then return pg_catalog.jsonb_build_object('error', 'There is no table ' || coalesce(t, '(none)') || '. Use one from the catalogue.'); end if;
  select array_agg(h.name), jsonb_object_agg(h.name, h.type) into v_have, v_types from private.hub_cols(t) h;
  v_cols := case when jsonb_typeof(a->'columns') = 'array' and jsonb_array_length(a->'columns') > 0 then array(select jsonb_array_elements_text(a->'columns')) else v_have end;
  v_by := case when jsonb_typeof(a->'group_by') = 'array' then array(select jsonb_array_elements_text(a->'group_by')) else '{}' end;
  foreach c in array v_cols || v_by || array_remove(array[a->>'order', a->>'sum'], null) loop
    if not c = any (v_have) and not (c = 'count' and cardinality(v_by) > 0) then return jsonb_build_object('error', t || ' has no column ' || c || '. It has: ' || array_to_string(v_have, ', ')); end if;
  end loop;
  for w in select * from jsonb_array_elements(case when jsonb_typeof(a->'where') = 'array' then a->'where' else '[]' end) loop
    c := w->>'column'; op := lower(coalesce(w->>'op', '=')); ty := v_types->>c;
    if ty is null then return jsonb_build_object('error', t || ' has no column ' || coalesce(c, '(none)') || '. It has: ' || array_to_string(v_have, ', ')); end if;
    v_where := v_where || ' and ' || case
      when op in ('=', '!=', '<', '<=', '>', '>=') and ty = 'timestamp with time zone' then format('x.%I %s private.hub_time(%L)', c, op, w->>'value')
      when op in ('=', '!=', '<', '<=', '>', '>=') then format('x.%I %s %L::%s', c, op, w->>'value', ty)
      when op = 'contains' then format('x.%I::text ilike %L', c, '%' || replace(replace(replace(coalesce(w->>'value', ''), '\', '\\'), '%', '\%'), '_', '\_') || '%')
      when op = 'in' and jsonb_typeof(w->'value') = 'array' then format('x.%I = any (%L::%s[])', c, array(select jsonb_array_elements_text(w->'value')), ty)
      when op = 'has' then format('%L = any (x.%I::text[])', w->>'value', c)
      when op = 'empty' then format('x.%I is null', c)
      when op = 'filled' then format('x.%I is not null', c) end;
    if v_where is null then return jsonb_build_object('error', 'I don''t know the comparison ' || op || '. Use =, !=, <, <=, >, >=, contains, in (a list), has, empty or filled.'); end if;
  end loop;
  begin
    perform private.hub_as(p_user);
    perform pg_catalog.set_config('timezone', private.hub_zone(), true);
    if cardinality(v_by) > 0 or a ? 'sum' and a->>'sum' is not null then
      v_sql := (select string_agg(format('x.%I', b), ', ') from unnest(v_by) b);
      execute format('select jsonb_agg(to_jsonb(r)) from (select %s count(*) as count%s from public.%I x where true%s%s order by %s limit 100) r',
        coalesce(v_sql || ',', ''), case when a->>'sum' is not null then format(', coalesce(sum(x.%I), 0) as sum', a->>'sum') else '' end, t, v_where,
        coalesce(' group by ' || v_sql, ''), case when v_sql is null then '1' else '"count" desc' end) into v_rows;
      v_total := jsonb_array_length(coalesce(v_rows, '[]'));
    else
      if a->>'order' is not null then v_order := format(' order by x.%I %s nulls last', a->>'order', case when (a->>'desc')::boolean then 'desc' else 'asc' end); end if;
      v_sql := (select string_agg(format('x.%I', b), ', ') from unnest(v_cols) b);
      execute format('select count(*) from public.%I x where true%s', t, v_where) into v_total;
      execute format('select jsonb_agg(to_jsonb(r)) from (select %s from public.%I x where true%s%s limit %s) r', v_sql, t, v_where, v_order, v_limit) into v_rows;
    end if;
    v_rows := coalesce(v_rows, '[]'); v_one := jsonb_array_length(v_rows) <= 2;
    -- Long texts are cut in lists, and empty columns are left out
    select coalesce(jsonb_agg((select coalesce(jsonb_object_agg(k.key, case when length(k.value #>> '{}') > (case when v_one then 6000 else 400 end) then to_jsonb(left(k.value #>> '{}', case when v_one then 6000 else 400 end) || '…') else k.value end), '{}')
             from jsonb_each(r.x) k where k.value <> 'null') order by r.n), '[]') into v_rows from jsonb_array_elements(v_rows) with ordinality r(x, n);
    while length(v_rows::text) > 24000 and jsonb_array_length(v_rows) > 1 loop
      v_cut := true; v_rows := (select jsonb_agg(r.x order by r.n) from jsonb_array_elements(v_rows) with ordinality r(x, n) where r.n <= greatest(1, jsonb_array_length(v_rows) * 2 / 3));
    end loop;
    v_names := private.hub_names(private.hub_ids(v_rows::text));
    perform pg_catalog.set_config('timezone', 'UTC', true);
    perform private.hub_back(v_role, v_claims);
  exception when others then
    return jsonb_build_object('error', left(sqlerrm, 400));
  end;
  return jsonb_build_object('total', v_total, 'rows', v_rows) || case when v_names <> '{}' then jsonb_build_object('names', v_names) else '{}' end
    || case when v_cut or v_total > jsonb_array_length(v_rows) then jsonb_build_object('note', 'Only ' || jsonb_array_length(v_rows) || ' of ' || v_total || ' are shown: filter more, ask for fewer columns, or count with group_by.') else '{}' end;
end $$;

-- ---------------------------------------------------------------- change rows
-- p_go false: only work out what it would do. {label, rows: [{key, before, after}], ask, after} or {error}
create or replace function private.hub_change(p_user uuid, a jsonb, p_go boolean) returns jsonb language plpgsql as $$
declare
  t text := a->>'table'; op text := a->>'op'; h private.hub_tables; v_vals jsonb := coalesce(nullif(a->'values', 'null'), '{}'); v_ids jsonb; k jsonb; v_key text[]; c text; ty text; bad text;
  v_role text := pg_catalog.current_setting('role'); v_claims text := pg_catalog.current_setting('request.jwt.claims', true); v_have text[];
  v_types jsonb; v_where text; v_before jsonb; v_after jsonb; v_rows jsonb := '[]'; v_names jsonb; v_label text; v_parts text[] := '{}'; v_part text; v_thing text; n int := 0;
begin
  select * into h from private.hub_tables x where x.name = t;
  if h.name is null then return jsonb_build_object('error', 'There is no table ' || coalesce(t, '(none)') || '. Use one from the catalogue.'); end if;
  if op is null or not op = any (h.ops) then
    return jsonb_build_object('error', case when cardinality(h.ops) = 0 then t || ' can''t be changed directly. Look for an action that does it; otherwise it has to be done in the portal.' else t || ' only allows: ' || array_to_string(h.ops, ', ') || '.' end);
  end if;
  select jsonb_object_agg(x.name, x.type), array_agg(x.name) into v_types, v_have from private.hub_cols(t) x;
  if op <> 'delete' then
    if jsonb_typeof(v_vals) <> 'object' or v_vals = '{}' then return jsonb_build_object('error', 'Say which values to set.'); end if;
    select string_agg(x, ', ') into bad from jsonb_object_keys(v_vals) x where not x = any (h.cols);
    if bad is not null then return jsonb_build_object('error', 'These can''t be set here: ' || bad || '. In ' || t || ' you may set: ' || array_to_string(h.cols, ', ')); end if;
  end if;
  v_key := private.hub_key_cols(t);
  v_ids := case when op = 'insert' then '[null]' when jsonb_typeof(a->'ids') = 'array' then a->'ids' else '[]' end;
  if jsonb_array_length(v_ids) = 0 then return jsonb_build_object('error', 'Say which rows: their ids.'); end if;
  if jsonb_array_length(v_ids) > 50 then return jsonb_build_object('error', 'At most 50 rows at a time.'); end if;
  begin
    -- Times without a zone are the community's
    for c in select x from jsonb_object_keys(v_vals) x where v_types->>x = 'timestamp with time zone' and v_vals->>x is not null loop
      v_vals := jsonb_set(v_vals, array[c], to_jsonb(private.hub_time(v_vals->>c)));
    end loop;
    perform private.hub_as(p_user);
    if op = 'insert' then
      -- Whose it is, where the table keeps that
      if 'created_by' = any (v_have) and not v_vals ? 'created_by' then v_vals := v_vals || jsonb_build_object('created_by', p_user); end if;
      if t = 'stay_events' then v_vals := v_vals || jsonb_build_object('by', p_user, 'kind', coalesce(v_vals->>'kind', 'note')); end if;
      if t = 'deliverables' then v_vals := jsonb_build_object('status', 'backlog') || v_vals || jsonb_build_object('source', 'agent'); end if;
      v_after := v_vals;
      if p_go then
        execute format('insert into public.%I as x (%s) select %s from jsonb_populate_record(null::public.%I, %L::jsonb) r returning to_jsonb(x)', t,
          (select string_agg(format('%I', x), ', ') from jsonb_object_keys(v_vals) x), (select string_agg(format('r.%I', x), ', ') from jsonb_object_keys(v_vals) x), t, v_vals) into v_after;
      end if;
      v_rows := jsonb_build_array(jsonb_build_object('key', (select jsonb_object_agg(x, v_after->x) from unnest(v_key) x), 'before', null, 'after', v_after));
    else
      for k in select * from jsonb_array_elements(v_ids) loop
        if jsonb_typeof(k) <> 'object' then
          if cardinality(v_key) <> 1 then raise exception 'A row of % is found by %: give those as an object', t, array_to_string(v_key, ' and '); end if;
          k := jsonb_build_object(v_key[1], k);
        end if;
        if exists (select 1 from unnest(v_key) x where k->>x is null) then raise exception 'A row of % is found by %', t, array_to_string(v_key, ' and '); end if;
        v_where := (select string_agg(format('x.%I = %L::%s', y, k->>y, coalesce(v_types->>y, 'text')), ' and ') from unnest(v_key) y);
        execute format('select to_jsonb(x) from (select %s from public.%I) x where %s', (select string_agg(format('%I', y), ', ') from unnest(v_have) y), t, v_where) into v_before;
        if v_before is null then raise exception 'I can''t find that row in % (%), or it isn''t yours to see', t, k; end if;
        if t = 'stays' and v_before->>'booking_id' is not null and v_vals ?| array['check_in', 'check_out', 'item_id'] then
          raise exception 'This stay has a bed booked: use stay_change_dates for its dates and stay_assign_bed for its bed'; end if;
        v_after := v_before || v_vals;
        if p_go then
          v_after := null;
          if op = 'update' then
            execute format('update public.%I x set %s from jsonb_populate_record(null::public.%I, %L::jsonb) r where %s returning %s', t,
              (select string_agg(format('%I = r.%I', y, y), ', ') from jsonb_object_keys(v_vals) y), t, v_vals, v_where, (select 'jsonb_build_object(' || string_agg(format('%L, x.%I', y, y), ', ') || ')' from jsonb_object_keys(v_vals) y)) into v_after;
            if v_after is not null then v_after := v_before || v_after; end if;
          else
            execute format('delete from public.%I x where %s returning ''{}''::jsonb', t, v_where) into v_after;
          end if;
          if v_after is null then raise exception 'The portal doesn''t let you % this in %', op, t; end if;
        end if;
        v_rows := v_rows || jsonb_build_object('key', (select jsonb_object_agg(x, k->x) from unnest(v_key) x), 'before', v_before, 'after', case when op = 'delete' then null else v_after end);
      end loop;
    end if;
    v_names := private.hub_names(private.hub_ids(v_rows::text));
    perform private.hub_back(v_role, v_claims);
  exception when others then
    return jsonb_build_object('error', left(sqlerrm, 400));
  end;
  -- In words, from the rows themselves
  for k in select * from jsonb_array_elements(v_rows) loop
    n := n + 1;
    v_before := coalesce(nullif(k->'before', 'null'), k->'after');
    v_thing := coalesce(v_names->>(v_before->>'id'), nullif(v_before->>'title', ''), nullif(v_before->>'name', ''), v_names->>(v_before->>'stay_id'), v_names->>(v_before->>'profile_id'), v_names->>(v_before->>'user_id'), v_names->>(v_before->>'person_id'),
                        v_before->>'whatsapp_name', v_before->>'room', left(v_before->>'body', 80), left(v_before->>'message', 80), '');
    v_part := case op when 'delete' then v_thing
      when 'insert' then (select string_agg(private.hub_word(x) || ' ' || private.hub_say(k->'after'->x, v_names), ', ') from jsonb_object_keys(v_vals) x where x not in ('created_by', 'source', 'by') and private.hub_say(k->'after'->x, v_names) <> 'empty')
      else v_thing || ': ' || coalesce((select string_agg(private.hub_word(x) || ' ' || private.hub_say(k->'before'->x, v_names) || ' to ' || private.hub_say(k->'after'->x, v_names), ', ') from jsonb_object_keys(v_vals) x where k->'before'->x is distinct from k->'after'->x), 'nothing new') end;
    if n <= 8 then v_parts := v_parts || v_part; end if;
  end loop;
  v_label := case op when 'insert' then 'add to ' when 'delete' then 'delete from ' else '' end || case when op = 'update' then '' else private.hub_word(t) || ': ' end || array_to_string(v_parts, '; ') || case when n > 8 then ' and ' || (n - 8) || ' more' else '' end;
  return jsonb_build_object('label', left(v_label, 1500), 'rows', v_rows, 'ask', op = any (h.ask) or jsonb_array_length(v_ids) > 5, 'after', h.after);
end $$;

-- ---------------------------------------------------------------- the portal's own functions
create or replace function private.hub_do(p_user uuid, a jsonb, p_go boolean) returns jsonb language plpgsql as $$
declare
  h private.hub_actions; v_args jsonb := coalesce(nullif(a->'args', 'null'), '{}'); v_role text := pg_catalog.current_setting('role'); v_claims text := pg_catalog.current_setting('request.jwt.claims', true);
  r record; v_list text[] := '{}'; v_known text[] := '{}'; v_out jsonb; v_names jsonb; v_label text; bad text; v_after text;
begin
  select * into h from private.hub_actions x where x.name = a->>'name';
  if h.name is null then return jsonb_build_object('error', 'There is no action ' || coalesce(a->>'name', '(none)') || '. Use one from the catalogue.'); end if;
  for r in select p.proargnames[i.n] as name, format_type(p.proargtypes[i.n - 1], null) as type, i.n > p.pronargs - p.pronargdefaults as optional
             from pg_catalog.pg_proc p cross join lateral generate_series(1, p.pronargs) i(n) where p.oid = h.fn::regproc loop
    v_known := v_known || r.name;
    if not v_args ? r.name or v_args->r.name = 'null' then
      if not r.optional then
        if v_args ? r.name then v_list := v_list || format('%I => null', r.name); continue; end if;
        return jsonb_build_object('error', h.name || ' needs ' || r.name || ' (' || r.type || ').'); end if;
      continue;
    end if;
    v_list := v_list || case when r.type in ('jsonb', 'json') then format('%I => %L::%s', r.name, v_args->r.name, r.type)
      when r.type like '%[]' then format('%I => %L::%s', r.name, array(select jsonb_array_elements_text(case when jsonb_typeof(v_args->r.name) = 'array' then v_args->r.name else jsonb_build_array(v_args->r.name) end)), r.type)
      when r.type = 'timestamp with time zone' then format('%I => private.hub_time(%L)', r.name, v_args->>r.name)
      else format('%I => %L::%s', r.name, v_args->>r.name, r.type) end;
  end loop;
  select string_agg(x, ', ') into bad from jsonb_object_keys(v_args) x where not x = any (v_known);
  if bad is not null then return jsonb_build_object('error', h.name || ' doesn''t take ' || bad || '. It takes: ' || coalesce(nullif(array_to_string(v_known, ', '), ''), 'nothing')); end if;
  begin
    perform private.hub_as(p_user);
    v_names := private.hub_names(private.hub_ids(v_args::text));
    if h.name = 'send_whatsapp' then perform private.hub_whatsapp_to(v_args->>'p_to'); v_names := v_names || coalesce(jsonb_build_object(v_args->>'p_to', private.hub_whatsapp_who(v_args->>'p_to')), '{}'); end if;
    if p_go or h.looks then
      execute format('select jsonb_agg(to_jsonb(r)) from (select * from %s(%s) limit 200) r', h.fn, array_to_string(v_list, ', ')) into v_out;
      if h.looks then v_names := private.hub_names(private.hub_ids(left(v_out::text, 60000))); end if;
    end if;
    perform private.hub_back(v_role, v_claims);
  exception when others then
    return jsonb_build_object('error', case when sqlstate = '23P01' then 'That bed or room is already booked on some of those nights.' else left(sqlerrm, 400) end);
  end;
  v_label := replace(h.name, '_', ' ') || coalesce(': ' || (select string_agg(private.hub_word(x) || ' ' || case when x = 'p_text' then '"' || (v_args->>x) || '"' else private.hub_say(v_args->x, v_names) end, ', ' order by array_position(v_known, x)) from jsonb_object_keys(v_args) x where v_args->x <> 'null'), '');
  if h.name = 'send_whatsapp' then v_label := 'send ' || (v_names->>(v_args->>'p_to')) || ' this WhatsApp: "' || (v_args->>'p_text') || '"'; end if;
  v_after := replace(replace(h.after, '{portal}', coalesce((select rtrim(portal_url, '/') from public.whatsapp_ai_settings limit 1), 'https://portal.protopia.community')), '{p_stay}', coalesce(v_args->>'p_stay', ''));
  if h.looks then
    v_out := coalesce(v_out, '[]');
    return jsonb_build_object('looks', true, 'result', case when length(v_out::text) > 24000 then to_jsonb(left(v_out::text, 24000) || '… (cut: too long)') else v_out end) || case when v_names <> '{}' then jsonb_build_object('names', v_names) else '{}' end;
  end if;
  return jsonb_build_object('label', left(v_label, 1500), 'ask', h.ask, 'after', v_after, 'result', case when length(v_out::text) < 4000 then v_out end, 'rows', '[]'::jsonb);
end $$;

-- ---------------------------------------------------------------- actions the portal had no function for
create or replace function private.hub_whatsapp_to(p_to text) returns text language plpgsql stable security definer set search_path = '' as $$
declare v text;
begin
  if not coalesce((select public.is_admin()), false) then raise exception 'Only admins send WhatsApp messages from here'; end if;
  if p_to ~ '^[0-9a-f]{8}-[0-9a-f-]{27}$' then
    v := coalesce((select phone from public.whatsapp_team_people where user_id = p_to::uuid), (select phone from public.profile_contacts where profile_id = p_to::uuid), (select phone from public.stay_contacts where person_id = p_to::uuid),
      (select c.phone from public.stay_people p join public.stay_contacts c on c.person_id = p.id where p.profile_id = p_to::uuid and c.phone is not null order by p.created_at desc limit 1));
    if v is null then raise exception 'I have no phone number for them'; end if;
  else v := p_to; end if;
  v := regexp_replace(coalesce(v, ''), '\D', '', 'g');
  if v !~ '^\d{7,16}$' then raise exception 'That isn''t a phone number with its country code'; end if;
  if not exists (select 1 from public.whatsapp_messages m where regexp_replace(m.contact_phone, '\D', '', 'g') = v and m.direction = 'inbound' and coalesce(m.message_type, '') <> 'reaction'
                  and coalesce(m.provider_timestamp, m.created_at) > now() - interval '24 hours') then
    raise exception 'It''s more than 24 hours since they wrote to us, so WhatsApp only allows an approved template. Send it from the Inbox in the portal';
  end if;
  return v;
end $$;
create or replace function private.hub_whatsapp_who(p_to text) returns text language sql stable security definer set search_path = '' as $$
  select coalesce((select btrim(concat_ws(' ', first_name, last_name)) from public.user_profiles where id::text = p_to), (select btrim(concat_ws(' ', first_name, last_name)) from public.stay_people where id::text = p_to),
    (select coalesce(name_by_team, whatsapp_name) from public.whatsapp_contacts where phone = regexp_replace(p_to, '\D', '', 'g')), 'the number') || ' (+' || private.hub_whatsapp_to(p_to) || ')'
   where coalesce((select public.is_admin()), false)
$$;
create or replace function private.hub_send_whatsapp(p_to text, p_text text) returns text language plpgsql security definer set search_path = '' as $$
declare v text := private.hub_whatsapp_to(p_to);
begin
  if coalesce(btrim(p_text), '') = '' or length(p_text) > 4096 then raise exception 'A message is 1 to 4,096 characters'; end if;
  insert into public.whatsapp_messages (direction, status, source, contact_phone, client_ref, message_type, body) values ('outbound', 'queued', 'portal', v, gen_random_uuid()::text, 'text', btrim(p_text));
  return 'on its way';
end $$;
create or replace function private.hub_payment_received(p_stay uuid, p_amount numeric, p_method text) returns text language plpgsql set search_path = '' as $$
declare v_id uuid; s public.stays;
begin
  if coalesce(p_amount, 0) <= 0 then raise exception 'How much was paid?'; end if;
  insert into public.stay_payments (stay_id, kind, source, method, amount, currency)
  select x.id, case when exists (select 1 from public.stay_payments y where y.stay_id = x.id and y.checked_at is not null) then 'balance' else 'deposit' end, 'manual', p_method, p_amount, x.currency from public.stays x where x.id = p_stay returning id into v_id;
  if v_id is null then raise exception 'No such stay'; end if;
  s := public.stay_payment_check(v_id);
  return s.ref || ' is now ' || replace(s.stage, '_', ' ');
end $$;
create or replace function private.hub_inbox(p_days int default 7, p_search text default null) returns table(channel text, at timestamptz, direction text, who text, subject text, body text, status text) language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce((select public.is_admin()), false) then raise exception 'Only admins read the inbox'; end if;
  -- Instagram is only there once its inbox is set up
  return query execute 'select x.* from (
      select ''email''::text, e.created_at, e.direction::text, coalesce(e.contact_name || '' '', '''') || ''<'' || e.contact_email || ''>'', e.subject::text, left(e.body_text, 500), e.status::text from public.email_messages e'
    || case when to_regclass('public.instagram_messages') is null then '' else '
      union all select ''instagram'', i.created_at, i.direction::text, coalesce(c.name, c.username, i.contact_ig_id), null, left(i.body, 500), i.status::text from public.instagram_messages i left join public.instagram_contacts c on c.ig_id = i.contact_ig_id' end
    || ') x(c, a, d, w, s, b, st) where x.a > now() - make_interval(days => $1) and ($2 is null or concat_ws('' '', x.w, x.s, x.b) ilike ''%'' || $2 || ''%'') order by x.a desc limit 40' using least(greatest(p_days, 1), 90), p_search;
end $$;

-- ---------------------------------------------------------------- the root
create or replace function public.hub_call(p_user uuid, p_surface text, p_tool text, p_args jsonb default '{}', p_message uuid default null) returns jsonb language plpgsql as $$
declare v jsonb; c public.hub_calls; r jsonb; v_ref text; v_role text := pg_catalog.current_setting('role'); v_claims text := pg_catalog.current_setting('request.jwt.claims', true); v_sql text; v_left int := 0; v_n int; k text; v_set jsonb;
begin
  if not exists (select 1 from public.user_profiles u where u.id = p_user and u.approved) then return jsonb_build_object('error', 'This person isn''t in the portal.'); end if;
  if p_tool = 'catalogue' then
    return (select jsonb_build_object('person', btrim(concat_ws(' ', u.first_name, u.last_name)), 'person_id', u.id, 'role', u.role, 'today', (now() at time zone private.hub_zone())::date, 'text', private.hub_catalogue(),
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
    if (select count(*) from public.hub_calls x where x.user_id = p_user and x.created_at > now() - interval '1 day') >= 300 then return jsonb_build_object('error', 'That is a lot of changes for one day. Please do the rest in the portal.'); end if;
    if not (v->>'ask')::boolean then
      v := case when p_tool = 'do' then private.hub_do(p_user, p_args, true) else private.hub_change(p_user, p_args, true) end;
    end if;
    insert into public.hub_calls (user_id, surface, message_id, ref, tool, args, label, status, rows, result, error, decided_at)
    values (p_user, p_surface, p_message, case when v ? 'error' then null else v_ref end, p_tool, p_args, coalesce(v->>'label', left(p_args::text, 300)), case when v ? 'error' then 'failed' when (v->>'ask')::boolean then 'pending' else 'done' end,
            case when (v->>'ask')::boolean then '[]' else coalesce(v->'rows', '[]') end, v->'result', v->>'error', case when not coalesce((v->>'ask')::boolean, false) then now() end) returning * into c;
    if c.status = 'failed' then return jsonb_build_object('error', c.error); end if;
    return jsonb_strip_nulls(jsonb_build_object('status', case when c.status = 'pending' then 'waits for their yes' else 'done' end, 'id', c.id, 'label', c.label, 'after', case when c.status = 'done' then v->>'after' end, 'result', v->'result', 'new_id', case when c.args->>'op' = 'insert' then c.rows->0->'key'->'id' end));
  end if;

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

-- What a WhatsApp message from a team number can say yes to or take back
create or replace function public.whatsapp_hub_context(p_phone text) returns jsonb language sql stable security definer set search_path = '' as $$
  with p as (select * from public.whatsapp_team_people where phone = regexp_replace(coalesce(p_phone, ''), '\D', '', 'g') and anything),
    l as (select h.* from public.hub_calls h, p where h.user_id = p.user_id and h.surface = 'whatsapp' and h.status = 'done' and h.created_at > now() - interval '2 days'),
    n as (select coalesce(message_id::text, id::text) as m, decided_at from l order by decided_at desc limit 1),
    o as (select x.message_id::text as m, x.created_at from public.whatsapp_captures x, p where x.user_id = p.user_id and x.status = 'saved' order by x.created_at desc limit 1)
  select jsonb_build_object('user_id', p.user_id,
    'waiting', coalesce((select jsonb_agg(jsonb_build_object('id', 'hub:' || h.id, 'text', h.label) order by h.created_at) from public.hub_calls h where h.user_id = p.user_id and h.surface = 'whatsapp' and h.status = 'pending' and h.created_at > now() - interval '1 day'), '[]'),
    'last', coalesce((select jsonb_agg(jsonb_build_object('id', 'hub:' || l.id, 'text', l.label) order by l.created_at) from l, n where coalesce(l.message_id::text, l.id::text) = n.m and (not exists (select 1 from o) or n.decided_at > (select created_at from o) or n.m = (select m from o))), '[]'),
    -- Their last message changed things here and not there: "undo" means these
    'only_these', exists (select 1 from n) and exists (select 1 from o) and (select n.decided_at > o.created_at and n.m <> o.m from n, o)) from p
$$;

-- ---------------------------------------------------------------- keys for Claude and other AI apps (/api/mcp)
create or replace function public.hub_key_make(p_label text) returns text language plpgsql security definer set search_path = '' as $$
declare v text := 'prot_' || replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  if not coalesce((select public.is_admin()), false) then raise exception 'Only admins can connect an AI app' using errcode = '42501'; end if;
  if (select count(*) from private.hub_keys where user_id = (select auth.uid()) and stopped_at is null) >= 10 then raise exception 'Stop a key you don''t use first' using errcode = 'P0001'; end if;
  insert into private.hub_keys (user_id, hash, label) values ((select auth.uid()), encode(sha256(v::bytea), 'hex'), coalesce(nullif(left(btrim(p_label), 60), ''), 'AI app'));
  return v;
end $$;
create or replace function public.hub_key_list() returns table(id uuid, label text, created_at timestamptz, used_at timestamptz) language sql stable security definer set search_path = '' as $$
  select k.id, k.label, k.created_at, k.used_at from private.hub_keys k where k.user_id = (select auth.uid()) and k.stopped_at is null order by k.created_at
$$;
create or replace function public.hub_key_stop(p_id uuid) returns void language sql security definer set search_path = '' as $$
  update private.hub_keys set stopped_at = now() where id = p_id and user_id = (select auth.uid()) and stopped_at is null
$$;
-- Whose key this is; only while they are still an admin
create or replace function public.hub_key_user(p_key text) returns uuid language plpgsql security definer set search_path = '' as $$
declare k private.hub_keys;
begin
  select x.* into k from private.hub_keys x join public.user_profiles u on u.id = x.user_id where x.hash = encode(sha256(coalesce(p_key, '')::bytea), 'hex') and x.stopped_at is null and u.role = 'admin' and u.approved;
  if k.id is null then return null; end if;
  if k.used_at is null or k.used_at < now() - interval '5 minutes' then update private.hub_keys set used_at = now() where id = k.id; end if;
  return k.user_id;
end $$;

-- ---------------------------------------------------------------- who may call what
do $$ declare f regprocedure; begin
  for f in select p.oid::regprocedure from pg_proc p where (p.pronamespace = 'private'::regnamespace and p.proname like 'hub\_%') or (p.pronamespace = 'public'::regnamespace and (p.proname like 'hub\_%' or p.proname = 'whatsapp_hub_context')) loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
-- Used while acting as the person; each checks who that is
grant execute on function private.hub_names(uuid[]), private.hub_ids(text), private.hub_time(text), private.hub_zone(), private.hub_back(text, text),
  private.hub_whatsapp_to(text), private.hub_whatsapp_who(text), private.hub_send_whatsapp(text, text), private.hub_payment_received(uuid, numeric, text), private.hub_inbox(int, text) to authenticated;
grant execute on function public.hub_key_make(text), public.hub_key_list(), public.hub_key_stop(uuid) to authenticated;
commit;
