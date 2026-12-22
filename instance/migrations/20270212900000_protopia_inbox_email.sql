-- Protopia: emails to info@protopia.community in Admin › Inbox, beside WhatsApp and portal booking requests
-- (Roux, 14 and 21 Dec 2026). NOT applied yet: Roux applies it.
--
-- How mail gets here: Gmail (Google Workspace) forwards info@ to the community's Resend receiving address; Resend
-- calls POST /api/email/inbound (signed), and the portal fetches the whole email from Resend's API and saves it here.
-- Replies are sent from the portal through Gmail's SMTP as info@, so they also sit in Gmail's Sent folder and the
-- guest sees one normal thread. One row per email, both ways; a conversation is everything with one contact_email.
-- Admins only: the portal's server reads and writes with the service role after checking the person is an admin.

create table if not exists public.email_messages (
  id               uuid primary key default gen_random_uuid(),
  direction        text not null check (direction in ('inbound', 'outbound')),
  -- inbound: 'email'; outbound: 'portal' (a person on the team), later 'ai'
  source           text not null default 'email' check (source in ('email', 'portal', 'ai')),
  -- Resend's id for a received email: a webhook delivered twice saves one row
  provider_id      text unique check (length(provider_id) <= 100),
  -- The RFC Message-ID, In-Reply-To and References, so replies thread in the guest's mail app
  message_id       text check (length(message_id) <= 998),
  in_reply_to      text check (length(in_reply_to) <= 998),
  "references"     text check (length("references") <= 8000),
  -- The other person (lower case): who wrote in, or who we wrote to
  contact_email    text not null check (contact_email = lower(contact_email) and contact_email ~ '^[^\s@]+@[^\s@]+$'),
  contact_name     text check (length(contact_name) <= 200),
  -- Our address the email went to (or came from)
  mailbox          text not null check (mailbox = lower(mailbox)),
  cc               text[] not null default '{}',
  subject          text check (length(subject) <= 998),
  body_text        text check (length(body_text) <= 200000),
  body_html        text check (length(body_html) <= 1000000),
  -- [{ id, filename, content_type, size }] from Resend; files are fetched from Resend when opened
  attachments      jsonb not null default '[]' check (jsonb_typeof(attachments) = 'array'),
  -- SPF, DKIM and DMARC as Resend saw them, so a spoofed sender can be flagged
  authentication   jsonb check (authentication is null or jsonb_typeof(authentication) = 'object'),
  status           text not null default 'received' check (status in ('received', 'sending', 'sent', 'failed')),
  error            text check (length(error) <= 1000),
  -- The page makes one per reply, so a retry never sends twice
  client_ref       uuid unique,
  sent_by          uuid references auth.users(id) on delete set null,
  -- When the email was written (its Date header) or sent
  sent_at          timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index if not exists email_messages_contact on public.email_messages (contact_email, created_at desc);
create index if not exists email_messages_updated on public.email_messages (updated_at desc);
create index if not exists email_messages_message_id on public.email_messages (message_id);

create or replace function private.email_messages_touch()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
drop trigger if exists email_messages_touch on public.email_messages;
create trigger email_messages_touch before update on public.email_messages
  for each row execute function private.email_messages_touch();

alter table public.email_messages enable row level security;
-- No policies: only the service role (the portal's server, the webhook) reads or writes
revoke all on public.email_messages from anon, authenticated;
grant all on public.email_messages to service_role;
