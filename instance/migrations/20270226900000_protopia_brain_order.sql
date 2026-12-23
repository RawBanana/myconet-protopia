-- Protopia: the order of events says what to do now, what comes next, and what each step unlocks (Roux, 23 Dec 2026).
--
--   brain_steps.layer    path: one step after another. base: what always has to hold underneath. goal: where it leads.
--   brain_steps.effort   how much work it is, in words ("About a day")
--   brain_checks.kind    do: gets the step going, and unlocks the next. result: what it should change, followed after that.
--
-- The work itself stays in Operations: a step points at its project (brain_steps.initiative_id).
-- The camping numbers are counted by private.brain_measure_camping_*(), which the camping part brings.
-- Safe to run again.

begin;
alter table public.brain_steps add column if not exists layer text not null default 'path' check (layer in ('path', 'base', 'goal'));
alter table public.brain_steps add column if not exists effort text check (length(effort) <= 60);
alter table public.brain_checks add column if not exists kind text not null default 'do' check (kind in ('do', 'result'));

insert into public.brain_measures (key, label, unit, better, admin_only, link, sort, hint) values
  ('camping_open',         'Camping can be booked',            '',    'up', false, '/admin/bookings/camping', 61, '1 when guests can book a campsite.'),
  ('camping_listings',     'Websites that list our camping',   '',    'up', false, '/admin/bookings/camping', 62, 'Listings that are live.'),
  ('camping_enquiries_30', 'Camping enquiries, last 30 days',  '',    'up', false, '/admin/bookings/camping', 63, 'People who asked for a campsite or came from a camping listing.'),
  ('camping_nights_30',    'Campsite nights, next 30 days',    '',    'up', false, '/admin/bookings/camping', 64, 'One tent for one night, whoever is in it.'),
  ('camping_income_30',    'Camping income, last 30 days',     'USD', 'up', true,  '/admin/bookings/camping', 65, 'Payments for campsite stays an admin has checked.')
on conflict (key) do update set label = excluded.label, unit = excluded.unit, better = excluded.better, admin_only = excluded.admin_only,
  link = excluded.link, sort = excluded.sort, hint = excluded.hint;
commit;
notify pgrst, 'reload schema';
