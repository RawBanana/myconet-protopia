-- Protopia (community only): the WhatsApp AI steps back in when a person on the team replied earlier, the guest
-- wrote again, and nobody on the team answered within whatsapp_ai_settings.human_step_in_minutes (default 30).
--
-- How: when the AI holds back for that reason, the site marks its run 'deferred' with retry_at. The every-minute
-- rules sweep turns each due run into 'deferred_due' and puts the message back in whatsapp_auto_queue, then pokes the
-- site as it does for any new message. The site looks at the message again with the whole chat; if a person answered
-- in the meantime, or the guest wrote something newer, the AI stays quiet.
--
-- Status: APPLIED to live 2026-12-16 (Roux's OK) via the Supabase SQL editor; verified (setting 30, retry_at column, sweep updated).

alter table public.whatsapp_ai_settings
  add column if not exists human_step_in_minutes integer not null default 30
    check (human_step_in_minutes between 0 and 1440);

alter table public.whatsapp_ai_runs
  add column if not exists retry_at timestamptz;

create index if not exists whatsapp_ai_runs_deferred_idx
  on public.whatsapp_ai_runs (retry_at)
  where action = 'deferred';

create or replace function private.whatsapp_rules_sweep()
returns void
language plpgsql
security definer
set search_path to ''
as $function$
begin
  -- Deferred AI runs that are due: back in the queue, once
  with due as (
    update public.whatsapp_ai_runs
       set action = 'deferred_due', retry_at = null
     where action = 'deferred' and retry_at <= now()
    returning message_id
  )
  update public.whatsapp_auto_queue q
     set checked_at = null
    from due
   where q.message_id = due.message_id;

  if exists (select 1 from public.whatsapp_auto_queue where checked_at is null)
     or exists (select 1 from public.whatsapp_auto_rule_runs where status = 'pending' and due_at < now()) then
    perform public.whatsapp_dispatch_poke('rules');
  end if;
end;
$function$;
