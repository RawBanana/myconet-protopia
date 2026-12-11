-- Protopia: laundry requests and their ledger (the Laundry tab, /laundry). Not applied yet: needs Roux's OK.
--
-- Roux, 11 Dec 2026: someone says "I have laundry" on the portal, or on WhatsApp with their room; it is taken off-site,
-- washed and weighed; the laundry person sends "room 4 3.2kg" to the business number; the request gets its weight and
-- price ($5 a kilo), the room is told on WhatsApp ("on its way, it costs X, pay with this link"), and once paid it is
-- marked done. The tab is the ledger: open, owed (weighed, not paid) and paid.
--
--   - laundry_settings: one row. Price per kilo, currency, the laundry person's number(s), the payment link (empty
--     until there is one), the approved template for "on its way" when the room's 24-hour window has closed, and the
--     switch for the WhatsApp side (off until an admin turns it on: nothing is read or sent on WhatsApp before).
--   - laundry_requests: one row per bag. The price per kilo is copied when it is weighed, so a later price change
--     never rewrites the ledger.
-- The portal's server reads and writes both with the service role after checking who's asking; a person may also
-- read their own requests, admins everything. WhatsApp messages reach it through the automatic-reply runner
-- (POST /api/whatsapp/rules/run, instance/migrations/20270125900000_protopia_whatsapp_rules.sql), which hands
-- laundry messages to web/src/modules/laundry/whatsapp.ts before the rules. Safe to run again.

create table if not exists public.laundry_settings (
  id boolean primary key default true check (id),
  price_per_kg numeric(10, 2) not null default 5 check (price_per_kg >= 0),
  currency text not null default 'USD',
  -- The number(s) the laundry person writes from, digits only with country code (e.g. 50688887777)
  staff_phones text[] not null default '{}',
  -- Empty: the message says a payment link will follow
  payment_link text not null default '',
  -- For "on its way" when more than 24 hours have passed since the room last wrote: an approved template whose
  -- {{1}} room, {{2}} weight in kg, {{3}} amount, {{4}} payment link
  ready_template_name text,
  ready_template_language text not null default 'en',
  -- Read laundry messages on WhatsApp and send the acknowledgments and "on its way" messages
  whatsapp_on boolean not null default false,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null
);
insert into public.laundry_settings (id) values (true) on conflict (id) do nothing;

create table if not exists public.laundry_requests (
  id uuid primary key default gen_random_uuid(),
  -- As the person wrote it ("Private Room 4"), and as it is matched ("4"): web/src/modules/laundry/parse.ts roomKey()
  room text not null check (length(room) between 1 and 80),
  room_key text not null,
  profile_id uuid references auth.users(id) on delete set null,
  contact_phone text,
  contact_name text,
  source text not null default 'portal' check (source in ('portal', 'whatsapp', 'staff', 'admin')),
  note text check (note is null or length(note) <= 500),
  -- requested: waiting to be weighed; owed: weighed, not paid; paid: done; cancelled
  status text not null default 'requested' check (status in ('requested', 'owed', 'paid', 'cancelled')),
  weight_kg numeric(6, 2) check (weight_kg is null or weight_kg > 0),
  price_per_kg numeric(10, 2),
  amount numeric(10, 2),
  currency text not null default 'USD',
  request_message_id uuid references public.whatsapp_messages(id) on delete set null,
  weighed_message_id uuid references public.whatsapp_messages(id) on delete set null,
  requested_at timestamptz not null default now(),
  weighed_at timestamptz,
  -- The "on its way" message: when it went, or why it didn't
  notified_at timestamptz,
  notify_error text,
  paid_at timestamptz,
  paid_note text,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null
);
create index if not exists laundry_requests_open on public.laundry_requests (room_key, requested_at) where status = 'requested';
create index if not exists laundry_requests_profile on public.laundry_requests (profile_id, requested_at desc);
create index if not exists laundry_requests_status on public.laundry_requests (status, requested_at desc);

alter table public.laundry_settings enable row level security;
alter table public.laundry_requests enable row level security;

drop policy if exists "admins manage laundry settings" on public.laundry_settings;
create policy "admins manage laundry settings" on public.laundry_settings
  for all to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists "admins manage laundry" on public.laundry_requests;
create policy "admins manage laundry" on public.laundry_requests
  for all to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists "people read their own laundry" on public.laundry_requests;
create policy "people read their own laundry" on public.laundry_requests
  for select to authenticated using (profile_id = (select auth.uid()));

revoke all on public.laundry_settings, public.laundry_requests from anon;
