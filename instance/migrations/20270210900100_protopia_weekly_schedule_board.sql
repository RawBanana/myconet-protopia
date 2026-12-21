-- Protopia: the kitchen whiteboard of Monday 21 Dec 2026 in the portal's weekly schedule (run after
-- 20270210900000_protopia_weekly_schedule.sql). Roux's photo, 21 Dec: everything on it is valid for this week; the
-- empty days are filled from who is on site.
--
-- 1. People on the board who have a portal profile but no stay covering this week are marked on site from 21 Dec
--    (public.presence, the team's word over the bookings), so the schedule counts them: RJ, Marius, Ciara.
--    Lynne, Gonzo and Xenia have no profile: Lynne and Xenia are regulars by name only; Gonzo is only on Monday's crew.
-- 2. The standing assignments written next to each role, and Xenia on breakfast and lunch on weekdays.
-- 3. Xenia's days off (24–25 Dec), this week's meals and crew (Monday as written, the empty days filled), then the
--    week is built and published.
-- Safe to run again: regulars are added once, presence and Monday's cells are set again.

-- 1 ─ On site with no stay
insert into public.presence (profile_id, presence, starts_on, ends_on, note, set_at)
select u.id, 'on_site', date '2026-12-21', null, 'On the kitchen whiteboard 21 Dec 2026 (Roux); no stay in the portal yet', now()
  from public.user_profiles u
 where u.username in ('rj', 'mariuspeters', 'ciara')
   and not exists (select 1 from public.presence p where p.profile_id = u.id)
on conflict (profile_id) do nothing;
insert into public.presence_log (profile_id, presence, starts_on, note)
select u.id, 'on_site', date '2026-12-21', 'On the kitchen whiteboard 21 Dec 2026 (Roux); weekly schedule'
  from public.user_profiles u
 where u.username in ('rj', 'mariuspeters', 'ciara')
   and not exists (select 1 from public.presence_log l where l.profile_id = u.id and l.note like '%weekly schedule');

-- Names as the board writes them
insert into public.schedule_people (profile_id, board_name)
select u.id, v.board from (values ('androux', 'Roux'), ('rj', 'RJ'), ('sebastin', 'Sebas')) v(username, board)
  join public.user_profiles u on u.username = v.username
on conflict (profile_id) do update set board_name = excluded.board_name;

-- 2 ─ Regulars
do $$
declare
  reg record;
begin
  for reg in
    select * from (values
      ('Breakfast',                        null,           'Xenia',    '{1,2,3,4,5}'::smallint[]),
      ('Lunch',                            null,           'Xenia',    '{1,2,3,4,5}'),
      ('Dorm bathroom lead',               'ava',          'Ava',      '{1,3,5}'),
      ('Dorm bathroom lead',               null,           'Lynne',    '{2,4,6}'),
      ('Garden gnome: chickens + compost', 'mariuspeters', 'Marius',   '{1,3,5,7}'),
      ('Garden gnome: chickens + compost', 'sebastin',     'Sebas',    '{1,3,5,7}'),
      ('Walkway sweeper',                  'shiva',        'Shiva',    '{1,3,5}'),
      ('Compost toilets: art house',       'rj',           'RJ',       '{1,3,5}'),
      ('Surface overlord',                 'jimena',       'Jimena',   '{1,2,3,4,5,6,7}'),
      ('Water refill / trash',             'sebastin',     'Sebas',    '{1,2,3,4,5,6,7}'),
      ('Kombucha guide',                   'jimena',       'Jimena',   '{}'),
      ('Sweeping overlord',                'albangeci',    'Alban',    '{1,2,3,4,5,6,7}'),
      ('Yoga shala: bathroom + sweep',     'androux',      'Roux',     '{1,3,5}')
    ) as v(duty, username, name, days)
  loop
    insert into public.schedule_regulars (duty_id, profile_id, name, days, note)
    select d.id, (select u.id from public.user_profiles u where u.username = reg.username), reg.name, reg.days,
           'From the whiteboard, 21 Dec 2026'
      from public.schedule_duties d
     where d.name = reg.duty
       and not exists (select 1 from public.schedule_regulars g where g.duty_id = d.id and lower(g.name) = lower(reg.name));
  end loop;
end $$;

-- Xenia takes Christmas off: Thursday 24 and Friday 25 (Roux, 21 Dec). Her breakfast and lunch those days are covered
-- below (what the portal's own cover gave); later weeks are covered by the fill itself.
insert into public.schedule_days_off (name, starts_on, ends_on, note)
select 'Xenia', date '2026-12-24', date '2026-12-25', 'Christmas off (Roux, 21 Dec 2026)'
 where not exists (select 1 from public.schedule_days_off where lower(name) = 'xenia' and starts_on = date '2026-12-24');

-- 3 ─ This week's meals and crew. Monday as written on the board; Tuesday to Sunday were empty and are filled from who
--     is on site (what the portal's own fill gave on a copy of the live data, 21 Dec), set by hand so the week stays
--     exactly as it was written on the board. Then the week is built (regulars) and published.
do $$
declare
  c record;
begin
  insert into public.schedule_weeks (week_start) values (date '2026-12-21') on conflict do nothing;
  for c in
    select * from (values
      ('Lunch',                  date '2026-12-21', '{Xenia,RJ}'::text[]),
      ('Dinner',                 date '2026-12-21', '{Lewis,Marius,Sebas}'),
      ('Cleaning crew: kitchen', date '2026-12-21', '{Jimena,Shiva,Gonzo}'),
      ('Lunch',                  date '2026-12-22', '{Xenia,Ava}'),
      ('Dinner',                 date '2026-12-22', '{Ciara,Odette,Roux}'),
      ('Cleaning crew: kitchen', date '2026-12-22', '{Alban,Marius,Sebas}'),
      ('Lunch',                  date '2026-12-23', '{Xenia,Roux}'),
      ('Dinner',                 date '2026-12-23', '{Jimena,Lewis,RJ}'),
      ('Cleaning crew: kitchen', date '2026-12-23', '{Ava,Ciara,Odette}'),
      ('Breakfast',              date '2026-12-24', '{Ava}'),
      ('Lunch',                  date '2026-12-24', '{Alban,Lewis}'),
      ('Dinner',                 date '2026-12-24', '{Ciara,Roux,Shiva}'),
      ('Cleaning crew: kitchen', date '2026-12-24', '{Jimena,Marius,RJ}'),
      ('Breakfast',              date '2026-12-25', '{Jimena}'),
      ('Lunch',                  date '2026-12-25', '{Ava,RJ}'),
      ('Dinner',                 date '2026-12-25', '{Alban,Lewis,Sebas}'),
      ('Cleaning crew: kitchen', date '2026-12-25', '{Ciara,Roux,Shiva}'),
      ('Brunch',                 date '2026-12-26', '{Marius,RJ}'),
      ('Lunch',                  date '2026-12-26', '{Jimena,Lewis}'),
      ('Dinner',                 date '2026-12-26', '{Ava,Ciara,Shiva}'),
      ('Cleaning crew: kitchen', date '2026-12-26', '{Alban,Roux,Sebas}'),
      ('Brunch',                 date '2026-12-27', '{Alban,Lewis}'),
      ('Lunch',                  date '2026-12-27', '{Marius,RJ}'),
      ('Dinner',                 date '2026-12-27', '{Jimena,Roux,Sebas}'),
      ('Cleaning crew: kitchen', date '2026-12-27', '{Ava,Ciara,Shiva}')
    ) as v(duty, day, names)
  loop
    delete from public.schedule_slots s using public.schedule_duties d
     where s.duty_id = d.id and d.name = c.duty and s.day = c.day;
    insert into public.schedule_slots (day, week_start, duty_id, profile_id, name, source)
    select c.day, date '2026-12-21', d.id,
           (select h.profile_id from private.schedule_here(c.day) h where lower(h.name) = lower(n) limit 1),
           n, 'hand'
      from public.schedule_duties d, unnest(c.names) n
     where d.name = c.duty
    on conflict do nothing;
  end loop;
end $$;

select private.schedule_fill(date '2026-12-21');
update public.schedule_weeks set status = 'published', published_at = now() where week_start = date '2026-12-21';
select private.schedule_sweep();
