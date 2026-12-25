-- Sign-ups from the website's incubator page (/incubator) land in the portal: year view > Incubator month > Show who.
-- They count in the measure incubator_interest. Safe to run twice.
begin;
alter table public.year_interest add column if not exists phone text check (length(phone) <= 40);
-- What they wrote, oldest first. A second sign-up is added, never written over the first: anyone can type anyone's email
alter table public.year_interest add column if not exists answers jsonb not null default '[]';

-- Called only by the website's server. p: kind (join | later), name, email, phone, making, finish, place, heard
create or replace function public.incubator_signup(p jsonb)
 returns text language plpgsql security definer set search_path to ''
as $$
declare
  v_kind text := case when p->>'kind' = 'later' then 'later' else 'join' end;
  v_email text := lower(btrim(coalesce(p->>'email', '')));
  v_name text := nullif(left(btrim(coalesce(p->>'name', '')), 80), '');
  v_phone text := nullif(left(btrim(coalesce(p->>'phone', '')), 40), '');
  v_item uuid; v_card uuid; v_lead uuid; v_answer jsonb;
begin
  if length(v_email) > 200 or v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then return 'email'; end if;
  if v_name is null then return 'name'; end if;
  -- Those who can't make these dates wait under the next one, so they don't count as coming
  select id into v_item from public.year_items
   where title = case v_kind when 'later' then 'Next incubator' else 'Incubator month' end and status <> 'dropped'
   order by created_at limit 1;
  if v_item is null then return 'closed'; end if;
  -- A flood of made-up sign-ups stops here
  if (select count(*) from public.year_interest where created_at > now() - interval '1 hour') >= 60 then return 'busy'; end if;

  v_answer := jsonb_strip_nulls(jsonb_build_object('at', now(), 'name', v_name, 'phone', v_phone,
    'making', nullif(left(btrim(coalesce(p->>'making', '')), 1500), ''), 'finish', nullif(left(btrim(coalesce(p->>'finish', '')), 1500), ''),
    'place', nullif(left(btrim(coalesce(p->>'place', '')), 60), ''), 'heard', nullif(left(btrim(coalesce(p->>'heard', '')), 200), '')));
  insert into public.year_interest as i (item_id, email, name, phone, answers)
  values (v_item, v_email, v_name, v_phone, jsonb_build_array(v_answer))
  on conflict (item_id, email) do update set answers = i.answers || excluded.answers, phone = coalesce(i.phone, excluded.phone)
   where jsonb_array_length(i.answers) < 5;

  -- One open task to answer them. No names in it: the board can be read from outside
  if v_kind = 'join' and not exists (select 1 from public.deliverables where source_item = 'incubator:signups' and status <> 'done') then
    select id, lead_user_id into v_card, v_lead from public.projects where id = '66075c62-c8f3-47f6-9700-2e0edc55dfe4';
    insert into public.deliverables (title, notes, circle, project_id, assignee_id, status, priority, due_date, source, source_item, created_by)
    values ('Answer the new incubator sign-ups',
      'Who they are: Calendar, then Year, then Incubator month, then Show who. Write back within three days and offer a short video call. Mark this done when everyone has an answer. The next sign-up opens a new one.',
      (select slug from public.circles where slug = 'space-holding'), v_card, v_lead, 'backlog', 'high',
      private.community_today() + 3, 'agent', 'incubator:signups', null);
  end if;
  return 'ok';
end $$;
revoke all on function public.incubator_signup(jsonb) from public, anon, authenticated;
grant execute on function public.incubator_signup(jsonb) to service_role;
commit;
