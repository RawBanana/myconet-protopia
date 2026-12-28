-- Meetings, the assistant's suggestions and the bookings calendar: read rules for people who are part of the community
-- (private.accepted_person, 20270315900100), like the task board and the weekly schedule. The roles that read them stay
-- the same. Everyone also reads their own bookings and the meetings they added. Who may change things does not change.
-- Safe to run again.
begin;
set local lock_timeout = '5s';

drop policy if exists meeting_transcripts_select on public.meeting_transcripts;
create policy meeting_transcripts_select on public.meeting_transcripts for select to authenticated
  using (coalesce((select private.my_role()) in ('joining', 'member', 'circle_lead', 'project_lead', 'advisor', 'admin'), false)
         and ((select private.i_am_accepted()) or created_by = (select auth.uid())));
-- meeting_action_links follow their meeting

drop policy if exists agent_suggestions_read on public.agent_suggestions;
create policy agent_suggestions_read on public.agent_suggestions for select to authenticated
  using ((select private.i_am_accepted()));

drop policy if exists "members see bookings" on public.bookings;
create policy "members see bookings" on public.bookings for select to authenticated
  using (user_id = (select auth.uid())
         or (coalesce((select private.my_role()) in ('joining', 'member', 'circle_lead', 'project_lead', 'advisor', 'admin'), false)
             and (select private.i_am_accepted())));

-- Nothing in the portal adds communities
drop policy if exists "Communities: authenticated insert" on public.communities;

commit;
