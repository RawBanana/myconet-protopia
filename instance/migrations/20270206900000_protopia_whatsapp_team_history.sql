-- Protopia: team replies read the recent chat, and the beds question says where it comes from. 15 Dec 2026.
--
-- Roux (15 Dec 2026): "AI is not reviewing the full context and the chat history before it responds ... it messaged me
-- about people coming to Protopia, and it said, which information do you need, even though it was literally the last
-- message." public.whatsapp_team_open_asks() now also returns 'history': the last 12 messages with that number in the
-- past 24 hours, both ways (ours included), oldest first. The website's team engine puts them in front of Claude.
-- The arrivals question now starts "From the bookings calendar:" so nobody has to ask where it came from.

create or replace function public.whatsapp_team_open_asks(p_phone text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_phone text := regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g');
  p public.whatsapp_team_people;
  v_hours int := coalesce((select open_hours from public.whatsapp_team_settings where id), 36);
  v_list public.whatsapp_team_asks;
begin
  select * into p from public.whatsapp_team_people where phone = v_phone;
  if not found then return null; end if;
  select * into v_list from public.whatsapp_team_asks a
   where a.phone = v_phone and a.kind in ('daily_tasks', 'on_demand') and a.status <> 'closed' and a.created_at > now() - make_interval(hours => v_hours)
   order by a.created_at desc limit 1;
  -- No list open: they wrote on their own. Note their current open tasks as an on-demand list, so a reply like
  -- "4 is done, and we need to buy nails" can update or add tasks any time (Roux, 15 Dec)
  if v_list.id is null then
    insert into public.whatsapp_team_asks (kind, user_id, phone, language, body, task_ids)
    values ('on_demand', p.user_id, v_phone, p.language, '(They wrote first: no list was sent)',
            array(select t.id from private.whatsapp_team_top_tasks(p.user_id, 10) t))
    returning * into v_list;
  end if;
  return jsonb_build_object(
    'person', coalesce((select nullif(trim(first_name), '') from public.user_profiles where id = p.user_id), ''),
    'language', p.language,
    'tasks_ask_id', v_list.id,
    'tasks', coalesce((
      select jsonb_agg(jsonb_build_object('id', d.id, 'title', d.title, 'status', d.status, 'due_date', d.due_date, 'priority', d.priority) order by t.n)
      from unnest(v_list.task_ids) with ordinality t(id, n)
      join public.deliverables d on d.id = t.id), '[]'::jsonb),
    'questions', coalesce((
      select jsonb_agg(jsonb_build_object('ask_id', q.id, 'text', q.body) order by q.created_at)
      from (select * from public.whatsapp_team_asks a
             where a.phone = v_phone and a.kind = 'question' and a.status = 'sent' and a.created_at > now() - make_interval(hours => v_hours)
             order by a.created_at desc limit 5) q), '[]'::jsonb),
    -- The recent conversation (Roux, 15 Dec: replies must read the chat, including our own messages), oldest first
    'history', coalesce((
      select jsonb_agg(jsonb_build_object('at', h.created_at, 'from', case when h.direction = 'inbound' then 'them' else 'us' end,
                                          'text', left(h.text, 600)) order by h.created_at)
      from (select m.created_at, m.direction, coalesce(nullif(trim(m.body), ''), '[' || coalesce(m.message_type, 'message') || ']') as text
              from public.whatsapp_messages m
             where regexp_replace(coalesce(m.contact_phone, ''), '[^0-9]', '', 'g') = v_phone
               and m.created_at > now() - interval '24 hours'
               and coalesce(m.message_type, 'text') <> 'reaction'
               and coalesce(m.status, '') <> 'failed'
             order by m.created_at desc limit 12) h), '[]'::jsonb),
    'team_number', true);
end;
$$;

revoke all on function public.whatsapp_team_open_asks(text) from public, anon, authenticated;
grant execute on function public.whatsapp_team_open_asks(text) to service_role;

create or replace function private.whatsapp_team_arrivals_text(p_day date, p_lang text)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_people int;
  v_lines text;
begin
  select coalesce(sum(greatest(1, (select count(*) from public.stay_people sp where sp.stay_id = s.id))), 0)::int,
         string_agg(
           coalesce((select sp.first_name from public.stay_people sp where sp.stay_id = s.id order by sp.is_booker desc, sp.sort_order limit 1),
                    case when p_lang = 'es' then 'Huésped' else 'Guest' end) ||
           case when (select count(*) from public.stay_people sp where sp.stay_id = s.id) > 1
             then case when p_lang = 'es' then ' y ' else ' and ' end || ((select count(*) from public.stay_people sp where sp.stay_id = s.id) - 1) ||
                  case when p_lang = 'es' then ' más' else ' more' end
             else '' end ||
           coalesce(', ' || (select bi.name from public.booking_items bi where bi.id = s.item_id), ''),
           ' · ' order by s.check_in, s.created_at)
    into v_people, v_lines
  from public.stays s
  where s.check_in = p_day
    and s.stage in ('confirmed', 'deposit_paid', 'fully_paid', 'arriving');
  if coalesce(v_people, 0) = 0 then return null; end if;
  return case when p_lang = 'es'
    then 'Según el calendario de reservas: ' || case when v_people = 1 then 'mañana llega 1 persona' else 'mañana llegan ' || v_people || ' personas' end ||
         ' (' || private.whatsapp_team_date(p_day, 'es') || '): ' || v_lines || '. ¿Están listas sus camas?'
    else 'From the bookings calendar: ' || case when v_people = 1 then '1 person arrives' else v_people || ' people arrive' end ||
         ' tomorrow (' || private.whatsapp_team_date(p_day, 'en') || '): ' || v_lines || '. Are their beds ready?'
  end;
end;
$$;
revoke all on function private.whatsapp_team_arrivals_text(date, text) from public, anon, authenticated;
