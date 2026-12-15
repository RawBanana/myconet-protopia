-- Protopia: everyone who messages the WhatsApp number is saved as a contact, with labels (lists). Applied 15 Dec 2026 (Roux's OK).
--
-- One row per phone number (digits only, as WhatsApp gives it: 447432648873). A new message adds the contact or
-- updates its last-seen time and count; the name WhatsApp sends fills the name until an admin types one. Labels are
-- free text from a shared list (whatsapp_contact_labels) so the team can make "Nomad lead", "Host", "Press"…; the
-- AI adds one for what the person asked about (Stay, Volunteer, Apprentice, Event, Partnership, Guest) and never
-- removes any. Portal applicants are matched by phone when the page reads (stay_contacts.phone), not stored here.
-- Admins only; the website (service role) writes through the triggers.

create table if not exists public.whatsapp_contact_labels (
  name       text primary key check (length(trim(name)) between 1 and 40),
  color      text check (color ~ '^#[0-9a-fA-F]{6}$'),
  -- false for the ones the AI adds, so the page can show which came from it
  by_team    boolean not null default true,
  created_at timestamptz not null default now()
);

insert into public.whatsapp_contact_labels (name, by_team) values
  ('Stay', false), ('Volunteer', false), ('Apprentice', false), ('Event', false), ('Partnership', false), ('Guest', false)
on conflict (name) do nothing;

create table if not exists public.whatsapp_contacts (
  phone          text primary key check (phone ~ '^[0-9]{6,16}$'),
  -- What WhatsApp sends as their profile name; name_by_team wins once an admin types one
  whatsapp_name  text check (length(whatsapp_name) <= 200),
  name_by_team   text check (length(name_by_team) <= 200),
  labels         text[] not null default '{}',
  note           text check (length(note) <= 2000),
  first_seen_at  timestamptz not null default now(),
  last_seen_at   timestamptz not null default now(),
  messages_in    integer not null default 0,
  updated_at     timestamptz not null default now(),
  updated_by     uuid references auth.users(id) on delete set null
);
create index if not exists whatsapp_contacts_labels on public.whatsapp_contacts using gin (labels);
create index if not exists whatsapp_contacts_last_seen on public.whatsapp_contacts (last_seen_at desc);

alter table public.whatsapp_contact_labels enable row level security;
alter table public.whatsapp_contacts enable row level security;

drop policy if exists "admins manage whatsapp contact labels" on public.whatsapp_contact_labels;
create policy "admins manage whatsapp contact labels" on public.whatsapp_contact_labels
  for all to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists "admins manage whatsapp contacts" on public.whatsapp_contacts;
create policy "admins manage whatsapp contacts" on public.whatsapp_contacts
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

revoke all on public.whatsapp_contact_labels, public.whatsapp_contacts from anon;
grant all on public.whatsapp_contact_labels, public.whatsapp_contacts to service_role;

-- Each inbound message (not a reaction) adds or refreshes the contact. Never stops the webhook's insert.
create or replace function private.whatsapp_contact_seen()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_phone text := regexp_replace(coalesce(new.contact_phone, ''), '[^0-9]', '', 'g');
begin
  if v_phone ~ '^[0-9]{6,16}$'
     and new.direction in ('inbound', 'incoming', 'in', 'received')
     and coalesce(new.message_type, '') <> 'reaction' then
    begin
      insert into public.whatsapp_contacts as c (phone, whatsapp_name, first_seen_at, last_seen_at, messages_in)
      values (v_phone, nullif(trim(new.contact_name), ''), now(), now(), 1)
      on conflict (phone) do update set
        whatsapp_name = coalesce(nullif(trim(excluded.whatsapp_name), ''), c.whatsapp_name),
        last_seen_at  = now(),
        messages_in   = c.messages_in + 1;
    exception when others then
      raise warning 'whatsapp contacts: %', sqlerrm;
    end;
  end if;
  return new;
end;
$$;
revoke all on function private.whatsapp_contact_seen() from public, anon, authenticated;

drop trigger if exists whatsapp_contact_seen on public.whatsapp_messages;
create trigger whatsapp_contact_seen after insert on public.whatsapp_messages
  for each row execute function private.whatsapp_contact_seen();

-- When the AI works out what someone wants, the matching label is added (never removed)
create or replace function private.whatsapp_contact_ai_label()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_phone text := regexp_replace(coalesce(new.contact_phone, ''), '[^0-9]', '', 'g');
  v_label text := case new.intent
    when 'booking' then 'Stay'
    when 'volunteer' then 'Volunteer'
    when 'apprentice' then 'Apprentice'
    when 'event' then 'Event'
    when 'partnership' then 'Partnership'
    when 'current_guest' then 'Guest'
    when 'laundry' then 'Guest'
    else null end;
begin
  if v_label is not null and v_phone ~ '^[0-9]{6,16}$'
     and (tg_op = 'INSERT' or new.intent is distinct from old.intent) then
    begin
      insert into public.whatsapp_contacts as c (phone, labels) values (v_phone, array[v_label])
      on conflict (phone) do update set labels = c.labels || array[v_label]
        where not (v_label = any (c.labels));
    exception when others then
      raise warning 'whatsapp contact label: %', sqlerrm;
    end;
  end if;
  return new;
end;
$$;
revoke all on function private.whatsapp_contact_ai_label() from public, anon, authenticated;

drop trigger if exists whatsapp_contact_ai_label on public.whatsapp_ai_conversations;
create trigger whatsapp_contact_ai_label after insert or update of intent on public.whatsapp_ai_conversations
  for each row execute function private.whatsapp_contact_ai_label();

-- Everyone who has written before today
insert into public.whatsapp_contacts (phone, whatsapp_name, first_seen_at, last_seen_at, messages_in)
select p.phone,
       (array_agg(nullif(trim(m.contact_name), '') order by m.created_at desc) filter (where nullif(trim(m.contact_name), '') is not null))[1],
       min(m.created_at), max(m.created_at),
       count(*) filter (where m.direction in ('inbound', 'incoming', 'in', 'received') and coalesce(m.message_type, '') <> 'reaction')
from public.whatsapp_messages m
cross join lateral (select regexp_replace(coalesce(m.contact_phone, ''), '[^0-9]', '', 'g') as phone) p
where p.phone ~ '^[0-9]{6,16}$'
group by p.phone
on conflict (phone) do nothing;

update public.whatsapp_contacts c set labels = array[l.label]
from (
  select regexp_replace(contact_phone, '[^0-9]', '', 'g') as phone,
         case intent when 'booking' then 'Stay' when 'volunteer' then 'Volunteer' when 'apprentice' then 'Apprentice'
           when 'event' then 'Event' when 'partnership' then 'Partnership' when 'current_guest' then 'Guest'
           when 'laundry' then 'Guest' end as label
  from public.whatsapp_ai_conversations
) l
where l.phone = c.phone and l.label is not null and c.labels = '{}';
