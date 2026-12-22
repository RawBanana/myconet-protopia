-- Protopia: the weekly schedule follows what kind of stay someone has (run after 20270210900000 and 20270210900100).
--
-- Roux, 21 Dec 2026: people stay for different reasons and have different roles; "if they shouldn't be doing things,
-- they shouldn't be doing things", and that has to be baked into the automatic schedule.
--
--   - Two more stay types next to Guest, Digital nomad, Volunteer, Apprentice and Event: Team (lives and works here)
--     and Staff (paid, comes in for set duties, like Xenia). The team sets them on the stay (stay_staff.guest_type).
--   - schedule_type_rules: one row per stay type: on the rota or not, the most rota slots a week, and which parts of
--     the board the rota may put them on (meal, crew). Seeded so nothing changes: every type on the rota, no limit.
--   - schedule_people gets its own word per person, over the type: a stay type for someone with no stay (Alban, RJ),
--     on the rota or not, and the most slots a week. Empty = follow the type.
--   - A person's type on a day: their own (schedule_people.stay_type), else their stay's (stay_staff.guest_type),
--     else worked out like the portal does (10+ hours a week Volunteer, 28+ nights Digital nomad, else Guest),
--     and Team for someone on site with no stay (the team's word in presence).
--   - Ongoing stays (Roux, 21 Dec: "some people's time might change, some have fixed time; the latest she needs to
--     leave is May"): stays.ongoing marks a stay with no fixed end; its check_out is the latest they'd leave. Time
--     away in between (Carnival for 10–15 days) is schedule_days_off with kind 'away'.
-- Regulars and cells set by hand are never filtered: they are the team's own choice. Safe to run again.

-- ── Team and Staff as stay types ─────────────────────────────────────────────
alter table public.stay_staff drop constraint if exists stay_staff_guest_type_check;
alter table public.stay_staff add constraint stay_staff_guest_type_check
  check (guest_type in ('guest', 'digital_nomad', 'volunteer', 'apprentice', 'event', 'team', 'staff'));

-- ── Ongoing stays ────────────────────────────────────────────────────────────
alter table public.stays add column if not exists ongoing boolean not null default false;
comment on column public.stays.ongoing is 'No fixed end: check_out is the latest they would leave (Roux, 21 Dec 2026)';

-- The team: mark someone's current (or next) stay ongoing, with the latest day they'd leave
create or replace function public.stay_set_ongoing(p_profile uuid, p_ongoing boolean)
 returns void language plpgsql security definer set search_path to ''
as $$
begin
  if not coalesce(private.stays_host(), false) then
    raise exception 'Only admins and the hospitality lead can change a stay' using errcode = '42501';
  end if;
  update public.stays s set ongoing = p_ongoing
   where s.id = (select s2.id from public.stays s2 join public.stay_people p on p.stay_id = s2.id
                  where p.profile_id = p_profile and s2.check_out > private.community_today()
                    and s2.stage in ('confirmed', 'deposit_paid', 'fully_paid', 'arriving', 'on_site')
                  order by s2.check_in limit 1);
end $$;
revoke all on function public.stay_set_ongoing(uuid, boolean) from public, anon;
grant execute on function public.stay_set_ongoing(uuid, boolean) to authenticated;

-- ── Rules per stay type ──────────────────────────────────────────────────────
create table if not exists public.schedule_type_rules (
  stay_type     text primary key check (stay_type in ('guest', 'digital_nomad', 'volunteer', 'apprentice', 'event', 'team', 'staff')),
  in_rota       boolean not null default true,
  -- The most meal and crew slots a week (null: no limit)
  max_per_week  smallint check (max_per_week between 0 and 50),
  -- Which parts of the board the rota may put them on
  sections      text[] not null default '{meal,crew}' check (sections <@ '{meal,crew,role}'::text[]),
  note          text check (length(note) <= 300),
  updated_at    timestamptz not null default now(),
  updated_by    uuid references public.user_profiles(id) on delete set null
);
insert into public.schedule_type_rules (stay_type) values
  ('guest'), ('digital_nomad'), ('volunteer'), ('apprentice'), ('event'), ('team'), ('staff')
on conflict (stay_type) do nothing;

alter table public.schedule_type_rules enable row level security;
revoke all on public.schedule_type_rules from anon;
drop policy if exists "schedule: signed in reads" on public.schedule_type_rules;
create policy "schedule: signed in reads" on public.schedule_type_rules for select to authenticated using (true);
drop policy if exists "schedule: the team changes" on public.schedule_type_rules;
create policy "schedule: the team changes" on public.schedule_type_rules for all to authenticated
  using ((select private.stays_host())) with check ((select private.stays_host()));

-- ── Each person's own word ───────────────────────────────────────────────────
alter table public.schedule_people add column if not exists stay_type text
  check (stay_type in ('guest', 'digital_nomad', 'volunteer', 'apprentice', 'event', 'team', 'staff'));
alter table public.schedule_people add column if not exists max_per_week smallint check (max_per_week between 0 and 50);
-- in_rota: null = follow the type
-- Which kinds of slot this person takes (meal, crew, role), over their type's; null follows the type (Roux, 21 Dec:
-- Roux cooks but isn't on the cleaning crew)
alter table public.schedule_people add column if not exists sections text[]
  check (sections <@ '{meal,crew,role}'::text[]);
-- Duties (by name) this person gets only when nobody else can take them (Roux, 21 Dec: Gonzo works here, so not lunch)
alter table public.schedule_people add column if not exists avoid_duties text[];
-- The light rota: used only after everyone else (with a low weekly most, usually). Per type, and per person over it
alter table public.schedule_type_rules add column if not exists light boolean not null default false;
alter table public.schedule_people add column if not exists light boolean;
alter table public.schedule_people alter column in_rota drop not null;
alter table public.schedule_people alter column in_rota drop default;
-- Rows made before this (board names) said true by default: that now means "follow the type"
update public.schedule_people set in_rota = null where in_rota is true and stay_type is null and max_per_week is null;

-- ── A person's stay type on a day ────────────────────────────────────────────
create or replace function private.schedule_type_of(p_profile uuid, p_day date)
 returns text language sql stable security definer set search_path to ''
as $$
  select coalesce(
    (select sp.stay_type from public.schedule_people sp where sp.profile_id = p_profile),
    (select coalesce(st.guest_type,
                     case when coalesce(s.hours_per_week, 0) >= 10 then 'volunteer'
                          when s.check_out - s.check_in >= 28 then 'digital_nomad'
                          else 'guest' end)
       from public.stays s join public.stay_people p on p.stay_id = s.id
       left join public.stay_staff st on st.stay_id = s.id
      where p.profile_id = p_profile
        and s.stage in ('confirmed', 'deposit_paid', 'fully_paid', 'arriving', 'on_site')
        and s.check_in <= p_day and s.check_out > p_day
      order by s.check_out desc limit 1),
    'team')
$$;
revoke all on function private.schedule_type_of(uuid, date) from public, anon, authenticated;

create or replace function private.schedule_light(p_profile uuid, p_day date)
 returns boolean language sql stable security definer set search_path to ''
as $$
  select coalesce((select sp.light from public.schedule_people sp where sp.profile_id = p_profile),
                  (select r.light from public.schedule_type_rules r where r.stay_type = private.schedule_type_of(p_profile, p_day)),
                  false)
$$;
revoke all on function private.schedule_light(uuid, date) from public, anon, authenticated;

-- May the rota put this person on this part of the board this week?
create or replace function private.schedule_may(p_profile uuid, p_day date, p_section text, p_week date)
 returns boolean language plpgsql stable security definer set search_path to ''
as $$
declare
  v_type text := private.schedule_type_of(p_profile, p_day);
  r public.schedule_type_rules;
  p public.schedule_people;
  v_max int;
begin
  select * into r from public.schedule_type_rules where stay_type = v_type;
  select * into p from public.schedule_people where profile_id = p_profile;
  if not coalesce(p.in_rota, r.in_rota, true) then return false; end if;
  if coalesce(p.sections, r.sections) is not null and not (p_section = any(coalesce(p.sections, r.sections))) then return false; end if;
  v_max := coalesce(p.max_per_week, r.max_per_week);
  if v_max is not null and (select count(*) from public.schedule_slots s join public.schedule_duties x on x.id = s.duty_id
                             where s.week_start = p_week and s.profile_id = p_profile and x.section in ('meal', 'crew')) >= v_max then
    return false;
  end if;
  return true;
end $$;
revoke all on function private.schedule_may(uuid, date, text, date) from public, anon, authenticated;

-- The rota's pick (private.schedule_pick in 20270210900000) asks private.schedule_may. A copy of 20270210900000 from
-- before 21 Dec 19:00 UTC doesn't: run that file again first.
do $$
begin
  if to_regprocedure('private.schedule_pick(date, uuid, date, int)') is null then
    raise exception 'Run instance/migrations/20270210900000_protopia_weekly_schedule.sql again first (it has the rota''s new pick)';
  end if;
end $$;

-- For the team's page: everyone on site that day, their type and where it comes from, and the rota rule that applies
drop function if exists public.schedule_people_on(date);
create or replace function public.schedule_people_on(p_day date)
 returns table (profile_id uuid, name text, until date, ongoing boolean, has_stay boolean, stay_type text, type_set text,
                in_rota boolean, max_per_week smallint, own_in_rota boolean, own_max smallint, board_name text,
                light boolean, own_light boolean, sections text[], own_sections text[], avoid_duties text[])
 language sql stable security definer set search_path to ''
as $$
  select h.profile_id, h.name, h.until,
         coalesce((select s.ongoing from public.stays s join public.stay_people p on p.stay_id = s.id
                    where p.profile_id = h.profile_id and s.check_in <= p_day and s.check_out > p_day
                      and s.stage in ('confirmed', 'deposit_paid', 'fully_paid', 'arriving', 'on_site')
                    order by s.check_out desc limit 1), h.until is null),
         exists (select 1 from public.stays s join public.stay_people p on p.stay_id = s.id
                  where p.profile_id = h.profile_id and s.check_in <= p_day and s.check_out > p_day
                    and s.stage in ('confirmed', 'deposit_paid', 'fully_paid', 'arriving', 'on_site')),
         private.schedule_type_of(h.profile_id, p_day),
         case when sp.stay_type is not null then 'person'
              when exists (select 1 from public.stays s join public.stay_people p on p.stay_id = s.id
                             join public.stay_staff st on st.stay_id = s.id
                            where p.profile_id = h.profile_id and st.guest_type is not null
                              and s.check_in <= p_day and s.check_out > p_day
                              and s.stage in ('confirmed', 'deposit_paid', 'fully_paid', 'arriving', 'on_site')) then 'stay'
              when exists (select 1 from public.stays s join public.stay_people p on p.stay_id = s.id
                            where p.profile_id = h.profile_id and s.check_in <= p_day and s.check_out > p_day
                              and s.stage in ('confirmed', 'deposit_paid', 'fully_paid', 'arriving', 'on_site')) then 'guessed'
              else 'no_stay' end,
         coalesce(sp.in_rota, r.in_rota, true),
         coalesce(sp.max_per_week, r.max_per_week),
         sp.in_rota, sp.max_per_week, sp.board_name,
         coalesce(sp.light, r.light, false), sp.light,
         coalesce(sp.sections, r.sections, '{meal,crew,role}'), sp.sections, coalesce(sp.avoid_duties, '{}')
    from private.schedule_here(p_day) h
    left join public.schedule_people sp on sp.profile_id = h.profile_id
    left join public.schedule_type_rules r on r.stay_type = private.schedule_type_of(h.profile_id, p_day)
   where (select private.stays_host()) and h.profile_id is not null
   order by h.name
$$;
revoke all on function public.schedule_people_on(date) from public, anon;
grant execute on function public.schedule_people_on(date) to authenticated;

comment on table public.schedule_type_rules is 'Weekly schedule: on the rota or not, slots a week and which parts of the board, per stay type';
