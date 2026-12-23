-- Protopia: the year in three layers, the core team page, the volunteer limit and "I'm interested"
-- (Roux, 21 Dec 2026, after the core team meeting; Roux approved the plan of the same day).
--
--   year_items      a program or event in the year. layer: open_space (the rhythm that always runs), flagship (ours),
--                   outside (someone else hosts). status: idea -> held -> confirmed, or dropped.
--                   Confirmed puts it on the public calendar; leaving Confirmed takes that calendar entry away again.
--   year_interest   people who tapped "I'm interested" on an idea the team opened for it (/coming-up)
--   core_roles, core_role_people   who leads a role, who can stand in, and whether it needs someone on site
--   stays_volunteer_limit          community_settings.volunteer_limit (4): Approve warns above it, and never blocks
--
-- Who: the team (admins, circle and task leads, the hospitality lead) reads the year and the core team. Leads add ideas
-- and change them; only admins hold, confirm or say yes. Only admins change roles. Emails of interested people: admins.
-- Everyone else reaches the year only through public.coming_up(), which gives a few columns.
-- Safe to run again.

begin;

create or replace function private.year_team()
 returns boolean language sql stable security definer set search_path to ''
as $$ select coalesce((select private.my_role()) in ('admin', 'circle_lead', 'project_lead'), false) or coalesce((select private.stays_host()), false) $$;
revoke all on function private.year_team() from public, anon;
grant execute on function private.year_team() to authenticated;

-- ── The year ─────────────────────────────────────────────────────────────────
create table if not exists public.year_items (
  id              uuid primary key default gen_random_uuid(),
  title           text not null check (length(btrim(title)) between 1 and 120),
  -- What people read on the calendar and on Coming up
  blurb           text check (length(blurb) <= 600),
  -- For the team only
  notes           text check (length(notes) <= 4000),
  layer           text not null default 'flagship' check (layer in ('open_space', 'flagship', 'outside')),
  status          text not null default 'idea' check (status in ('idea', 'held', 'confirmed', 'dropped')),
  -- Both days included. An idea can have only a month in mind ("September"), or nothing yet
  starts_on       date,
  ends_on         date,
  when_text       text check (length(when_text) <= 60),
  decide_by       date,
  lead_id         uuid references public.user_profiles(id) on delete set null,
  -- Someone with no account, such as an outside organiser
  lead_name       text check (length(btrim(lead_name)) between 1 and 80),
  people          int check (people between 1 and 500),
  price           text check (length(price) <= 120),
  yes_by          uuid references public.user_profiles(id) on delete set null,
  yes_at          timestamptz,
  interest_open   boolean not null default false,
  -- The calendar entry. own_event: made here when it was confirmed, so ours to change and take away
  event_id        uuid references public.events(id) on delete set null,
  own_event       boolean not null default false,
  created_at      timestamptz not null default now(),
  created_by      uuid default auth.uid() references public.user_profiles(id) on delete set null,
  updated_at      timestamptz not null default now(),
  updated_by      uuid references public.user_profiles(id) on delete set null,
  constraint year_items_days_in_order check (ends_on is null or (starts_on is not null and ends_on >= starts_on)),
  constraint year_items_dates_when_held check (status in ('idea', 'dropped') or (starts_on is not null and ends_on is not null))
);
create index if not exists year_items_days on public.year_items (starts_on, ends_on);
comment on table public.year_items is 'The year in layers (/calendar/year): programs and events from idea to confirmed';

create or replace function private.year_items_guard()
 returns trigger language plpgsql security definer set search_path to ''
as $$
declare
  me uuid := (select auth.uid());
  -- No signed-in person: the SQL editor or the server
  admin boolean := me is null or coalesce((select private.my_role()) = 'admin', false);
  was text := case when tg_op = 'UPDATE' then old.status else 'idea' end;
