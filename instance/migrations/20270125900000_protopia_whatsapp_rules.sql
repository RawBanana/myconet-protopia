-- Protopia: automatic WhatsApp replies (Admin › WhatsApp › Automatic replies). Applied 11 Dec 2026 (Roux's OK).
--
-- whatsapp_messages is filled by the main website's webhook (made outside the repo's migrations). This adds:
--   - whatsapp_auto_rules: the rules admins write. Every rule starts OFF.
--   - whatsapp_auto_queue: each new inbound message, waiting to be checked against the rules. A trigger on
--     whatsapp_messages adds it; it never stops the webhook's insert, even if something here fails.
--   - whatsapp_auto_rule_runs: what each rule did for each message (pending until its delay is over, then sent,
--     skipped or failed), so a rule's cooldown and the log in the page come from here.
-- The portal does the work in POST /api/whatsapp/rules/run (key WHATSAPP_RULES_KEY). The trigger calls it at once
-- (pg_net, asynchronous) and pg_cron calls it every minute while anything is waiting, for replies with a delay and for
-- a call that failed. Both need two Vault secrets; without them nothing is called and nothing is sent:
--   select vault.create_secret('https://<portal>', 'myconet_url');          -- already there if meetings sweep runs
--   select vault.create_secret('<same value as WHATSAPP_RULES_KEY>', 'whatsapp_rules_key');
-- Safe to run again.

create table if not exists public.whatsapp_auto_rules (
  id uuid primary key default gen_random_uuid(),
  name text not null default 'New rule',
  enabled boolean not null default false,
  position integer not null default 0,
  -- first_message: the first message ever from that number; any_message; keywords: the text contains one of
  -- `keywords` (any case); outside_hours: sent outside `hours` (time zone, days 1 = Monday … 7 = Sunday, open/close)
  trigger text not null default 'first_message' check (trigger in ('first_message', 'any_message', 'keywords', 'outside_hours')),
  keywords text[] not null default '{}',
  hours jsonb not null default '{"tz": "America/Costa_Rica", "days": [1, 2, 3, 4, 5], "open": "09:00", "close": "17:00"}',
  -- text: a free-form reply (only inside the 24-hour window, which a new message always opens); template: an approved
  -- template, its language and the values for {{1}}, {{2}}…
  response_kind text not null default 'text' check (response_kind in ('text', 'template')),
  response_text text not null default '',
  template_name text,
  template_language text,
  template_params text[] not null default '{}',
  delay_seconds integer not null default 0 check (delay_seconds between 0 and 86400),
  cooldown_hours integer not null default 24 check (cooldown_hours between 0 and 8760),
  -- When this rule replies, later rules (higher position) don't also reply to the same message
  stop_after boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null
);

create table if not exists public.whatsapp_auto_queue (
  message_id uuid primary key references public.whatsapp_messages(id) on delete cascade,
  contact_phone text not null,
  queued_at timestamptz not null default now(),
  checked_at timestamptz
);
create index if not exists whatsapp_auto_queue_unchecked on public.whatsapp_auto_queue (queued_at) where checked_at is null;

create table if not exists public.whatsapp_auto_rule_runs (
  id uuid primary key default gen_random_uuid(),
  rule_id uuid references public.whatsapp_auto_rules(id) on delete set null,
  rule_name text not null,
  message_id uuid references public.whatsapp_messages(id) on delete set null,
  contact_phone text not null,
  due_at timestamptz not null default now(),
  status text not null default 'pending' check (status in ('pending', 'sending', 'sent', 'skipped', 'failed')),
  reply text,
  wa_message_id text,
  error text,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
create index if not exists whatsapp_auto_rule_runs_due on public.whatsapp_auto_rule_runs (due_at) where status = 'pending';
create index if not exists whatsapp_auto_rule_runs_cooldown on public.whatsapp_auto_rule_runs (rule_id, contact_phone, created_at desc);

-- Admins read and write the rules and read the rest; the portal's server (service role) does everything else
alter table public.whatsapp_auto_rules enable row level security;
alter table public.whatsapp_auto_queue enable row level security;
alter table public.whatsapp_auto_rule_runs enable row level security;

drop policy if exists "admins manage whatsapp rules" on public.whatsapp_auto_rules;
create policy "admins manage whatsapp rules" on public.whatsapp_auto_rules
  for all to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists "admins read whatsapp rule runs" on public.whatsapp_auto_rule_runs;
create policy "admins read whatsapp rule runs" on public.whatsapp_auto_rule_runs
  for select to authenticated using (public.is_admin());
drop policy if exists "admins read whatsapp queue" on public.whatsapp_auto_queue;
create policy "admins read whatsapp queue" on public.whatsapp_auto_queue
  for select to authenticated using (public.is_admin());

revoke all on public.whatsapp_auto_rules, public.whatsapp_auto_queue, public.whatsapp_auto_rule_runs from anon;

-- Ask the portal to check the rules now (asynchronous; does nothing without the Vault secrets)
create or replace function private.whatsapp_rules_poke()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_url text;
  v_key text;
begin
  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'myconet_url';
  select decrypted_secret into v_key from vault.decrypted_secrets where name = 'whatsapp_rules_key';
  if v_url is null or v_key is null then
    return;
  end if;
  perform net.http_post(
    url := rtrim(v_url, '/') || '/api/whatsapp/rules/run',
    headers := jsonb_build_object('content-type', 'application/json', 'x-rules-key', v_key),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000
  );
end;
$$;
revoke all on function private.whatsapp_rules_poke() from public, anon, authenticated;

-- Each new inbound message (not a reaction) joins the queue, and the portal is asked at once
create or replace function private.whatsapp_rules_enqueue()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.direction in ('inbound', 'incoming', 'in', 'received') and coalesce(new.message_type, '') <> 'reaction' then
    begin
      insert into public.whatsapp_auto_queue (message_id, contact_phone) values (new.id, new.contact_phone)
      on conflict (message_id) do nothing;
      perform private.whatsapp_rules_poke();
    exception when others then
      -- Never stop the webhook's insert; the minute sweep or a later message picks it up
      raise warning 'whatsapp rules: %', sqlerrm;
    end;
  end if;
  return new;
end;
$$;
revoke all on function private.whatsapp_rules_enqueue() from public, anon, authenticated;

drop trigger if exists whatsapp_rules_enqueue on public.whatsapp_messages;
create trigger whatsapp_rules_enqueue after insert on public.whatsapp_messages
  for each row execute function private.whatsapp_rules_enqueue();

-- Every minute, only while something waits: an unchecked message, or a reply whose delay is over
create or replace function private.whatsapp_rules_sweep()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.whatsapp_auto_queue where checked_at is null)
     or exists (select 1 from public.whatsapp_auto_rule_runs where status = 'pending' and due_at <= now()) then
    perform private.whatsapp_rules_poke();
  end if;
end;
$$;
revoke all on function private.whatsapp_rules_sweep() from public, anon, authenticated;

select cron.schedule('protopia-whatsapp-rules', '* * * * *', 'select private.whatsapp_rules_sweep()');
