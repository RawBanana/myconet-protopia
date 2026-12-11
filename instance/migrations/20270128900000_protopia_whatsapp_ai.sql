-- Protopia: the WhatsApp AI assistant (Admin › WhatsApp › AI assistant). NOT applied yet: needs Roux's OK.
--
-- The Lovable site's dispatcher runs the assistant on each new inbound message (after test mode and laundry, before the
-- automatic-reply rules) with Claude; the brain is web/src/modules/whatsapp/ai/engine.ts. The Claude API key is a secret
-- on the Lovable site (ANTHROPIC_API_KEY), never in this database. This adds:
--   - whatsapp_ai_settings: one row. On/off (starts OFF), the model, what the assistant knows, the booking link's
--     rooms, who hears about each kind of hand-off, the daily reply limit and the pause after a person replies.
--   - whatsapp_ai_conversations: one row per number: where it is in the funnel (stage), what they want (intent), what
--     we know (slots), and whether the AI or the team has it (status).
--   - whatsapp_ai_runs: what the assistant did with each message, one row per message (message_id is unique, so a
--     message is never answered twice), with the model's token use and anything held back.
-- Admins read everything and change the settings and a conversation's status (hand back to the AI); the site's server
-- (service role) does the rest. Safe to run again.

create table if not exists public.whatsapp_ai_settings (
  id boolean primary key default true check (id),
  enabled boolean not null default false,
  model text not null default 'claude-sonnet-5-5',
  knowledge text not null default '',
  portal_url text not null default 'https://portal.protopia.community',
  website_url text not null default 'https://www.protopia.community',
  -- { "cabin": "<booking_items id>", "private_room": "…", "dorm": "…" } for ?room= in the booking link
  place_rooms jsonb not null default '{}',
  -- { "bookings": ["506…"], "partnerships": [], "events": [], "guests": [], "admin": [] }; a team with none tells admin
  handoff_numbers jsonb not null default '{}',
  daily_reply_cap integer not null default 25 check (daily_reply_cap between 1 and 200),
  human_pause_hours integer not null default 12 check (human_pause_hours between 0 and 168),
  business_phone text not null default '50684840605',
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null
);
insert into public.whatsapp_ai_settings (id) values (true) on conflict (id) do nothing;

create table if not exists public.whatsapp_ai_conversations (
  contact_phone text primary key,
  stage text not null default 'new' check (stage in ('new', 'exploring', 'qualifying', 'ready', 'link_sent', 'laundry', 'handed_off')),
  intent text,
  slots jsonb not null default '{}',
  status text not null default 'ai' check (status in ('ai', 'handed_off')),
  handoff_team text,
  handoff_reason text,
  replies_day text,
  replies_today integer not null default 0,
  injection_strikes integer not null default 0,
  summary text,
  last_message_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null
);
create index if not exists whatsapp_ai_conversations_handed_off on public.whatsapp_ai_conversations (updated_at desc) where status = 'handed_off';

create table if not exists public.whatsapp_ai_runs (
  id uuid primary key default gen_random_uuid(),
  message_id uuid unique references public.whatsapp_messages(id) on delete set null,
  contact_phone text not null,
  intent text,
  -- reply, send_booking_link, send_program_link, laundry, hand_off, stay_quiet, fallback, capped, paused, error
  action text not null,
  stage_before text,
  stage_after text,
  reply text,
  handoff_team text,
  flags text[] not null default '{}',
  problems text[] not null default '{}',
  model text,
  input_tokens integer not null default 0,
  output_tokens integer not null default 0,
  cache_read_tokens integer not null default 0,
  error text,
  created_at timestamptz not null default now()
);
create index if not exists whatsapp_ai_runs_phone on public.whatsapp_ai_runs (contact_phone, created_at desc);
create index if not exists whatsapp_ai_runs_recent on public.whatsapp_ai_runs (created_at desc);

alter table public.whatsapp_ai_settings enable row level security;
alter table public.whatsapp_ai_conversations enable row level security;
alter table public.whatsapp_ai_runs enable row level security;

drop policy if exists "admins manage whatsapp ai settings" on public.whatsapp_ai_settings;
create policy "admins manage whatsapp ai settings" on public.whatsapp_ai_settings
  for all to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists "admins manage whatsapp ai conversations" on public.whatsapp_ai_conversations;
create policy "admins manage whatsapp ai conversations" on public.whatsapp_ai_conversations
  for all to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists "admins read whatsapp ai runs" on public.whatsapp_ai_runs;
create policy "admins read whatsapp ai runs" on public.whatsapp_ai_runs
  for select to authenticated using (public.is_admin());

revoke all on public.whatsapp_ai_settings, public.whatsapp_ai_conversations, public.whatsapp_ai_runs from anon;