begin
  -- Our own follow-up writes (the calendar trigger, an event deleted under an item) aren't a person's change
  if pg_trigger_depth() > 1 then return new; end if;
  if not admin then
    if new.status in ('held', 'confirmed') and new.status is distinct from was then
      raise exception 'Only an admin can hold or confirm dates.' using errcode = '42501';
    end if;
    if tg_op = 'UPDATE' and old.status in ('held', 'confirmed') then
      raise exception 'These dates are held. Ask an admin to change them.' using errcode = '42501';
    end if;
    if (tg_op = 'INSERT' and new.yes_at is not null) or (tg_op = 'UPDATE' and new.yes_at is distinct from old.yes_at) then
      raise exception 'Only an admin can say yes to an event.' using errcode = '42501';
    end if;
  end if;
  if tg_op = 'UPDATE' then
    new.updated_at := now();
    new.updated_by := me;
    new.created_at := old.created_at;
    new.created_by := old.created_by;
  else
    new.created_by := coalesce(me, new.created_by);
  end if;
  if new.yes_at is null then new.yes_by := null;
  elsif tg_op = 'INSERT' or old.yes_at is null then new.yes_by := coalesce(me, new.yes_by); end if;
  -- The link to the calendar is this trigger's to keep: a person can't point an item at someone else's event
  if me is not null then
    if tg_op = 'UPDATE' then new.event_id := old.event_id; new.own_event := old.own_event;
    else new.event_id := null; new.own_event := false; end if;
  end if;
  return new;
end $$;
drop trigger if exists year_items_guard on public.year_items;
create trigger year_items_guard before insert or update on public.year_items
  for each row execute function private.year_items_guard();

-- Confirmed: on the public calendar, all day from the first day to the last (stored at noon UTC, as feeds do)
create or replace function private.year_items_calendar()
 returns trigger language plpgsql security definer set search_path to ''
as $$
declare
  v_event uuid;
  v_by uuid;
begin
  if tg_op = 'DELETE' then
    if old.own_event and old.event_id is not null then delete from public.events where id = old.event_id; end if;
    return old;
  end if;
  if new.status = 'confirmed' then
    if new.event_id is null then
      v_by := coalesce(new.updated_by, new.created_by, (select id from public.user_profiles where role = 'admin' order by created_at limit 1));
      insert into public.events (title, description, starts_at, ends_at, all_day, kind, is_public, created_by)
      values (new.title, new.blurb, (new.starts_on + time '12:00') at time zone 'UTC', (new.ends_on + time '12:00') at time zone 'UTC', true, 'core', true, v_by)
      returning id into v_event;
      update public.year_items set event_id = v_event, own_event = true where id = new.id;
    elsif new.own_event then
      update public.events
         set title = new.title, description = new.blurb,
             starts_at = (new.starts_on + time '12:00') at time zone 'UTC', ends_at = (new.ends_on + time '12:00') at time zone 'UTC'
       where id = new.event_id
         and (title, description, starts_at, ends_at) is distinct from
             (new.title, new.blurb, (new.starts_on + time '12:00') at time zone 'UTC', (new.ends_on + time '12:00') at time zone 'UTC');
    end if;
  elsif tg_op = 'UPDATE' and new.own_event and new.event_id is not null then
    delete from public.events where id = new.event_id;  -- event_id goes null with it
    update public.year_items set own_event = false where id = new.id;
  end if;
  return new;
end $$;
drop trigger if exists year_items_calendar on public.year_items;
create trigger year_items_calendar after insert or update or delete on public.year_items
  for each row when (pg_trigger_depth() = 0) execute function private.year_items_calendar();

alter table public.year_items enable row level security;
revoke all on public.year_items from anon, authenticated;
grant select, insert, update, delete on public.year_items to authenticated;
grant all on public.year_items to service_role;
drop policy if exists "year: the team reads" on public.year_items;
create policy "year: the team reads" on public.year_items for select to authenticated using ((select private.year_team()));
drop policy if exists "year: the team adds" on public.year_items;
create policy "year: the team adds" on public.year_items for insert to authenticated with check ((select private.year_team()));
drop policy if exists "year: the team changes" on public.year_items;
create policy "year: the team changes" on public.year_items for update to authenticated
  using ((select private.year_team())) with check ((select private.year_team()));
drop policy if exists "year: admins delete" on public.year_items;
create policy "year: admins delete" on public.year_items for delete to authenticated using ((select private.my_role()) = 'admin');

