-- My day on WhatsApp: each morning one message with someone's turns on the schedule, their first tasks, and who arrives
-- and leaves that day. Only for people in whatsapp_day_people, and the table starts empty: this file sends nothing.
-- Safe to run again. Needs 20270321900000_protopia_ties.sql (private.comings).
begin;

create table if not exists public.whatsapp_day_people (
  profile_id uuid primary key references public.user_profiles(id) on delete cascade,
  -- Someone with a second profile (an account and a stay): that one's turns and tasks go in the same message
  also_id    uuid references public.user_profiles(id) on delete set null,
  language   text not null default 'en' check (language in ('en', 'es')),
  send_at    time not null default '07:00',
  sent_on    date,
  added_at   timestamptz not null default now()
);
alter table public.whatsapp_day_people enable row level security;
revoke all on public.whatsapp_day_people from anon, authenticated;
grant select, insert, update, delete on public.whatsapp_day_people to authenticated;
drop policy if exists "admins manage who gets their day" on public.whatsapp_day_people;
create policy "admins manage who gets their day" on public.whatsapp_day_people to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

-- The message for one person; null when their day has nothing in it. One line for the template (Meta takes no line breaks)
create or replace function private.whatsapp_day_text(p_ids uuid[], p_lang text, p_one_line boolean)
 returns text language plpgsql stable security definer set search_path to ''
as $$
declare
  es boolean := p_lang = 'es'; d date := private.community_today(); nl text := case when p_one_line then ' ' else chr(10) end;
  v_name text := (select coalesce(nullif(btrim(u.first_name), ''), '') from public.user_profiles u where u.id = p_ids[1]);
  v_turns text; v_tasks text; v_in text; v_out text; parts text[] := '{}';
begin
  -- Only a published week counts, as on Today
  select string_agg(x.line, case when p_one_line then ', ' else chr(10) end order by x.sort, x.line) into v_turns from (
    select distinct du.sort, case when p_one_line then '' else '- ' end || du.name || coalesce(' (' || nullif(btrim(du.times), '') || ')', '') as line
      from public.schedule_slots s join public.schedule_duties du on du.id = s.duty_id
      join public.schedule_weeks w on w.week_start = s.week_start and w.status = 'published'
     where s.day = d and s.profile_id = any (p_ids)) x;
  select string_agg(case when p_one_line then '' else '- ' end || left(regexp_replace(t.title, '\s+', ' ', 'g'), 80)
           || case when t.due_date < d then case when es then ' (atrasada)' else ' (late)' end when t.due_date = d then case when es then ' (hoy)' else ' (today)' end else '' end,
           case when p_one_line then ', ' else chr(10) end order by t.n) into v_tasks
    from (select x.title, x.due_date, row_number() over (order by (x.due_date <= d) desc nulls last, x.o) as n
            from unnest(p_ids) with ordinality i(id, k)
            cross join lateral (select q.title, q.due_date, i.k * 100 + row_number() over () as o from private.whatsapp_team_top_tasks(i.id, 10) q) x) t
   where t.n <= 3;
  select string_agg(c.names || case when c.host_id is null then '' when c.host_id = any (p_ids) then case when es then ' (tú le das la bienvenida)' else ' (you welcome them)' end
                                    else case when es then ' (le recibe ' else ' (welcomed by ' end || private.first_name(c.host_id) || ')' end, ', ' order by c.names)
    into v_in from private.comings() c where c.way = 'in' and c.day = d;
  select string_agg(c.names, ', ' order by c.names) into v_out from private.comings() c where c.way = 'out' and c.day = d;

  if coalesce(v_turns, v_tasks, v_in, v_out) is null then return null; end if;
  if v_turns is not null then parts := parts || ((case when es then 'Tus turnos hoy:' else 'Your turns today:' end) || nl || v_turns); end if;
  if v_tasks is not null then parts := parts || ((case when es then 'Tus tareas:' else 'Your tasks:' end) || nl || v_tasks); end if;
  if v_in is not null then parts := parts || ((case when es then 'Llega hoy: ' else 'Arriving today: ' end) || v_in); end if;
  if v_out is not null then parts := parts || ((case when es then 'Se va hoy: ' else 'Leaving today: ' end) || v_out); end if;
  return (case when es then 'Buenos días' else 'Good morning' end) || case when v_name <> '' then ' ' || v_name else '' end || '.'
    || case when p_one_line then ' ' else chr(10) || chr(10) end || array_to_string(parts, case when p_one_line then '. ' else chr(10) || chr(10) end);
end $$;

-- Whoever's time has come and hasn't had today's; never more than three hours late
create or replace function private.whatsapp_day_sweep()
 returns int language plpgsql security definer set search_path to ''
as $$
declare p record; v_local timestamp; v_to text; v_text text; v_ids uuid[]; n int := 0;
begin
  v_local := now() at time zone coalesce((select timezone from public.whatsapp_team_settings where id), 'America/Costa_Rica');
  for p in select * from public.whatsapp_day_people q
            where q.sent_on is distinct from v_local::date and v_local::time >= q.send_at and v_local::time < q.send_at + interval '3 hours'
            for update skip locked loop
    begin
      v_ids := array_remove(array[p.profile_id, p.also_id], null);
      v_to := regexp_replace(private.contact_phone(p.profile_id), '\D', '', 'g');
      v_text := private.whatsapp_day_text(v_ids, p.language, false);
      if coalesce(v_to, '') <> '' and v_text is not null and private.whatsapp_team_may_send(v_to) then
        perform private.whatsapp_team_queue(gen_random_uuid(), v_to, v_text, 'protopia_team_alert', 'en', array[left(private.whatsapp_day_text(v_ids, p.language, true), 900)]);
        n := n + 1;
      end if;
      update public.whatsapp_day_people set sent_on = v_local::date where profile_id = p.profile_id;
    exception when others then raise warning 'my day on whatsapp: %', sqlerrm;
    end;
  end loop;
  return n;
end $$;
revoke all on function private.whatsapp_day_text(uuid[], text, boolean), private.whatsapp_day_sweep() from public, anon, authenticated;
select cron.schedule('protopia-whatsapp-day', '*/10 * * * *', 'select private.whatsapp_day_sweep()');

commit;
