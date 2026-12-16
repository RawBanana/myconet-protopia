-- Protopia: test mode for automatic WhatsApp replies (Admin › WhatsApp › Automatic replies › Test mode).
-- Applied 11 Dec 2026 (Roux's OK).
--
-- One settings row. While test_mode is on (the default), automations reply only to the numbers in test_numbers
-- ([{ "phone": "50688887777", "label": "Roux" }], digits with country code); everyone else is skipped. The portal's
-- runner checks this before handling any message; until this table exists, the runner treats it as test mode on with no
-- numbers, so nothing is sent. Safe to run again.

create table if not exists public.whatsapp_auto_settings (
  id boolean primary key default true check (id),
  test_mode boolean not null default true,
  test_numbers jsonb not null default '[]'::jsonb check (jsonb_typeof(test_numbers) = 'array'),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null
);

insert into public.whatsapp_auto_settings (id) values (true) on conflict (id) do nothing;

alter table public.whatsapp_auto_settings enable row level security;

drop policy if exists "admins manage whatsapp settings" on public.whatsapp_auto_settings;
create policy "admins manage whatsapp settings" on public.whatsapp_auto_settings
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

revoke all on public.whatsapp_auto_settings from anon;
