-- Protopia: the WhatsApp AI, editable from the portal, and the questions people ask it. Applied 14 Dec 2026 (Roux's OK).
--
-- 1. whatsapp_ai_settings gets the parts admins edit in Admin › WhatsApp › AI settings: facts (sections of what the AI
--    knows), steps (the funnel, in order), links (approved links it may send, by key), tone, rules, and second_brain
--    (the second brain as a knowledge source, off until it exists). `knowledge` stays, written from the facts on every
--    save, so an older copy of the site keeps working. Every save also adds a row to whatsapp_ai_settings_history
--    (who and when, with the whole settings), so a change can be seen and undone.
-- 2. whatsapp_ai_questions:
--    the Lovable site's dispatcher adds one row per question in a guest's message (the plan's `questions` from
-- web/src/modules/whatsapp/ai/engine.ts): `answered` says whether the AI answered it from its knowledge. A question it
-- couldn't answer starts 'open'; the team answers it in the portal (the answer is sent to the guest on WhatsApp and,
-- if they choose, added to the AI's knowledge so it can answer it next time) or dismisses it. Answered ones start
-- 'answered', so the team can see what people ask most. Admins read and update; the site's server (service role)
-- writes. Safe to run again.

create table if not exists public.whatsapp_ai_questions (
  id uuid primary key default gen_random_uuid(),
  message_id uuid references public.whatsapp_messages(id) on delete set null,
  contact_phone text not null,
  contact_name text,
  question text not null check (char_length(question) between 1 and 300),
  -- whether the AI answered it itself
  answered boolean not null default false,
  status text not null default 'open' check (status in ('open', 'answered', 'dismissed')),
  team text,
  -- the team's answer, when they gave one in the portal
  answer text check (answer is null or char_length(answer) <= 2000),
  taught boolean not null default false,
  answered_by uuid references auth.users(id) on delete set null,
  answered_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists whatsapp_ai_questions_open on public.whatsapp_ai_questions (created_at desc) where status = 'open';
create index if not exists whatsapp_ai_questions_recent on public.whatsapp_ai_questions (created_at desc);
create index if not exists whatsapp_ai_questions_phone on public.whatsapp_ai_questions (contact_phone, created_at desc);

alter table public.whatsapp_ai_questions enable row level security;

drop policy if exists "admins manage whatsapp ai questions" on public.whatsapp_ai_questions;
create policy "admins manage whatsapp ai questions" on public.whatsapp_ai_questions
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

revoke all on public.whatsapp_ai_questions from anon;
grant select, insert, update, delete on public.whatsapp_ai_questions to authenticated;
grant all on public.whatsapp_ai_questions to service_role;

alter table public.whatsapp_ai_settings
  add column if not exists facts jsonb not null default '[]'::jsonb,
  add column if not exists steps jsonb not null default '[]'::jsonb,
  add column if not exists links jsonb not null default '[]'::jsonb,
  add column if not exists tone text not null default '',
  add column if not exists rules text not null default '',
  add column if not exists second_brain jsonb not null default '{"enabled": false, "folder": ""}'::jsonb;

create table if not exists public.whatsapp_ai_settings_history (
  id uuid primary key default gen_random_uuid(),
  settings jsonb not null,
  note text,
  changed_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists whatsapp_ai_settings_history_recent on public.whatsapp_ai_settings_history (created_at desc);

alter table public.whatsapp_ai_settings_history enable row level security;
drop policy if exists "admins read whatsapp ai settings history" on public.whatsapp_ai_settings_history;
create policy "admins read whatsapp ai settings history" on public.whatsapp_ai_settings_history
  for select to authenticated using (public.is_admin());
revoke all on public.whatsapp_ai_settings_history from anon;
grant all on public.whatsapp_ai_settings_history to service_role;
