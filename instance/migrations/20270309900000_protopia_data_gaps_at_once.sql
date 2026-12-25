-- The next data gap question goes out right after the reply to the last answer, not up to a minute later.
-- Runs when WhatsApp has accepted our reply, so the reply always arrives first. The job protopia-data-gaps-next (every
-- minute) stays as the safety net. Safe to run again.
create or replace function private.data_gap_after_reply()
 returns trigger language plpgsql security definer set search_path to ''
as $$
begin
  perform private.data_gaps_next();
  return null;
exception when others then
  -- Never stop the message itself: the job tries again within a minute
  raise warning 'next data gap: %', sqlerrm;
  return null;
end $$;
revoke all on function private.data_gap_after_reply() from public, anon, authenticated;
drop trigger if exists whatsapp_data_gap_after_reply on public.whatsapp_messages;
create trigger whatsapp_data_gap_after_reply after update of status on public.whatsapp_messages
  for each row when (new.status = 'accepted' and old.status is distinct from new.status and new.direction = 'outbound'
    and new.message_type = 'text' and new.client_ref like 'team-%')
  execute function private.data_gap_after_reply();
-- To undo: drop trigger whatsapp_data_gap_after_reply on public.whatsapp_messages;