-- ── I'm interested ───────────────────────────────────────────────────────────
create table if not exists public.year_interest (
  id          uuid primary key default gen_random_uuid(),
  item_id     uuid not null references public.year_items(id) on delete cascade,
  email       text not null check (length(email) between 3 and 200 and email = lower(btrim(email))),
  name        text check (length(name) <= 80),
  created_at  timestamptz not null default now(),
  unique (item_id, email)
);
alter table public.year_interest enable row level security;
revoke all on public.year_interest from anon, authenticated;
grant select, delete on public.year_interest to authenticated;
grant all on public.year_interest to service_role;
drop policy if exists "interest: admins read" on public.year_interest;
create policy "interest: admins read" on public.year_interest for select to authenticated using ((select private.my_role()) = 'admin');
drop policy if exists "interest: admins delete" on public.year_interest;
create policy "interest: admins delete" on public.year_interest for delete to authenticated using ((select private.my_role()) = 'admin');
-- Added only by the portal's server (/api/coming-up), which checks the item and the limits

-- How many, for the team (no names)
create or replace function public.year_interest_counts()
 returns table (item_id uuid, people int) language sql stable security definer set search_path to ''
as $$ select i.item_id, count(*)::int from public.year_interest i where (select private.year_team()) group by i.item_id $$;
revoke all on function public.year_interest_counts() from public, anon;
grant execute on function public.year_interest_counts() to authenticated;

-- What anyone may read: confirmed and not over, and ideas opened for interest. No lead, notes, price or count
create or replace function public.coming_up()
 returns table (id uuid, title text, blurb text, status text, starts_on date, ends_on date, when_text text, interest_open boolean)
 language sql stable security definer set search_path to ''
as $$
  select y.id, y.title, y.blurb, y.status,
         -- Dates that aren't settled stay with the team: an idea shows only the words the team chose
         case when y.status = 'confirmed' then y.starts_on end, case when y.status = 'confirmed' then y.ends_on end,
         case when y.status <> 'confirmed' then y.when_text end,
         y.interest_open and y.status = 'idea'
    from public.year_items y
   where (y.status = 'confirmed' and y.ends_on >= private.community_today())
      or (y.status = 'idea' and y.interest_open)
   order by (y.status = 'confirmed') desc, y.starts_on nulls last, y.title
$$;
revoke all on function public.coming_up() from public;
grant execute on function public.coming_up() to anon, authenticated, service_role;

-- ── Beds and rooms free, week by week ────────────────────────────────────────
-- The fullest night of each week. A bed or room is taken by a booked stay, or by a room booking with no stay
create or replace function public.year_beds(p_from date, p_weeks int)
 returns table (week_start date, places int, taken int) language sql stable security definer set search_path to ''
as $$
  with item as (select id from public.booking_items where category = 'accommodation' and is_active),
  night as (select (p_from + n)::date as d from generate_series(0, least(greatest(p_weeks, 0), 60) * 7 - 1) n),
  held as (
    select s.item_id, s.check_in as a, s.check_out as z from public.stays s
     where s.item_id is not null and s.stage in ('confirmed', 'deposit_paid', 'fully_paid', 'arriving', 'on_site')
    union all
    select b.item_id, private.booking_day(b.starts_at), private.booking_day(b.ends_at) from public.bookings b
     where b.status = 'confirmed' and not exists (select 1 from public.stays s where s.booking_id = b.id)
  ),
  per_night as (
    select night.d, count(distinct held.item_id)::int as n
      from night left join held on held.a <= night.d and held.z > night.d and held.item_id in (select id from item)
     group by night.d
  )
  select (p_from + ((d - p_from) / 7) * 7)::date, (select count(*)::int from item), max(n)
    from per_night where (select private.year_team()) group by 1 order by 1
$$;
revoke all on function public.year_beds(date, int) from public, anon;
grant execute on function public.year_beds(date, int) to authenticated;

-- ── The core team ────────────────────────────────────────────────────────────
create table if not exists public.core_roles (
  id              uuid primary key default gen_random_uuid(),
  name            text not null check (length(btrim(name)) between 1 and 80),
  what            text check (length(what) <= 600),
  place           text not null default 'either' check (place in ('on_site', 'remote', 'either')),
  -- How many people should be able to stand in
  backups_wanted  smallint not null default 1 check (backups_wanted between 0 and 5),
  -- The core team has said yes to who holds it
  agreed          boolean not null default false,
  sort            int not null default 100,
  updated_at      timestamptz not null default now(),
  updated_by      uuid references public.user_profiles(id) on delete set null
);
create table if not exists public.core_role_people (
  id          uuid primary key default gen_random_uuid(),
  role_id     uuid not null references public.core_roles(id) on delete cascade,
  profile_id  uuid references public.user_profiles(id) on delete cascade,
  name        text check (length(btrim(name)) between 1 and 80),
  part        text not null check (part in ('lead', 'backup', 'helps')),
  check ((profile_id is null) <> (name is null))
);
create unique index if not exists core_role_one_lead on public.core_role_people (role_id) where part = 'lead';
create unique index if not exists core_role_person_once on public.core_role_people (role_id, profile_id) where profile_id is not null;

