-- A long voice note was lost on 25 Dec: the database waited 30 seconds for the website, transcribing took longer, the
-- call was cut off, and nothing tries a message again once it was picked up.
-- 1. The website gets 2 minutes. 2. A team or buyer voice note that ended without words, a saved part or a reply is
-- put back in the queue once. After that it waits on /data-gaps as before. Safe to run again.
begin;
do $$
declare d text;
begin
  d := pg_get_functiondef('public.whatsapp_dispatch_poke(text)'::regprocedure);
  if d not like '%timeout_milliseconds := 120000%' then
    if d not like '%timeout_milliseconds := 30000%' then raise exception 'whatsapp_dispatch_poke has changed: check it by hand'; end if;
    execute replace(d, 'timeout_milliseconds := 30000', 'timeout_milliseconds := 120000');
  end if;
end $$;

alter table public.whatsapp_auto_queue add column if not exists retried_at timestamptz;

create or replace function private.whatsapp_voice_retry()
 returns integer language plpgsql security definer set search_path to ''
as $$
declare n int;
begin
  update public.whatsapp_auto_queue q set checked_at = null, retried_at = now()
    from public.whatsapp_messages m
   where m.id = q.message_id and q.retried_at is null
     and m.direction = 'inbound' and m.message_type in ('audio', 'voice') and m.media_id is not null
     and coalesce(btrim(m.body), '') = ''
     -- Longer than the website can still be busy with it, and before it is kept as missed (3 minutes)
     and q.checked_at < now() - interval '130 seconds' and m.created_at > now() - interval '1 hour'
     and not exists (select 1 from public.whatsapp_captures c where c.message_id = m.id)
     and not exists (select 1 from public.whatsapp_messages o where o.client_ref = 'team-' || m.id::text)
     and (exists (select 1 from public.whatsapp_team_people t where t.phone = regexp_replace(m.contact_phone, '\D', '', 'g'))
       or exists (select 1 from public.supply_buyers b where b.active and b.phone = regexp_replace(m.contact_phone, '\D', '', 'g')));
  get diagnostics n = row_count;
  if n > 0 then perform public.whatsapp_dispatch_poke('rules'); end if;
  return n;
end $$;
revoke all on function private.whatsapp_voice_retry() from public, anon, authenticated;

-- Same job as before, one step earlier: try again first, then keep what is still missing. A note being tried again
-- isn't kept as missed until its second try had time to finish
do $$
declare d text;
begin
  d := pg_get_functiondef('private.whatsapp_captures_missed()'::regprocedure);
  if d not like '%retried_at%' then
    if d not like '%and not exists (select 1 from public.whatsapp_captures c where c.message_id = m.id)%' then raise exception 'whatsapp_captures_missed has changed: check it by hand'; end if;
    execute replace(d, 'and not exists (select 1 from public.whatsapp_captures c where c.message_id = m.id)',
      'and not exists (select 1 from public.whatsapp_captures c where c.message_id = m.id)
     and not exists (select 1 from public.whatsapp_auto_queue q where q.message_id = m.id
                      and (q.checked_at is null or q.checked_at > now() - interval ''150 seconds'' or q.retried_at > now() - interval ''150 seconds'')
                      and m.created_at > now() - interval ''1 hour'')');
  end if;
end $$;
select cron.schedule('protopia-whatsapp-captures', '*/2 * * * *', 'select private.whatsapp_voice_retry(); select private.whatsapp_captures_missed()');
commit;
