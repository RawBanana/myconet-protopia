-- Roux, 25 Dec: a WhatsApp message "mustn't just die, especially without even a warning".
-- The website marks each message it picked up: finished or failed (whatsapp_auto_finish). Once a minute, in the job that
-- already runs, whatsapp_unfinished() looks for messages that failed or never finished:
--   first time:  tried again. A team member or shopper is told it takes longer.
--   second time: a team member or shopper is told it couldn't be processed. The team sees it in the portal: Data gaps
--                for people who can say anything, Admin > WhatsApp > AI assistant for everyone else.
--                A guest gets no message; the team gets an alert, as when the assistant isn't sure.
-- Run only when the website that marks messages is live. Safe to run again.
begin;
alter table public.whatsapp_auto_queue
  add column if not exists retried_at timestamptz,
  add column if not exists done_at timestamptz,
  add column if not exists outcome text check (outcome in ('ok', 'failed')),
  add column if not exists warned_at timestamptz;
-- What was there before counts as finished
update public.whatsapp_auto_queue set done_at = checked_at, outcome = 'ok' where checked_at is not null and done_at is null and checked_at < now() - interval '20 seconds';

create or replace function public.whatsapp_auto_finish(p_message uuid, p_outcome text)
 returns void language sql security definer set search_path to ''
as $$
  update public.whatsapp_auto_queue set done_at = now(), outcome = case when p_outcome = 'failed' then 'failed' else 'ok' end where message_id = p_message
$$;
revoke all on function public.whatsapp_auto_finish(uuid, text) from public, anon, authenticated;
grant execute on function public.whatsapp_auto_finish(uuid, text) to service_role;

create or replace function private.whatsapp_unfinished()
 returns integer language plpgsql security definer set search_path to ''
as $$
declare
  r record; n int := 0; v_poke boolean := false; v_text text; v_what text; v_to text;
begin
  -- Many at once means the website is down or on an old version, not that each message is bad: warn nobody one by one
  if (select count(*) from public.whatsapp_auto_queue q where q.warned_at is null and q.checked_at < now() - interval '130 seconds'
        and q.done_at is null and q.queued_at > now() - interval '6 hours') > 5 then
    raise warning 'whatsapp: more than 5 unfinished messages, the website may not be marking them';
    return 0;
  end if;
  for r in
    select q.message_id, q.retried_at, q.outcome, m.body, m.message_type, m.contact_name,
           regexp_replace(m.contact_phone, '\D', '', 'g') as phone,
           t.user_id, coalesce(t.anything, false) as anything, b.id as buyer_id,
           (t.user_id is not null or b.id is not null) as team, coalesce(t.language, b.language, 'en') as lang
      from public.whatsapp_auto_queue q join public.whatsapp_messages m on m.id = q.message_id
      left join public.whatsapp_team_people t on t.phone = regexp_replace(m.contact_phone, '\D', '', 'g')
      left join public.supply_buyers b on b.active and t.user_id is null and b.phone = regexp_replace(m.contact_phone, '\D', '', 'g')
     where q.warned_at is null and q.checked_at is not null and q.queued_at > now() - interval '6 hours'
       and (q.outcome = 'failed' or (q.done_at is null and q.checked_at < now() - interval '130 seconds'))
     order by q.queued_at limit 5 for update of q skip locked
  loop
    -- Something did come of it: a saved part, a change or an answer
    if exists (select 1 from public.whatsapp_captures c where c.message_id = r.message_id and c.kind <> 'missed')
       or exists (select 1 from public.whatsapp_team_changes c where c.message_id = r.message_id)
       or exists (select 1 from public.whatsapp_ai_runs a where a.message_id = r.message_id and a.action not in ('claimed', 'error', 'deferred_due'))
       or exists (select 1 from public.whatsapp_messages o where o.direction = 'outbound' and o.created_at > now() - interval '7 hours'
                   and o.client_ref like '%' || r.message_id::text || '%' and o.client_ref !~ '^(retry|failed)-') then
      update public.whatsapp_auto_queue set done_at = now(), outcome = 'ok' where message_id = r.message_id;
      continue;
    end if;
    n := n + 1;
    if r.retried_at is null then
      -- The assistant takes a message only once: this lets it take this one back
      update public.whatsapp_ai_runs set action = 'deferred_due' where message_id = r.message_id and action in ('claimed', 'error');
      update public.whatsapp_auto_queue set checked_at = null, done_at = null, outcome = null, retried_at = now() where message_id = r.message_id;
      v_text := case when r.lang = 'es' then 'Tu último mensaje está tardando más de lo normal. Lo intento otra vez.'
                     else 'Your last message is taking longer than usual. I''m trying it again.' end;
      v_poke := true;
    else
      update public.whatsapp_auto_queue set warned_at = now(), done_at = now(), outcome = 'failed' where message_id = r.message_id;
      v_what := left(coalesce(nullif(btrim(r.body), ''), case when r.message_type in ('audio', 'voice') then '[voice note]' else '[' || coalesce(r.message_type, 'message') || ']' end), 200);
      if r.anything or r.buyer_id is not null then
        insert into public.whatsapp_captures (message_id, user_id, buyer_id, kind, said, label, status)
        select r.message_id, r.user_id, r.buyer_id, 'missed', v_what, v_what, 'to_sort'
         where not exists (select 1 from public.whatsapp_captures c where c.message_id = r.message_id);
      else
        insert into public.whatsapp_ai_questions (message_id, contact_phone, contact_name, question, answered, status)
        values (r.message_id, r.phone, r.contact_name, 'Not processed: ' || v_what, false, 'open');
      end if;
      v_text := case when r.lang = 'es' then 'No pude procesar tu último mensaje. Está guardado y el equipo lo ve en el portal. Si es urgente, envíalo otra vez o escríbelo.'
                     else 'I couldn''t process your last message. It''s saved, and the team can see it in the portal. If it''s urgent, send it again or type it out.' end;
    end if;
    if r.team then
      insert into public.whatsapp_messages (direction, status, source, contact_phone, client_ref, message_type, body)
      values ('outbound', 'queued', 'automation', r.phone, case when r.retried_at is null then 'retry-' else 'failed-' end || r.message_id::text, 'text', v_text)
      on conflict do nothing;
    elsif r.retried_at is not null then
      select s.handoff_numbers->'admin'->>0 into v_to from public.whatsapp_ai_settings s where s.id;
      if v_to is not null then
        v_text := 'A WhatsApp message from ' || coalesce(nullif(btrim(r.contact_name), ''), 'a guest') || ' couldn''t be processed. They got no reply. Please answer it in Admin > Inbox.';
        perform private.whatsapp_team_queue(r.message_id, regexp_replace(v_to, '\D', '', 'g'), v_text, 'protopia_team_alert', 'en', array[v_text]);
      end if;
    end if;
  end loop;
  if v_poke then perform public.whatsapp_dispatch_poke('rules'); end if;
  return n;
end $$;
revoke all on function private.whatsapp_unfinished() from public, anon, authenticated;

-- In the jobs that are already there. The voice note retry of 20270310900000 is part of this now
select cron.schedule('protopia-whatsapp-rules', '* * * * *', 'select private.whatsapp_rules_sweep(); select private.whatsapp_unfinished()');
select cron.schedule('protopia-whatsapp-captures', '*/2 * * * *', 'select private.whatsapp_captures_missed()');
drop function if exists private.whatsapp_voice_retry();
commit;