alter table public.core_roles enable row level security;
alter table public.core_role_people enable row level security;
revoke all on public.core_roles, public.core_role_people from anon, authenticated;
grant select on public.core_roles, public.core_role_people to authenticated;
grant all on public.core_roles, public.core_role_people to service_role;
drop policy if exists "core roles: the team reads" on public.core_roles;
create policy "core roles: the team reads" on public.core_roles for select to authenticated using ((select private.year_team()));
drop policy if exists "core role people: the team reads" on public.core_role_people;
create policy "core role people: the team reads" on public.core_role_people for select to authenticated using ((select private.year_team()));

-- A role and its people are saved together or not at all. p_people: [{"profile_id": …, "name": …, "part": …}]
create or replace function public.core_role_save(p_id uuid, p_name text, p_what text, p_place text, p_backups_wanted int, p_agreed boolean, p_people jsonb)
 returns uuid language plpgsql security definer set search_path to ''
as $$
declare v_id uuid;
begin
  if not coalesce((select private.my_role()) = 'admin', false) then
    raise exception 'Only admins change the core team''s roles.' using errcode = '42501';
  end if;
  if p_id is null then
    insert into public.core_roles (name, what, place, backups_wanted, agreed, sort, updated_by)
    values (btrim(p_name), nullif(btrim(p_what), ''), p_place, p_backups_wanted, p_agreed,
            coalesce((select max(sort) from public.core_roles), 0) + 10, (select auth.uid()))
    returning id into v_id;
  else
    update public.core_roles set name = btrim(p_name), what = nullif(btrim(p_what), ''), place = p_place,
           backups_wanted = p_backups_wanted, agreed = p_agreed, updated_at = now(), updated_by = (select auth.uid())
     where id = p_id returning id into v_id;
    if v_id is null then raise exception 'That role is gone.' using errcode = 'P0002'; end if;
    delete from public.core_role_people where role_id = v_id;
  end if;
  insert into public.core_role_people (role_id, profile_id, name, part)
  select v_id, x.profile_id, case when x.profile_id is null then btrim(x.name) end, x.part
    from jsonb_to_recordset(coalesce(p_people, '[]'::jsonb)) as x(profile_id uuid, name text, part text);
  return v_id;
end $$;
create or replace function public.core_role_delete(p_id uuid)
 returns void language plpgsql security definer set search_path to ''
as $$
begin
  if not coalesce((select private.my_role()) = 'admin', false) then
    raise exception 'Only admins change the core team''s roles.' using errcode = '42501';
  end if;
  delete from public.core_roles where id = p_id;
end $$;
revoke all on function public.core_role_save(uuid, text, text, text, int, boolean, jsonb), public.core_role_delete(uuid) from public, anon;
grant execute on function public.core_role_save(uuid, text, text, text, int, boolean, jsonb), public.core_role_delete(uuid) to authenticated;

-- The nights someone is here: booked stays, the team's word (presence), less trips away logged on the schedule
create or replace function private.core_nights(p_profile uuid, p_from date, p_days int)
 returns setof date language plpgsql stable security definer set search_path to ''
as $$
declare
  d date;
  has_schedule boolean := to_regclass('public.schedule_days_off') is not null;
  gone boolean;
begin
  for d in select (p_from + n)::date from generate_series(0, p_days - 1) n loop
    continue when exists (select 1 from public.presence p where p.profile_id = p_profile
      and (p.presence = 'test' or (p.presence = 'away' and p.starts_on <= d and (p.ends_on is null or p.ends_on > d))));
    if has_schedule then
      select exists (select 1 from public.schedule_days_off o where o.profile_id = p_profile and o.kind = 'away' and d between o.starts_on and o.ends_on) into gone;
      continue when gone;
    end if;
    if exists (select 1 from public.presence p where p.profile_id = p_profile and p.presence = 'on_site' and p.starts_on <= d and (p.ends_on is null or p.ends_on > d))
       or exists (select 1 from public.stays s join public.stay_people sp on sp.stay_id = s.id
                   where sp.profile_id = p_profile and s.stage in ('confirmed', 'deposit_paid', 'fully_paid', 'arriving', 'on_site')
                     and s.check_in <= d and s.check_out > d) then
      return next d;
    end if;
  end loop;
