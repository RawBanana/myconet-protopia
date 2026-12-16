-- Protopia: automatic WhatsApp questions to circle leads, starting with tomorrow's arrivals. Applied 15 Dec 2026 (Roux's OK).
--
-- Roux (15 Dec 2026): the portal should notice things ("someone new arrives tomorrow") and ask the right lead on
-- WhatsApp; their answer is recorded like any team question (Admin › WhatsApp › Team).
--
-- First rule, arrivals: once a day at arrivals_ask_at (local time), when booked stays start tomorrow, each person on the
-- WhatsApp team list who leads one of arrivals_circles (Hospitality and Cleaning: Vanessa leads Cleaning) is asked:
--   "3 people arrive tomorrow (Thu 17 Dec): Ana, Private room 5 · Ben and 1 more, Dorm. Are their beds ready?"
-- Only people on the team list (with a number) are asked, so leads without a number are skipped. One ask per person,
-- topic and day (whatsapp_team_asks.topic). Off until an admin turns on "Automatic questions" (auto_asks_on).

alter table public.whatsapp_team_settings add column if not exists auto_asks_on boolean not null default false;
alter table public.whatsapp_team_settings add column if not exists arrivals_ask_at time not null default '16:00';
alter table public.whatsapp_team_settings add column if not exists arrivals_circles text[] not null default '{hospitality,cleaning}';

-- What an automatic question is about, e.g. 'arrivals', with for_date the day it is about
alter table public.whatsapp_team_asks add column if not exists topic text check (topic ~ '^[a-z_]{1,40}$');
create unique index if not exists whatsapp_team_asks_one_topic_a_day
  on public.whatsapp_team_asks (user_id, topic, for_date) where topic is not null;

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
    then case when v_people = 1 then 'Mañana llega 1 persona' else 'Mañana llegan ' || v_people || ' personas' end ||
         ' (' || private.whatsapp_team_date(p_day, 'es') || '): ' || v_lines || '. ¿Están listas sus camas?'
    else case when v_people = 1 then '1 person arrives' else v_people || ' people arrive' end ||
         ' tomorrow (' || private.whatsapp_team_date(p_day, 'en') || '): ' || v_lines || '. Are their beds ready?'
  end;
end;
$$;

create or replace function private.whatsapp_team_auto_sweep()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.whatsapp_team_settings;
  p record;
  v_local timestamp;
  v_day date;
  v_text text;
  v_ask uuid;
  v_sent int := 0;
begin
  select * into s from public.whatsapp_team_settings where id;
  if not found or not s.auto_asks_on then return 0; end if;
  v_local := now() at time zone s.timezone;
  if not (v_local::time >= s.arrivals_ask_at and v_local::time < s.arrivals_ask_at + interval '3 hours') then return 0; end if;
  v_day := v_local::date + 1;
  for p in
    select distinct tp.user_id, tp.phone, tp.language,
           coalesce(nullif(trim(up.first_name), ''), 'there') as first_name
    from public.whatsapp_team_people tp
    join public.user_profiles up on up.id = tp.user_id
    join public.circles c on c.slug = any (up.lead_circles) and c.archived_at is null and c.slug = any (s.arrivals_circles)
    where not exists (select 1 from public.whatsapp_team_asks a
                      where a.user_id = tp.user_id and a.topic = 'arrivals' and a.for_date = v_day)
  loop
    begin
      if not private.whatsapp_team_may_send(p.phone) then continue; end if;
      v_text := private.whatsapp_team_arrivals_text(v_day, p.language);
      if v_text is null then return v_sent; end if;
      insert into public.whatsapp_team_asks (kind, topic, user_id, phone, language, body, for_date)
      values ('question', 'arrivals', p.user_id, p.phone, p.language, v_text, v_day)
      returning id into v_ask;
      update public.whatsapp_team_asks
         set message_id = private.whatsapp_team_queue(v_ask, p.phone, v_text, s.template_name, p.language, array[p.first_name, v_text])
       where id = v_ask;
      v_sent := v_sent + 1;
    exception when others then
      raise warning 'whatsapp team arrivals ask for %: %', p.user_id, sqlerrm;
    end;
  end loop;
  return v_sent;
end;
$$;
revoke all on function private.whatsapp_team_auto_sweep() from public, anon, authenticated;

select cron.unschedule('protopia-whatsapp-team-auto') where exists (select 1 from cron.job where jobname = 'protopia-whatsapp-team-auto');
select cron.schedule('protopia-whatsapp-team-auto', '*/10 * * * *', 'select private.whatsapp_team_auto_sweep()');
