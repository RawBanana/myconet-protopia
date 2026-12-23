-- Protopia: Instagram DMs in Admin › Inbox, beside WhatsApp, email and booking requests (Roux, 21 Dec 2026: "check the
-- Instagram messages and put them into the system as leads"; through Meta directly, not Postiz, which has no DMs).
-- NOT applied yet: Roux applies it.
--
-- Meta calls POST /api/instagram/webhook (signed with the app secret) for each DM to Protopia's Instagram professional
-- account, and for each reply the team sends from the Instagram app (an "echo"). The portal saves both here; replies
-- from the Inbox go out through the Instagram API and are saved too. Someone new becomes a lead: a stay at stage 'lead'
-- (source_channel 'instagram'), linked from their contact row. Admins only: the portal's server reads and writes with
-- the service role after checking the person is an admin.

create table if not exists public.instagram_contacts (
  -- Their Instagram-scoped id (IGSID), as Meta sends it
  ig_id          text primary key check (ig_id ~ '^[0-9]{3,40}$'),
  username       text check (length(username) <= 100),
  name           text check (length(name) <= 200),
  -- The lead made for them (or the stay they turned into)
  stay_id        uuid references public.stays(id) on delete set null,
  first_seen_at  timestamptz not null default now(),
  last_seen_at   timestamptz not null default now()
);

create table if not exists public.instagram_messages (
  id             uuid primary key default gen_random_uuid(),
  direction      text not null check (direction in ('inbound', 'outbound')),
  -- inbound: 'instagram'; outbound: 'portal' (the Inbox), 'phone_app' (the Instagram app), later 'ai'
  source         text not null default 'instagram' check (source in ('instagram', 'portal', 'phone_app', 'ai')),
  -- Meta's message id: a delivery Meta repeats, or the echo of a reply sent from the Inbox, saves one row
  ig_message_id  text unique check (length(ig_message_id) <= 300),
  contact_ig_id  text not null references public.instagram_contacts(ig_id) on delete cascade,
  body           text check (length(body) <= 4000),
  -- [{ type, url }] as Meta sends them (the links expire after a while)
  attachments    jsonb not null default '[]' check (jsonb_typeof(attachments) = 'array'),
  deleted        boolean not null default false,
  status         text not null default 'received' check (status in ('received', 'sending', 'sent', 'failed')),
  error          text check (length(error) <= 1000),
  client_ref     uuid unique,
  sent_by        uuid references auth.users(id) on delete set null,
  sent_at        timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index if not exists instagram_messages_contact on public.instagram_messages (contact_ig_id, created_at desc);
create index if not exists instagram_messages_updated on public.instagram_messages (updated_at desc);

create or replace function private.instagram_messages_touch()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
drop trigger if exists instagram_messages_touch on public.instagram_messages;
create trigger instagram_messages_touch before update on public.instagram_messages
  for each row execute function private.instagram_messages_touch();

alter table public.instagram_contacts enable row level security;
alter table public.instagram_messages enable row level security;
-- No policies: only the service role (the portal's server, the webhook) reads or writes
revoke all on public.instagram_contacts, public.instagram_messages from anon, authenticated;
grant all on public.instagram_contacts, public.instagram_messages to service_role;
