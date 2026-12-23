-- Live updates (Roux, 23 Dec 2026: "use real-time subscriptions where it makes sense").
-- When rows of a table the portal shows change, the database says so on the private Realtime channel "portal": the
-- table's name and nothing else, never what changed, so nobody learns anything the row rules (RLS) keep from them. Each
-- open page then reads itself again with the person's own session (web/src/core/components/LiveRefresh.tsx).
-- One message per statement, however many rows; none when no row changed; sent only if the change is saved. A failed
-- message never stops the change. Safe to run again.

create schema if not exists private;

create or replace function private.portal_changed() returns trigger
language plpgsql security definer set search_path = '' as $$
declare touched boolean;
begin
  if tg_op = 'DELETE' then select exists (select 1 from old_rows) into touched;
  else select exists (select 1 from new_rows) into touched; end if;
  if touched then
    perform realtime.send(jsonb_build_object('table', tg_table_name), 'changed', 'portal', true);
  end if;
  return null;
exception when others then
  return null;
end $$;
revoke all on function private.portal_changed() from public, anon, authenticated;

-- Adds a table of the public schema to the channel; a table that isn't there is skipped. A new feature's migration calls
-- it for its own tables: select private.watch_for_portal('my_table');
create or replace function private.watch_for_portal(p_table text) returns boolean
language plpgsql set search_path = '' as $$
declare t regclass := to_regclass(format('public.%I', p_table));
begin
  if t is null or not exists (select 1 from pg_catalog.pg_class where oid = t and relkind = 'r') then return false; end if;
  execute format('drop trigger if exists portal_changed_ins on %s', t);
  execute format('drop trigger if exists portal_changed_upd on %s', t);
  execute format('drop trigger if exists portal_changed_del on %s', t);
  execute format('create trigger portal_changed_ins after insert on %s referencing new table as new_rows for each statement execute function private.portal_changed()', t);
  execute format('create trigger portal_changed_upd after update on %s referencing new table as new_rows for each statement execute function private.portal_changed()', t);
  execute format('create trigger portal_changed_del after delete on %s referencing old table as old_rows for each statement execute function private.portal_changed()', t);
  return true;
end $$;
revoke all on function private.watch_for_portal(text) from public, anon, authenticated;

-- What the pages show. Left out: logs, settings of the WhatsApp engine, private links and calendar_feeds (its last-synced
-- time is written when someone opens the calendar)
select t as table_name, private.watch_for_portal(t) as live from unnest(array[
  'deliverables', 'projects', 'project_updates', 'project_subscriptions', 'deliverable_subscriptions', 'initiatives',
  'collaboration_agreements', 'agent_suggestions', 'meeting_transcripts', 'meeting_action_links',
  'events', 'event_rsvps', 'event_comments', 'year_items', 'year_interest',
  'proposals', 'proposal_votes', 'proposal_comments',
  'circles', 'circle_join_requests', 'org_units', 'org_unit_members', 'core_roles', 'core_role_people',
  'user_profiles', 'user_bio', 'user_offers', 'user_requests', 'presence', 'applications', 'bug_reports',
  'places', 'booking_items', 'bookings', 'community_settings', 'community_values', 'blueprints', 'playbook_pages',
  'stays', 'stay_people', 'stay_staff', 'stay_contacts', 'stay_payments', 'stay_charges', 'stay_incoming_payments', 'stay_events',
  'schedule_duties', 'schedule_people', 'schedule_slots', 'schedule_weeks', 'schedule_days_off', 'schedule_regulars',
  'schedule_settings', 'schedule_type_rules',
  'laundry_requests', 'laundry_settings',
  'whatsapp_messages', 'whatsapp_contacts', 'whatsapp_contact_labels', 'whatsapp_ai_questions', 'email_messages', 'instagram_messages', 'instagram_contacts'
]) as t order by live, t;

-- Signed-in people may listen to this channel; nobody may send on it (only the database does)
drop policy if exists "portal: signed in people hear changes" on realtime.messages;
create policy "portal: signed in people hear changes" on realtime.messages for select to authenticated
  using (realtime.messages.extension = 'broadcast' and (select realtime.topic()) = 'portal');