end $$;
revoke all on function private.core_nights(uuid, date, int) from public, anon, authenticated;

-- For each role that needs someone on site: the stretches with neither its lead nor a backup here.
-- `unsure`: someone on it has no account, so their dates can't be read. Nobody named at all: no rows (the page says so)
create or replace function public.core_cover(p_days int default 180)
 returns table (role_id uuid, gap_from date, gap_to date, unsure boolean) language sql stable security definer set search_path to ''
as $$
  with span as (select private.community_today() as a, least(greatest(p_days, 1), 400) as n),
  named as (
    select r.id, p.profile_id, p.name from public.core_roles r join public.core_role_people p on p.role_id = r.id
     where r.place = 'on_site' and p.part in ('lead', 'backup') and (select private.year_team())
  ),
  here as (
    select distinct named.id, h.d from (select distinct profile_id from named where profile_id is not null) who
      cross join span cross join lateral private.core_nights(who.profile_id, span.a, span.n) as h(d)
      join named on named.profile_id = who.profile_id
  ),
  missing as (
    select r.id, g.d, g.d - (row_number() over (partition by r.id order by g.d))::int as grp
      from (select distinct id from named) r cross join span
      cross join lateral (select (span.a + n)::date as d from generate_series(0, span.n - 1) n) g
     where not exists (select 1 from here where here.id = r.id and here.d = g.d)
  )
  select m.id, min(m.d), max(m.d), exists (select 1 from named where named.id = m.id and named.name is not null)
    from missing m group by m.id, m.grp order by 1, 2
$$;
revoke all on function public.core_cover(int) from public, anon;
grant execute on function public.core_cover(int) to authenticated;

-- ── The volunteer limit ──────────────────────────────────────────────────────
alter table public.community_settings add column if not exists volunteer_limit smallint check (volunteer_limit between 0 and 100);
update public.community_settings set volunteer_limit = 4 where id and volunteer_limit is null;
comment on column public.community_settings.volunteer_limit is 'Approving a volunteer above this many on one night shows a warning; null: no limit';

-- A volunteer as People shows it (m20-stays/lib/guest-type.ts): the team's type, else 10 or more hours a week.
-- For a stay that is one: the most volunteers on any of its nights, this stay included, and the nights over the limit
create or replace function public.stay_volunteers(p_stay uuid)
 returns table (max_people int, volunteer_limit int, most int, over_from date, over_to date)
 language sql stable security definer set search_path to ''
as $$
  with v as (
    select s.id, s.check_in, s.check_out, s.stage,
           greatest(1, (select count(*) from public.stay_people p where p.stay_id = s.id and not coalesce(p.is_child, false)))::int as people
      from public.stays s left join public.stay_staff f on f.stay_id = s.id
     where s.check_in is not null and s.check_out is not null
       and coalesce(f.guest_type, case when coalesce(s.hours_per_week, 0) >= 10 then 'volunteer' end) = 'volunteer'
  ),
  me as (select * from v where id = p_stay and (select private.stays_host())),
  lim as (select c.volunteer_limit::int as n from public.community_settings c where c.id),
  nights as (
    select g::date as d, me.people + coalesce((select sum(o.people) from v o where o.id <> me.id
             and o.stage in ('confirmed', 'deposit_paid', 'fully_paid', 'arriving', 'on_site') and o.check_in <= g::date and o.check_out > g::date), 0)::int as n
      from me cross join lateral generate_series(me.check_in, me.check_out - 1, interval '1 day') g
  )
  select (select people from me), lim.n, max(nights.n), min(d) filter (where nights.n > lim.n), max(d) filter (where nights.n > lim.n)
    from nights cross join lim group by lim.n
$$;
revoke all on function public.stay_volunteers(uuid) from public, anon;
grant execute on function public.stay_volunteers(uuid) to authenticated;

commit;

notify pgrst, 'reload schema';
