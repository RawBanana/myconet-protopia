-- Protopia: the weekly schedule (the whiteboard in the kitchen), in the portal at /schedule.
--
-- Roux, 21 Dec 2026: the board is updated every Sunday by hand. Put it in the portal as core infrastructure: on Sunday
-- the next week is already there, anyone can look at the weeks ahead, it knows who is here from the people on site
-- (stay dates), and it is configurable because the roles change as we learn. Changes are raised in person for now; the
-- team edits a cell by hand. Later the onboarding interview steers who does what (schedule_duties.skills,
-- schedule_people.likes are kept for that and are not read yet).
--
--   schedule_settings   one row: on/off, the day next week is published (6 = Saturday, so it's up by Sunday), how
--                       many weeks ahead are drafted
--   schedule_duties     the board's rows: meals, the cleaning crew, the numbered roles. Name, times, which days, how
--                       many people a day, and whether the portal fills it from who's on site (auto_fill)
--   schedule_regulars   standing assignments ("Ava, dorm bathroom lead, Mon Wed Fri"). With a profile they count only
--                       on days that person is on site; with a name only (Xenia, who cooks) they always count
--   schedule_people     per person: the name on the board, left out of the automatic rota (in_rota = false), and
--                       notes for later
--   schedule_days_off   anyone's days off, or time away (not on site at all) (Roux, 21 Dec: "Xenia is taking Christmas off, so we'll need people to make the
--                       meals"): they aren't put on anything those days, and their regular duties are covered from who
--                       is on site
--   schedule_weeks      a week (its Monday): draft or published. A published week stays as it is; drafts are
--                       rebuilt every night so arrivals and departures show
--   schedule_slots      who does what on which day: from a regular, filled automatically, or set by hand. Hand slots
--                       survive every rebuild
--
-- Who is on site on a day: private.on_site_on(day), the same rule as private.on_site_now() (member tiers,
-- supabase/migrations/20270108000000_member_tiers.sql): booked stays whose nights cover the day, room bookings with no
-- stay, and the team's word in public.presence (on site / away / test) on that day.
--
-- Everyone signed in reads the schedule; admins and the hospitality lead change it. Cron: every day at 12:00 UTC
-- (06:00 Costa Rica) private.schedule_sweep() rebuilds the drafts and, from the publish day on, publishes next week.
-- Safe to run again.

-- ── Tables ───────────────────────────────────────────────────────────────────
create table if not exists public.schedule_settings (
  id           boolean primary key default true check (id),
  is_on        boolean not null default true,
  -- ISO day of the week (1 Monday … 7 Sunday) from which next week is published
  publish_dow  smallint not null default 6 check (publish_dow between 1 and 7),
  -- Weeks after this one that are drafted (and readable) ahead
  weeks_ahead  smallint not null default 4 check (weeks_ahead between 1 and 12),
  updated_at   timestamptz not null default now(),
  updated_by   uuid references public.user_profiles(id) on delete set null
);
insert into public.schedule_settings (id) values (true) on conflict (id) do nothing;

create table if not exists public.schedule_duties (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (length(trim(name)) between 1 and 60),
  -- meals and the cleaning crew go on top of the board; roles are the numbered list under them
  section     text not null default 'role' check (section in ('meal', 'crew', 'role')),
  -- "Start 16h · Ready 18h", "3x a week", "as needed"
  times       text check (length(times) <= 60),
  note        text check (length(note) <= 300),
  -- ISO days it runs (1 Monday … 7 Sunday); empty = as needed, shown without days
  days        smallint[] not null default '{1,2,3,4,5,6,7}' check (days <@ '{1,2,3,4,5,6,7}'::smallint[]),
  per_day     smallint not null default 1 check (per_day between 0 and 20),
  -- How many people stand in for each regular who is off or away (Roux: "if Xenia's not here, breakfast needs 2")
  cover       smallint not null default 1 check (cover between 0 and 10),
  auto_fill   boolean not null default false,
  sort        int not null default 100,
  active      boolean not null default true,
  -- For the onboarding interview later: what this asks for ("cooking", "gardening")
  skills      text[] not null default '{}',
  circle      text references public.circles(slug) on update cascade on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  updated_by  uuid references public.user_profiles(id) on delete set null
);

alter table public.schedule_duties add column if not exists cover smallint not null default 1 check (cover between 0 and 10);

create table if not exists public.schedule_regulars (
  id          uuid primary key default gen_random_uuid(),
  duty_id     uuid not null references public.schedule_duties(id) on delete cascade,
  profile_id  uuid references public.user_profiles(id) on delete cascade,
  -- As shown on the board; for someone with no profile, the only way to know them
  name        text not null check (length(trim(name)) between 1 and 60),
  days        smallint[] not null default '{1,2,3,4,5,6,7}' check (days <@ '{1,2,3,4,5,6,7}'::smallint[]),
  starts_on   date,
  ends_on     date,
  note        text check (length(note) <= 200),
  created_at  timestamptz not null default now(),
  updated_by  uuid references public.user_profiles(id) on delete set null,
  check (ends_on is null or starts_on is null or ends_on > starts_on)
);
create index if not exists schedule_regulars_duty on public.schedule_regulars (duty_id);

create table if not exists public.schedule_people (
  profile_id  uuid primary key references public.user_profiles(id) on delete cascade,
  in_rota     boolean not null default true,
  -- The name the board uses when it isn't their first name ("Roux", "RJ", "Sebas")
  board_name  text check (length(trim(board_name)) between 1 and 30),
  -- For the onboarding interview later: what they'd like to do and are good at
  likes       text[] not null default '{}',
  note        text check (length(note) <= 300),
  updated_at  timestamptz not null default now(),
  updated_by  uuid references public.user_profiles(id) on delete set null
);

create table if not exists public.schedule_days_off (
  id          uuid primary key default gen_random_uuid(),
  profile_id  uuid references public.user_profiles(id) on delete cascade,
  -- As on the board; matches regulars and slots by name too (Xenia has no profile)
  name        text not null check (length(trim(name)) between 1 and 60),
  -- off: here but not on the schedule (a day off) · away: not on site at all (Carnival for two weeks)
  kind        text not null default 'off' check (kind in ('off', 'away')),
  -- Both days included: Thursday and Friday off is 24 to 25
  starts_on   date not null,
  ends_on     date not null,
  note        text check (length(note) <= 200),
  created_at  timestamptz not null default now(),
  created_by  uuid references public.user_profiles(id) on delete set null,
  check (ends_on >= starts_on)
);
alter table public.schedule_days_off add column if not exists kind text not null default 'off' check (kind in ('off', 'away'));
create index if not exists schedule_days_off_when on public.schedule_days_off (starts_on, ends_on);

create table if not exists public.schedule_weeks (
  week_start    date primary key check (extract(isodow from week_start) = 1),
  status        text not null default 'draft' check (status in ('draft', 'published')),
  built_at      timestamptz,
  published_at  timestamptz,
  published_by  uuid references public.user_profiles(id) on delete set null,
  note          text check (length(note) <= 500)
);

create table if not exists public.schedule_slots (
  id          uuid primary key default gen_random_uuid(),
  day         date not null,
  week_start  date not null,
  duty_id     uuid not null references public.schedule_duties(id) on delete cascade,
  profile_id  uuid references public.user_profiles(id) on delete set null,
  name        text not null check (length(trim(name)) between 1 and 60),
  source      text not null check (source in ('regular', 'auto', 'hand')),
  created_at  timestamptz not null default now(),
  created_by  uuid references public.user_profiles(id) on delete set null,
  check (week_start = day - (extract(isodow from day)::int - 1))
);
create unique index if not exists schedule_slots_one on public.schedule_slots (day, duty_id, lower(name));
create index if not exists schedule_slots_week on public.schedule_slots (week_start);

-- ── Who may read and change ──────────────────────────────────────────────────
alter table public.schedule_settings enable row level security;
alter table public.schedule_duties enable row level security;
alter table public.schedule_regulars enable row level security;
alter table public.schedule_people enable row level security;
alter table public.schedule_weeks enable row level security;
alter table public.schedule_days_off enable row level security;
alter table public.schedule_slots enable row level security;
revoke all on public.schedule_settings, public.schedule_duties, public.schedule_regulars, public.schedule_people,
  public.schedule_weeks, public.schedule_slots, public.schedule_days_off from anon;

do $$
declare t text;
begin
  foreach t in array array['schedule_settings', 'schedule_duties', 'schedule_regulars', 'schedule_weeks', 'schedule_slots', 'schedule_days_off'] loop
    execute format('drop policy if exists "schedule: signed in reads" on public.%I', t);
    execute format('create policy "schedule: signed in reads" on public.%I for select to authenticated using (true)', t);
  end loop;
  foreach t in array array['schedule_settings', 'schedule_duties', 'schedule_regulars', 'schedule_people', 'schedule_weeks', 'schedule_slots', 'schedule_days_off'] loop
    execute format('drop policy if exists "schedule: the team changes" on public.%I', t);
    execute format('create policy "schedule: the team changes" on public.%I for all to authenticated '
      'using ((select private.stays_host())) with check ((select private.stays_host()))', t);
  end loop;
end $$;

-- ── Who is on site on a day ──────────────────────────────────────────────────
-- private.on_site_now() for any day: one row per person, profile_id null for a companion with no profile.
create or replace function private.on_site_on(p_day date)
 returns table (profile_id uuid, person_id uuid, first_name text, last_name text, is_child boolean, until date)
 language sql stable security definer set search_path to ''
as $$
  with rows as (
    select p.profile_id, p.id as person_id, p.first_name, p.last_name, p.is_child, s.check_out as until
      from public.stays s join public.stay_people p on p.stay_id = s.id
     where s.stage in ('confirmed', 'deposit_paid', 'fully_paid', 'arriving', 'on_site')
       and s.check_in <= p_day and s.check_out > p_day
    union all
    select b.user_id, null, null, null, false, private.booking_day(b.ends_at)
      from public.bookings b join public.booking_items i on i.id = b.item_id
     where i.category = 'accommodation' and b.status = 'confirmed'
       and private.booking_day(b.starts_at) <= p_day and private.booking_day(b.ends_at) > p_day
       and not exists (select 1 from public.stays s where s.booking_id = b.id)
  ),
  said as (
    select t.profile_id, t.presence, t.ends_on from public.presence t
     where t.presence = 'test' or (t.starts_on <= p_day and (t.ends_on is null or t.ends_on > p_day))
  )
  select distinct on (coalesce(r.profile_id, r.person_id)) r.profile_id, r.person_id, r.first_name, r.last_name, r.is_child, r.until
    from (
      select * from rows
       where rows.profile_id is null
          or not exists (select 1 from said s where s.profile_id = rows.profile_id and s.presence in ('away', 'test'))
      union all
      select s.profile_id, null, null, null, false, s.ends_on from said s where s.presence = 'on_site'
    ) r
   order by coalesce(r.profile_id, r.person_id), r.until desc nulls first
$$;
revoke all on function private.on_site_on(date) from public, anon, authenticated;

-- Adults on site on a day, with the name the board uses (schedule_people.board_name, else first name, else username);
-- arriving: not here the day before (they aren't put on the rota on the day they arrive)
create or replace function private.schedule_here(p_day date)
 returns table (profile_id uuid, name text, until date, arriving boolean)
 language sql stable security definer set search_path to ''
as $$
  select o.profile_id,
         coalesce(nullif(trim(sp.board_name), ''), nullif(trim(u.first_name), ''), nullif(trim(o.first_name), ''), u.username, 'Guest') as name,
         o.until,
         not exists (select 1 from private.on_site_on(p_day - 1) y
                      where coalesce(y.profile_id, y.person_id) = coalesce(o.profile_id, o.person_id)) as arriving
    from private.on_site_on(p_day) o
    left join public.user_profiles u on u.id = o.profile_id
    left join public.schedule_people sp on sp.profile_id = o.profile_id
   where not o.is_child
     -- away (schedule_days_off.kind): not on site those days, whatever the stay says
     and not exists (select 1 from public.schedule_days_off a
                      where a.kind = 'away' and p_day between a.starts_on and a.ends_on
                        and (a.profile_id = o.profile_id
                             or lower(trim(a.name)) = lower(coalesce(nullif(trim(sp.board_name), ''), nullif(trim(u.first_name), ''), o.first_name))))
$$;
revoke all on function private.schedule_here(date) from public, anon, authenticated;

-- For the page: who is on site each day from p_from to p_to (first names only), for everyone signed in
drop function if exists public.schedule_on_site(date, date);
create or replace function public.schedule_on_site(p_from date, p_to date)
 returns table (day date, profile_id uuid, name text, until date)
 language sql stable security definer set search_path to ''
as $$
  select d::date, h.profile_id, h.name, h.until
    from generate_series(p_from, least(p_to, p_from + 90), interval '1 day') d,
         lateral private.schedule_here(d::date) h
   where (select auth.uid()) is not null
   order by 1, 3
$$;
revoke all on function public.schedule_on_site(date, date) from public, anon;
grant execute on function public.schedule_on_site(date, date) to authenticated;

-- Is this person (by profile, else by name) off on that day?
create or replace function private.schedule_is_off(p_day date, p_profile uuid, p_name text)
 returns boolean language sql stable security definer set search_path to ''
as $$
  select exists (select 1 from public.schedule_days_off o
                  where p_day between o.starts_on and o.ends_on
                    and ((p_profile is not null and o.profile_id = p_profile) or lower(trim(o.name)) = lower(trim(p_name))))
$$;
revoke all on function private.schedule_is_off(date, uuid, text) from public, anon, authenticated;

-- ── Building a week ──────────────────────────────────────────────────────────
-- Who the rota picks for one duty on one day: people on site who aren't off or away, not on the day they arrive, whose
-- stay type and own word allow it (private.schedule_may, 20270210900200), not already in that cell; the fewest meal or
-- crew slots that day first, then not the same duty the day before, then the fewest rota slots this week. Ties are
-- broken by a hash of the person and the day, so the same people give the same week.
-- Who may take a slot by stay type is private.schedule_may (20270210900200). Until that runs, everyone may; made only
-- when missing, so running this file again never undoes the stay-type rules.
do $$
begin
  if to_regprocedure('private.schedule_may(uuid,date,text,date)') is null then
    execute $f$create function private.schedule_may(p_profile uuid, p_day date, p_section text, p_week date)
      returns boolean language sql stable set search_path to '' as 'select true'$f$;
    execute 'revoke all on function private.schedule_may(uuid, date, text, date) from public, anon, authenticated';
  end if;
  -- likewise each person's stay type (20270210900200)
  if to_regprocedure('private.schedule_type_of(uuid,date)') is null then
    execute $f$create function private.schedule_type_of(p_profile uuid, p_day date)
      returns text language sql stable set search_path to '' as 'select null::text'$f$;
    execute 'revoke all on function private.schedule_type_of(uuid, date) from public, anon, authenticated';
  end if;
end $$;

  -- and whether they're on the light rota (used after everyone else)
do $$
begin
  if to_regprocedure('private.schedule_light(uuid,date)') is null then
    execute $f$create function private.schedule_light(p_profile uuid, p_day date)
      returns boolean language sql stable set search_path to '' as 'select false'$f$;
    execute 'revoke all on function private.schedule_light(uuid, date) from public, anon, authenticated';
  end if;
end $$;

-- Duties someone gets only when nobody else can (also in 20270210900200, which documents it)
alter table public.schedule_people add column if not exists avoid_duties text[];

-- How many seats a duty has on a day: the size set for that week (public.schedule_crew_weeks, 20270227900000), else
-- the duty's own number a day. Read through EXECUTE so this file runs before that table exists.
create or replace function private.schedule_seats(p_duty uuid, p_day date)
 returns int language plpgsql stable security definer set search_path to ''
as $$
declare v int;
begin
  if to_regclass('public.schedule_crew_weeks') is not null then
    execute 'select size from public.schedule_crew_weeks where duty_id = $1 and week_start = $2'
      into v using p_duty, p_day - (extract(isodow from p_day)::int - 1);
  end if;
  return coalesce(v, (select per_day from public.schedule_duties where id = p_duty));
end $$;
revoke all on function private.schedule_seats(uuid, date) from public, anon, authenticated;

create or replace function private.schedule_pick(p_day date, p_duty uuid, p_week date, p_n int)
 returns table (profile_id uuid, name text)
 language plpgsql stable security definer set search_path to ''
as $$
begin
  return query
  select h.profile_id, h.name
    from private.schedule_here(p_day) h, public.schedule_duties d
   where d.id = p_duty and p_n > 0
     and h.profile_id is not null and not h.arriving
     -- never the same duty two days running (Roux, 21 Dec): not the day before, not the day after
     and not exists (select 1 from public.schedule_slots s
                      where s.duty_id = d.id and (s.day = p_day - 1 or (s.day = p_day + 1 and s.week_start = p_week))
                        and (s.profile_id = h.profile_id or lower(s.name) = lower(h.name)))
     -- never two meals in one day (Roux, 21 Dec: not lunch and dinner)
     and (d.section <> 'meal'
          or not exists (select 1 from public.schedule_slots s join public.schedule_duties x on x.id = s.duty_id
                          where s.day = p_day and x.section = 'meal'
                            and (s.profile_id = h.profile_id or lower(s.name) = lower(h.name))))
     -- someone here on two accounts is picked once
     and not exists (select 1 from private.schedule_here(p_day) h2
                      where lower(h2.name) = lower(h.name) and h2.profile_id < h.profile_id and not h2.arriving)
     and not private.schedule_is_off(p_day, h.profile_id, h.name)
     and private.schedule_may(h.profile_id, p_day, d.section, p_week)
     and not exists (select 1 from public.schedule_slots s
                      where s.day = p_day and s.duty_id = d.id and (s.profile_id = h.profile_id or lower(s.name) = lower(h.name)))
   order by
     -- a duty this person avoids (schedule_people.avoid_duties) only when nobody else can take it
     coalesce((select d.name = any(sp.avoid_duties) from public.schedule_people sp where sp.profile_id = h.profile_id), false),
     -- the light rota (by person or by type, set in Team setup; the core team by default) only after everyone else
     coalesce(private.schedule_light(h.profile_id, p_day), false),
     -- by profile or by name: one person with two accounts is still one person
     (select count(*) from public.schedule_slots s join public.schedule_duties x on x.id = s.duty_id
       where s.day = p_day and (s.profile_id = h.profile_id or lower(s.name) = lower(h.name)) and x.section in ('meal', 'crew')),
     (select count(*) from public.schedule_slots s
       where s.day = p_day - 1 and s.duty_id = d.id and (s.profile_id = h.profile_id or lower(s.name) = lower(h.name))),
     (select count(*) from public.schedule_slots s join public.schedule_duties x on x.id = s.duty_id
       where s.week_start = p_week and (s.profile_id = h.profile_id or lower(s.name) = lower(h.name)) and x.section in ('meal', 'crew')),
     md5(h.profile_id::text || p_day::text || d.id::text)
   limit greatest(p_n, 0);
end $$;
revoke all on function private.schedule_pick(date, uuid, date, int) from public, anon, authenticated;

-- Someone on a slot who isn't here that day any more (left early, away, a day off): their place goes to the rota's
-- pick, in any cell, set by hand too, so a published week stays right as plans change. Others in the cell stay.
create or replace function private.schedule_mend(p_week date, p_from date)
 returns int language plpgsql security definer set search_path to ''
as $$
declare
  s record;
  v_made int := 0;
  v_n int;
begin
  for s in
    select sl.* from public.schedule_slots sl
     where sl.week_start = p_week and sl.day >= p_from and sl.profile_id is not null
       and (not exists (select 1 from private.schedule_here(sl.day) h where h.profile_id = sl.profile_id)
            or private.schedule_is_off(sl.day, sl.profile_id, sl.name))
     order by sl.day
  loop
    delete from public.schedule_slots where id = s.id;
    insert into public.schedule_slots (day, week_start, duty_id, profile_id, name, source)
    select s.day, p_week, s.duty_id, k.profile_id, k.name, 'auto' from private.schedule_pick(s.day, s.duty_id, p_week, 1) k
    on conflict do nothing;
    get diagnostics v_n = row_count; v_made := v_made + v_n;
  end loop;
  return v_made;
end $$;
revoke all on function private.schedule_mend(date, date) from public, anon, authenticated;

-- The rota's rules over slots already made (stay types and people's own word changed since): from p_from on, on meals
-- and crews, someone the rules keep off is replaced, and someone over their most slots a week loses their latest ones.
create or replace function private.schedule_enforce(p_week date, p_from date)
 returns int language plpgsql security definer set search_path to ''
as $$
declare
  s record;
  v_made int := 0;
  v_n int;
begin
  -- stay types come with 20270210900200; on a fresh database the board (0100) fills before they exist
  if to_regclass('public.schedule_type_rules') is null then return 0; end if;
  for s in
    with rota as (
      select sl.*, x.section,
             row_number() over (partition by sl.profile_id order by sl.day, x.sort) as nth
        from public.schedule_slots sl join public.schedule_duties x on x.id = sl.duty_id
       where sl.week_start = p_week and sl.profile_id is not null and x.section in ('meal', 'crew')
         -- a duty that is someone's regular is the team's own choice for them (Xenia is staff, yet cooks): the rules leave it be
         and sl.source <> 'regular'
         and not exists (select 1 from public.schedule_regulars g where g.profile_id = sl.profile_id and g.duty_id = sl.duty_id)
    )
    select r.* from rota r
     left join public.schedule_people pp on pp.profile_id = r.profile_id
     left join public.schedule_type_rules tr on tr.stay_type = private.schedule_type_of(r.profile_id, r.day)
     where r.day >= p_from
       and (not coalesce(pp.in_rota, tr.in_rota, true)
            or (coalesce(pp.sections, tr.sections) is not null and not (r.section = any(coalesce(pp.sections, tr.sections))))
            or r.nth > coalesce(pp.max_per_week, tr.max_per_week, 1000))
     order by r.day desc
  loop
    delete from public.schedule_slots where id = s.id;
    insert into public.schedule_slots (day, week_start, duty_id, profile_id, name, source)
    select s.day, p_week, s.duty_id, k.profile_id, k.name, 'auto' from private.schedule_pick(s.day, s.duty_id, p_week, 1) k
    on conflict do nothing;
    get diagnostics v_n = row_count; v_made := v_made + v_n;
  end loop;

  -- Two meals in one day: the later one (not a regular duty) goes to someone else
  for s in
    select sl.* from public.schedule_slots sl join public.schedule_duties x on x.id = sl.duty_id
     where sl.week_start = p_week and sl.day >= p_from and sl.source <> 'regular' and x.section = 'meal'
       and not exists (select 1 from public.schedule_regulars g where g.profile_id = sl.profile_id and g.duty_id = sl.duty_id)
     order by sl.day, x.sort desc
  loop
    continue when not exists (select 1 from public.schedule_slots y join public.schedule_duties z on z.id = y.duty_id
                               where y.day = s.day and z.section = 'meal' and y.id <> s.id
                                 and (y.profile_id = s.profile_id or lower(y.name) = lower(s.name)));
    delete from public.schedule_slots where id = s.id;
    insert into public.schedule_slots (day, week_start, duty_id, profile_id, name, source)
    select s.day, p_week, s.duty_id, k.profile_id, k.name, 'auto' from private.schedule_pick(s.day, s.duty_id, p_week, 1) k
    on conflict do nothing;
    get diagnostics v_n = row_count; v_made := v_made + v_n;
  end loop;

  -- The same duty two days running: the rota's slot (not one set by hand or a regular) goes to someone else
  for s in
    select sl.* from public.schedule_slots sl join public.schedule_duties x on x.id = sl.duty_id
     where sl.week_start = p_week and sl.day >= p_from and sl.source = 'auto' and x.section in ('meal', 'crew')
     order by sl.day
  loop
    continue when not exists (select 1 from public.schedule_slots y
                               where y.duty_id = s.duty_id and y.day in (s.day - 1, s.day + 1) and y.id <> s.id
                                 and (y.profile_id = s.profile_id or lower(y.name) = lower(s.name)));
    delete from public.schedule_slots where id = s.id;
    insert into public.schedule_slots (day, week_start, duty_id, profile_id, name, source)
    select s.day, p_week, s.duty_id, k.profile_id, k.name, 'auto' from private.schedule_pick(s.day, s.duty_id, p_week, 1) k
    on conflict do nothing;
    get diagnostics v_n = row_count; v_made := v_made + v_n;
  end loop;
  return v_made;
end $$;
revoke all on function private.schedule_enforce(date, date) from public, anon, authenticated;

-- Keeps hand slots, and a cell with one is left as the team set it (but someone in it who is no longer here is
-- replaced: private.schedule_mend). From p_from (default: the whole week) takes away the regular and automatic slots
-- and fills them again: first the regulars who are here and not off, and someone on site covers each regular who
-- is off or not here (on any duty); then, for duties with auto_fill, the rota's pick (private.schedule_pick).
create or replace function private.schedule_fill(p_week date, p_from date default null)
 returns int language plpgsql security definer set search_path to ''
as $$
declare
  v_from date := greatest(p_week, coalesce(p_from, p_week));
  v_day date;
  v_dow int;
  d record;
  r record;
  v_need int;
  v_made int := 0;
  v_cover int;
begin
  if extract(isodow from p_week) <> 1 then
    raise exception 'A week starts on a Monday' using errcode = '22023';
  end if;
  insert into public.schedule_weeks (week_start) values (p_week) on conflict (week_start) do nothing;
  -- A cell with a hand slot keeps everything in it (a replacement put there by private.schedule_mend too)
  delete from public.schedule_slots s
   where s.week_start = p_week and s.day >= v_from and s.source <> 'hand'
     and not exists (select 1 from public.schedule_slots h where h.day = s.day and h.duty_id = s.duty_id and h.source = 'hand');

  for v_day in select g::date from generate_series(v_from, p_week + 6, interval '1 day') g loop
    v_dow := extract(isodow from v_day)::int;

    for d in select * from public.schedule_duties where active and v_dow = any(days) order by sort, name loop
      -- A cell the team set by hand is theirs: nothing added to it
      continue when exists (select 1 from public.schedule_slots s where s.day = v_day and s.duty_id = d.id and s.source = 'hand');
      v_cover := 0;
      for r in select g.* from public.schedule_regulars g
                where g.duty_id = d.id and v_dow = any(g.days)
                  and (g.starts_on is null or g.starts_on <= v_day) and (g.ends_on is null or g.ends_on > v_day)
                order by g.created_at loop
        if private.schedule_is_off(v_day, r.profile_id, r.name)
           or (r.profile_id is not null and not exists (select 1 from private.schedule_here(v_day) h where h.profile_id = r.profile_id)) then
          v_cover := v_cover + 1;
        else
          insert into public.schedule_slots (day, week_start, duty_id, profile_id, name, source)
          values (v_day, p_week, d.id, r.profile_id, trim(r.name), 'regular')
          on conflict do nothing;
          get diagnostics v_need = row_count; v_made := v_made + v_need;
        end if;
      end loop;

      v_need := case when d.auto_fill
                     then private.schedule_seats(d.id, v_day) - (select count(*) from public.schedule_slots s where s.day = v_day and s.duty_id = d.id)
                     else v_cover * d.cover end;
      if v_need > 0 then
        insert into public.schedule_slots (day, week_start, duty_id, profile_id, name, source)
        select v_day, p_week, d.id, k.profile_id, k.name, 'auto' from private.schedule_pick(v_day, d.id, p_week, v_need) k
        on conflict do nothing;
        get diagnostics v_need = row_count; v_made := v_made + v_need;
      end if;
    end loop;
  end loop;

  v_made := v_made + private.schedule_mend(p_week, v_from);
  v_made := v_made + private.schedule_enforce(p_week, v_from);
  update public.schedule_weeks set built_at = now() where week_start = p_week;
  return v_made;
end $$;
revoke all on function private.schedule_fill(date, date) from public, anon, authenticated;

-- The team: build (or rebuild) a week. A published week is only rebuilt from p_from on (default today), so the days
-- already behind us stay as they were.
create or replace function public.schedule_build(p_week date, p_from date default null)
 returns int language plpgsql security definer set search_path to ''
as $$
declare v_status text;
begin
  if not coalesce(private.stays_host(), false) then
    raise exception 'Only admins and the hospitality lead can build the schedule' using errcode = '42501';
  end if;
  select status into v_status from public.schedule_weeks where week_start = p_week;
  return private.schedule_fill(p_week,
    case when v_status = 'published' then greatest(coalesce(p_from, private.community_today()), private.community_today()) else p_from end);
end $$;
revoke all on function public.schedule_build(date, date) from public, anon;
grant execute on function public.schedule_build(date, date) to authenticated;

create or replace function public.schedule_publish(p_week date, p_published boolean default true)
 returns void language plpgsql security definer set search_path to ''
as $$
begin
  if not coalesce(private.stays_host(), false) then
    raise exception 'Only admins and the hospitality lead can publish the schedule' using errcode = '42501';
  end if;
  if not exists (select 1 from public.schedule_slots where week_start = p_week) then
    perform private.schedule_fill(p_week);
  end if;
  insert into public.schedule_weeks (week_start, status, published_at, published_by)
  values (p_week, case when p_published then 'published' else 'draft' end,
          case when p_published then now() end, case when p_published then (select auth.uid()) end)
  on conflict (week_start) do update set status = excluded.status, published_at = excluded.published_at,
    published_by = excluded.published_by;
end $$;
revoke all on function public.schedule_publish(date, boolean) from public, anon;
grant execute on function public.schedule_publish(date, boolean) to authenticated;

-- The team: who does one duty on one day, by name. A name that matches someone on site that day is tied to their
-- profile. Replaces whatever the cell held; these slots are 'hand' and survive rebuilds. An empty list clears the cell.
create or replace function public.schedule_set_cell(p_day date, p_duty uuid, p_names text[])
 returns void language plpgsql security definer set search_path to ''
as $$
declare v_week date := p_day - (extract(isodow from p_day)::int - 1);
begin
  if not coalesce(private.stays_host(), false) then
    raise exception 'Only admins and the hospitality lead can change the schedule' using errcode = '42501';
  end if;
  insert into public.schedule_weeks (week_start) values (v_week) on conflict (week_start) do nothing;
  delete from public.schedule_slots where day = p_day and duty_id = p_duty;
  insert into public.schedule_slots (day, week_start, duty_id, profile_id, name, source, created_by)
  select p_day, v_week, p_duty,
         (select h.profile_id from private.schedule_here(p_day) h where lower(h.name) = lower(trim(n)) limit 1),
         trim(n), 'hand', (select auth.uid())
    from unnest(coalesce(p_names, '{}')) n
   where length(trim(n)) between 1 and 60
  on conflict do nothing;
end $$;
revoke all on function public.schedule_set_cell(date, uuid, text[]) from public, anon;
grant execute on function public.schedule_set_cell(date, uuid, text[]) to authenticated;

-- ── Every day ────────────────────────────────────────────────────────────────
-- Rebuild the drafts ahead (arrivals and departures change them), publish next week from the publish day on, and
-- publish this week if nobody did.
create or replace function private.schedule_sweep()
 returns void language plpgsql security definer set search_path to ''
as $$
declare
  s public.schedule_settings;
  v_today date := private.community_today();
  v_this date := v_today - (extract(isodow from v_today)::int - 1);
  w date;
begin
  select * into s from public.schedule_settings where id;
  if not coalesce(s.is_on, false) then return; end if;

  for w in select (v_this + 7 * k)::date from generate_series(0, s.weeks_ahead) k loop
    if coalesce((select status from public.schedule_weeks where week_start = w), 'draft') = 'draft' then
      if w > v_this or not exists (select 1 from public.schedule_slots where week_start = w) then
        perform private.schedule_fill(w);
      end if;
    end if;
  end loop;

  -- Anyone who left, is away or off since a week was made is replaced, from today on
  for w in select (v_this + 7 * k)::date from generate_series(0, s.weeks_ahead) k loop
    perform private.schedule_mend(w, greatest(w, v_today));
    perform private.schedule_enforce(w, greatest(w, v_today));
  end loop;

  update public.schedule_weeks set status = 'published', published_at = now()
   where status = 'draft'
     and (week_start = v_this or (week_start = v_this + 7 and extract(isodow from v_today) >= s.publish_dow));
end $$;
revoke all on function private.schedule_sweep() from public, anon, authenticated;

select cron.unschedule(jobid) from cron.job where jobname = 'protopia-weekly-schedule';
select cron.schedule('protopia-weekly-schedule', '0 12 * * *', 'select private.schedule_sweep()');

comment on table public.schedule_duties is 'The weekly schedule''s rows (meals, crew, roles): configurable. /schedule';
comment on table public.schedule_slots is 'Who does which duty on which day: regular, auto (from who is on site) or hand';

-- ── The board as it was on 21 Dec 2026 ───────────────────────────────────────
-- Only when there are no duties yet, so running this again never brings back a row the team removed.
do $$
begin
  if exists (select 1 from public.schedule_duties) then return; end if;
  insert into public.schedule_duties (name, section, times, days, per_day, auto_fill, sort, skills) values
    ('Breakfast',                   'meal', 'Start 6h · Ready 9h',      '{1,2,3,4,5}',     1, false, 10, '{cooking}'),
    ('Brunch',                      'meal', 'Start 8h30 · Ready 10h30', '{6,7}',           2, true,  15, '{cooking}'),
    ('Lunch',                       'meal', 'Start 11h · Ready 13h',    '{1,2,3,4,5}',     2, true,  20, '{cooking}'),
    ('Dinner',                      'meal', 'Start 16h · Ready 18h',    '{1,2,3,4,5,6,7}', 3, true,  30, '{cooking}'),
    ('Cleaning crew: kitchen',      'crew', 'All day',                  '{1,2,3,4,5,6,7}', 3, true,  40, '{cleaning}'),
    ('Dorm bathroom lead',          'role', '2 people',                 '{1,2,3,4,5,6}',   1, false, 101, '{cleaning}'),
    ('Garden gnome: chickens + compost', 'role', null,                  '{1,3,5,7}',       2, false, 102, '{gardening}'),
    ('Walkway sweeper',             'role', '3x a week',                '{1,3,5}',         1, false, 103, '{cleaning}'),
    ('Compost toilets: art house',  'role', '3x a week',                '{1,3,5}',         1, false, 104, '{cleaning}'),
    ('Surface overlord',            'role', 'Daily',                    '{1,2,3,4,5,6,7}', 1, false, 105, '{cleaning}'),
    ('Water refill / trash',        'role', 'Daily',                    '{1,2,3,4,5,6,7}', 1, false, 106, '{}'),
    ('Kombucha guide',              'role', 'As needed',                '{}',              1, false, 107, '{fermenting}'),
    ('Sweeping overlord',           'role', 'Daily',                    '{1,2,3,4,5,6,7}', 1, false, 108, '{cleaning}'),
    ('Yoga shala: bathroom + sweep','role', 'Mon Wed Fri',              '{1,3,5}',         1, false, 109, '{cleaning}'),
    ('Hospitality team',            'role', null,                       '{1,2,3,4,5,6,7}', 1, false, 110, '{hosting}');
  update public.schedule_duties set circle = 'kitchen' where section = 'meal' and exists (select 1 from public.circles where slug = 'kitchen');
  update public.schedule_duties set circle = 'hospitality' where name = 'Hospitality team' and exists (select 1 from public.circles where slug = 'hospitality');
end $$;
