-- A guest asking for other dates, and the team's answer, write a line in the stay's history ('dates_asked',
-- 'dates_answered': stay page, web/src/modules/m20-stays/lib/types.ts). The list of kinds the table allows never got
-- those two, so the lines were refused. Only the rule changes: no row is touched. Safe to run again.
begin;
set local lock_timeout = '5s';
alter table public.stay_events drop constraint if exists stay_events_kind_check;
alter table public.stay_events add constraint stay_events_kind_check check (kind in (
  'created', 'stage', 'note', 'whatsapp', 'call', 'next_step', 'email', 'email_not_sent',
  'link_sent', 'link_opened', 'changed', 'confirmed', 'declined', 'cancelled', 'deal',
  'agreed', 'paid', 'wise', 'checked', 'matched', 'warning', 'dates_asked', 'dates_answered'));
commit;
