-- Protopia: the day before a guest arrives, WhatsApp them the link to join the Protopia WhatsApp community.
--
-- Roux (21 Dec 2026): "auto send the arrivals the link to the whatsapp community 1 day before they arrive so they can
-- join. It can offer them to say hello if they want."
--
-- Every day from community_invite_at (local time) until midnight, each adult on a booked stay that starts tomorrow
-- (stages confirmed..arriving) whose phone is on file (stay_contacts.phone) gets, once per stay:
--   Hi Ana 🌿 We're looking forward to welcoming you to Protopia tomorrow!
--
--   Here's the link to join the Protopia WhatsApp community, where everyone on the land shares what's happening:
--   (community_invite_link)
--
--   Once you're in, feel free to say hello and introduce yourself 👋 See you soon!
-- Running until midnight (not a short window) means a stay confirmed later in the day still gets it.
-- When their 24-hour window is closed the Meta template community_invite_template is used ({{1}} name, {{2}} link).
-- The link is a setting (community_invite_link), edited in Admin › WhatsApp › Team. Off until community_invite_on is set. Test mode applies (whatsapp_team_may_send). Log: whatsapp_community_invites.

alter table public.whatsapp_team_settings add column if not exists community_invite_on boolean not null default false;
alter table public.whatsapp_team_settings add column if not exists community_invite_at time not null default '10:00';
-- The community's invite link, set in Admin › WhatsApp › Team (e.g. https://chat.whatsapp.com/AbC123…). Nothing is sent without one.
alter table public.whatsapp_team_settings add column if not exists community_invite_link text
  check (community_invite_link ~ '^https://chat\.whatsapp\.com/[A-Za-z0-9]+$');
alter table public.whatsapp_team_settings add column if not exists community_invite_lang text not null default 'en'
  check (community_invite_lang in ('en', 'es'));
alter table public.whatsapp_team_settings add column if not exists community_invite_template text not null
  default 'protopia_community_invite' check (community_invite_template ~ '^[a-z0-9_]{1,200}$');

create table if not exists public.whatsapp_community_invites (
  id          uuid primary key default gen_random_uuid(),
  stay_id     uuid not null references public.stays(id) on delete cascade,
  person_id   uuid references public.stay_people(id) on delete set null,
  phone       text not null check (phone ~ '^[0-9]{6,16}$'),
  for_date    date not null,
  body        text not null,
  message_id  uuid,
  created_at  timestamptz not null default now(),
  unique (stay_id, phone)
);
alter table public.whatsapp_community_invites enable row level security;
drop policy if exists "admins read community invites" on public.whatsapp_community_invites;
create policy "admins read community invites" on public.whatsapp_community_invites
  for select to authenticated using (public.is_admin());

create or replace function private.whatsapp_community_invite_text(p_name text, p_link text, p_lang text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case when p_lang = 'es'
    then '¡Hola ' || p_name || E'! 🌿 Te esperamos mañana en Protopia.\n\n' ||
         E'Aquí tienes el enlace para unirte a la comunidad de WhatsApp de Protopia, donde todos compartimos lo que pasa en la tierra:\n' ||
         p_link || E'\n\nCuando entres, si quieres, saluda y preséntate 👋 ¡Hasta pronto!'
    else 'Hi ' || p_name || E' 🌿 We''re looking forward to welcoming you to Protopia tomorrow!\n\n' ||
         E'Here''s the link to join the Protopia WhatsApp community, where everyone on the land shares what''s happening:\n' ||
         p_link || E'\n\nOnce you''re in, feel free to say hello and introduce yourself 👋 See you soon!'
  end
$$;

-- Who would be invited for a day (default: tomorrow), and whether they already were. For admins:
--   select * from public.whatsapp_community_invite_preview();
create or replace function public.whatsapp_community_invite_preview(p_day date default null)
returns table (stay_id uuid, first_name text, phone text, check_in date, already_sent boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_day date;
begin
  if auth.uid() is not null and not public.is_admin() then raise exception 'admins only'; end if;
  v_day := coalesce(p_day, (now() at time zone coalesce((select t.timezone from public.whatsapp_team_settings t where t.id),
                                                       'America/Costa_Rica'))::date + 1);
  return query
    select g.stay_id, g.first_name, g.phone, g.check_in,
           exists (select 1 from public.whatsapp_community_invites i where i.stay_id = g.stay_id and i.phone = g.phone)
    from private.whatsapp_community_invite_guests(v_day) g;
end;
$$;

-- Adults with a phone on a booked stay starting p_day; one row per stay and number
create or replace function private.whatsapp_community_invite_guests(p_day date)
returns table (stay_id uuid, person_id uuid, first_name text, phone text, check_in date)
language sql
stable
security definer
set search_path = ''
as $$
  select distinct on (s.id, regexp_replace(sc.phone, '[^0-9]', '', 'g'))
         s.id, sp.id, trim(sp.first_name), regexp_replace(sc.phone, '[^0-9]', '', 'g'), s.check_in
  from public.stays s
  join public.stay_people sp on sp.stay_id = s.id and not sp.is_child
  join public.stay_contacts sc on sc.person_id = sp.id and sc.phone is not null
  where s.check_in = p_day
    and s.stage in ('confirmed', 'deposit_paid', 'fully_paid', 'arriving')
    and s.closed_as is null
  order by s.id, regexp_replace(sc.phone, '[^0-9]', '', 'g'), sp.is_booker desc, sp.sort_order
$$;

create or replace function private.whatsapp_community_invite_sweep()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.whatsapp_team_settings;
  g record;
  v_local timestamp;
  v_day date;
  v_text text;
  v_row uuid;
  v_sent int := 0;
begin
  select * into s from public.whatsapp_team_settings where id;
  if not found or not s.community_invite_on or s.community_invite_link is null then return 0; end if;
  v_local := now() at time zone s.timezone;
  if v_local::time < s.community_invite_at then return 0; end if;
  v_day := v_local::date + 1;
  for g in select * from private.whatsapp_community_invite_guests(v_day) loop
    begin
      if exists (select 1 from public.whatsapp_community_invites i where i.stay_id = g.stay_id and i.phone = g.phone) then continue; end if;
      if not private.whatsapp_team_may_send(g.phone) then continue; end if;
      v_text := private.whatsapp_community_invite_text(g.first_name, s.community_invite_link, s.community_invite_lang);
      insert into public.whatsapp_community_invites (stay_id, person_id, phone, for_date, body)
      values (g.stay_id, g.person_id, g.phone, v_day, v_text)
      returning id into v_row;
      update public.whatsapp_community_invites
         set message_id = private.whatsapp_team_queue(v_row, g.phone, v_text, s.community_invite_template,
                            s.community_invite_lang, array[g.first_name, s.community_invite_link])
       where id = v_row;
      v_sent := v_sent + 1;
    exception when others then
      raise warning 'whatsapp community invite for stay % (%): %', g.stay_id, g.phone, sqlerrm;
    end;
  end loop;
  return v_sent;
end;
$$;
revoke all on function private.whatsapp_community_invite_sweep() from public, anon, authenticated;
revoke all on function private.whatsapp_community_invite_guests(date) from public, anon, authenticated;
revoke all on function public.whatsapp_community_invite_preview(date) from public, anon;
grant execute on function public.whatsapp_community_invite_preview(date) to authenticated;

select cron.unschedule('protopia-whatsapp-community-invite') where exists (select 1 from cron.job where jobname = 'protopia-whatsapp-community-invite');
select cron.schedule('protopia-whatsapp-community-invite', '*/10 * * * *', 'select private.whatsapp_community_invite_sweep()');
