-- Protopia: guests' open questions, grouped (Roux, 29 Dec 2026).
--
-- whatsapp_ai_topics: questions that ask the same thing are one topic, answered once. `kind`:
--   confirm  we already have the answer somewhere (`suggestion`, found in `source`): one tap says it's right
--   team     only a person knows
--   aside    nothing to teach: about one booking, or not a question (`reason`)
-- Each question points at its topic; one without a topic hasn't been grouped yet. Answering a topic answers its
-- questions. Admins read; the portal's server writes. Needs 20270129900000. Safe to run again. Changes no existing row.
begin;

create table if not exists public.whatsapp_ai_topics (
  id uuid primary key default gen_random_uuid(),
  question text not null check (char_length(question) between 1 and 300),
  -- what it's about in a word or two, so two alike never follow each other
  area text not null default '' check (char_length(area) <= 60),
  kind text not null default 'team' check (kind in ('confirm', 'team', 'aside')),
  suggestion text check (char_length(suggestion) <= 1000),
  source text check (char_length(source) <= 200),
  reason text check (char_length(reason) <= 200),
  status text not null default 'open' check (status in ('open', 'answered', 'dismissed')),
  answer text check (char_length(answer) <= 1000),
  answered_by uuid references auth.users(id) on delete set null,
  answered_at timestamptz,
  created_at timestamptz not null default now(),
  check (kind <> 'confirm' or suggestion is not null)
);
create index if not exists whatsapp_ai_topics_open on public.whatsapp_ai_topics (created_at) where status = 'open';

alter table public.whatsapp_ai_questions add column if not exists topic_id uuid references public.whatsapp_ai_topics(id) on delete set null;
create index if not exists whatsapp_ai_questions_topic on public.whatsapp_ai_questions (topic_id) where topic_id is not null;

alter table public.whatsapp_ai_topics enable row level security;
drop policy if exists "admins read whatsapp ai topics" on public.whatsapp_ai_topics;
create policy "admins read whatsapp ai topics" on public.whatsapp_ai_topics for select to authenticated using ((select public.is_admin()));
revoke all on public.whatsapp_ai_topics from anon, authenticated;
grant select on public.whatsapp_ai_topics to authenticated;
grant all on public.whatsapp_ai_topics to service_role;

commit;
notify pgrst, 'reload schema';
