-- A queued WhatsApp message asks the website once, when it is inserted, to send it. When that call is lost (the
-- database or the website is slow), nothing asks again until another message comes along, and the message waits
-- without anyone knowing. The every-minute WhatsApp job now looks at messages still queued:
--   - after 3 minutes it asks the website again, at most once every 3 minutes, for an hour;
--   - after an hour the message is marked as not sent, with the reason, so the inbox shows it and it can't reach
--     someone much later by surprise.
-- Never sent twice: the website claims a row (queued to sending) before it sends it, and only queued rows are touched.
-- Before this runs live, look at what is queued already: anything older than an hour is marked as not sent. Safe to run again.
begin;
create or replace function private.whatsapp_queue_stuck()
returns void language plpgsql security definer set search_path to ''
as $$
begin
  update public.whatsapp_messages
     set status = 'failed', failed_at = now(), updated_at = now(),
         error = jsonb_build_object('reason', 'not_sent_in_an_hour', 'message', 'Not sent: it waited an hour without being picked up. Send it again if it is still needed.')
   where direction = 'outbound' and status = 'queued' and created_at < now() - interval '1 hour';

  if extract(minute from now())::int % 3 = 0 and exists (
    select 1 from public.whatsapp_messages
     where direction = 'outbound' and status = 'queued' and created_at < now() - interval '3 minutes') then
    perform public.whatsapp_dispatch_poke('rules');
  end if;
exception when others then
  -- The rest of the job (rules, unfinished messages) must never fail because of this
  raise warning 'whatsapp_queue_stuck: %', sqlerrm;
end $$;
revoke all on function private.whatsapp_queue_stuck() from public, anon, authenticated;

-- Added to the job that is already there, whatever else it runs by now
do $$
declare c text;
begin
  select command into c from cron.job where jobname = 'protopia-whatsapp-rules';
  if c is null then raise exception 'The job protopia-whatsapp-rules is missing'; end if;
  if c not like '%whatsapp_queue_stuck%' then
    perform cron.schedule('protopia-whatsapp-rules', '* * * * *', rtrim(c, '; ') || '; select private.whatsapp_queue_stuck()');
  end if;
end $$;
commit;
