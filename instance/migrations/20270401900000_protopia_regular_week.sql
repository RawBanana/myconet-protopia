-- Protopia: the regular week (/calendar/regular): the standing things that happen every week, in one picture.
--
-- Roux, 28 Dec 2026: "we need to better produce our standard things that happen on a weekly basis … the way they're
-- displayed": co-work 9 to 13 is just a standard, daily movement, the meetings we have. Not a second rota: nobody is
-- assigned here. Who cooks and cleans stays on /schedule, and dated events stay on /calendar.
--
--   regular_sessions   one row for each standing thing: its days, its times and what it is
--     status           regular = it happens · suggested = the team is thinking about it (only the team sees it)
--     every_weeks      2 = every second week
--     starts_on/ends_on  only while these dates run (both included); empty = always
--     program          "Incubator": belongs to a program with its own dates, shown under its name
--     calendar_names   the names the same thing has on the calendar, so the page can tell what is only this week
--
-- Read: public rows by everyone (the calendar shows the same ones), the others by people who have joined, suggestions by
-- the team. Change: admins and the hospitality lead (private.stays_host()), as on the schedule. Safe to run again: the
-- first rows are added only while the table is empty.

create table if not exists public.regular_sessions (
  id              uuid primary key default gen_random_uuid(),
  name            text not null check (length(trim(name)) between 1 and 60),
  about           text check (length(about) <= 240),
  kind            text not null default 'together' check (kind in ('move', 'work', 'together', 'land', 'food')),
  -- ISO days, 1 Monday … 7 Sunday
  days            smallint[] not null check (cardinality(days) between 1 and 7 and days <@ '{1,2,3,4,5,6,7}'::smallint[]),
  starts_at       time not null,
  ends_at         time check (ends_at is null or ends_at > starts_at),
  every_weeks     smallint not null default 1 check (every_weeks between 1 and 4),
  place           text check (length(place) <= 80),
  program         text check (length(trim(program)) between 1 and 40),
  status          text not null default 'suggested' check (status in ('regular', 'suggested')),
  is_public       boolean not null default true,
  starts_on       date,
  ends_on         date,
  calendar_names  text[] not null default '{}',
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  updated_by      uuid references public.user_profiles(id) on delete set null,
  check (ends_on is null or starts_on is null or ends_on >= starts_on)
);

create or replace function private.regular_sessions_stamp()
 returns trigger language plpgsql set search_path to ''
as $$ begin new.updated_at := now(); new.updated_by := (select auth.uid()); return new; end $$;
drop trigger if exists regular_sessions_stamp on public.regular_sessions;
create trigger regular_sessions_stamp before insert or update on public.regular_sessions
  for each row execute function private.regular_sessions_stamp();

alter table public.regular_sessions enable row level security;
revoke all on public.regular_sessions from anon, authenticated;
grant select on public.regular_sessions to anon, authenticated;
grant insert, update, delete on public.regular_sessions to authenticated;

drop policy if exists "regular week: everyone reads the public rows" on public.regular_sessions;
create policy "regular week: everyone reads the public rows" on public.regular_sessions
  for select to anon, authenticated using (status = 'regular' and is_public);
drop policy if exists "regular week: joined people read the rest" on public.regular_sessions;
create policy "regular week: joined people read the rest" on public.regular_sessions
  for select to authenticated using (status = 'regular' and coalesce((select private.my_role()), 'explorer') not in ('explorer', 'guest'));
drop policy if exists "regular week: the team reads and changes everything" on public.regular_sessions;
create policy "regular week: the team reads and changes everything" on public.regular_sessions
  for all to authenticated using ((select private.stays_host())) with check ((select private.stays_host()));

-- What already repeats (the calendar and the schedule board, read 28 Dec 2026), and co-work as Roux set it
insert into public.regular_sessions (name, about, kind, days, starts_at, ends_at, place, status, is_public, ends_on, calendar_names)
select * from (values
  ('Silent meditation', null, 'move', '{1,2,3,4,5}'::smallint[], '06:00'::time, '07:00'::time, null, 'regular', true, null::date, '{}'::text[]),
  ('Morning movement', 'Yoga or another way to move, by whoever leads that day.', 'move', '{1,2,3,4,5}', '07:00', '08:00', null, 'regular', true, null, '{}'),
  ('Breakfast', null, 'food', '{1,2,3,4,5}', '08:00', '08:45', null, 'regular', true, null, '{}'),
  ('Morning sync', 'What’s on today and who needs a hand.', 'together', '{1,2,3,4,5}', '08:45', '09:15', null, 'regular', true, null, '{Morning sync}'),
  ('Co-work', 'Work on your own things, in company. Nobody has to come.', 'work', '{1,2,3,4,5,6,7}', '09:00', '13:00', null, 'regular', true, null, '{Co-work session,Co-work}'),
  ('Natural building', 'Hands in the mud. Come for an hour or the whole morning.', 'land', '{1,4}', '09:00', '13:00', null, 'regular', true, '2027-02-15', '{Natural building workshop}'),
  ('Beautification', 'Fifteen minutes to make the place nicer.', 'land', '{1,3,5}', '09:15', '09:30', null, 'regular', true, null, '{Beautification}'),
  ('Brunch', null, 'food', '{6,7}', '10:30', '11:30', null, 'regular', true, null, '{}'),
  ('Circle leads', null, 'together', '{3}', '12:00', '12:45', null, 'regular', false, null, '{Coherence Session w. Circle Leads}'),
  ('Lunch', null, 'food', '{1,2,3,4,5}', '13:00', '14:00', null, 'regular', true, null, '{}'),
  ('Open afternoon', 'Focus hours: your own work, or whatever is on that day.', 'work', '{1,2,3,4,5}', '14:00', '18:00', null, 'regular', true, null, '{}'),
  ('Garden hour', null, 'land', '{1,2,3,4,5,6,7}', '14:30', '15:30', null, 'regular', true, null, '{}'),
  ('Dinner', null, 'food', '{1,2,3,4,5,6,7}', '18:00', '19:00', null, 'regular', true, null, '{}'),
  ('Town Hall', 'Everyone, once a week: how it’s going and the week ahead.', 'together', '{7}', '19:00', '20:00', null, 'regular', true, null, '{Town Hall}')
) v
where not exists (select 1 from public.regular_sessions);

select count(*) as rows, count(*) filter (where status = 'regular') as regular from public.regular_sessions;
