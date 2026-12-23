-- Protopia: the living brain watches the core team and the year (Roux, 23 Dec 2026: "build it all in").
-- It already counted roles with a lead. Now also: roles with enough backups, on-site roles nobody would cover, and dates
-- whose decision day has passed. Each is a measure on /brain, with a proposal when it needs someone.
-- Needs 20270216900000 (the year and the core team) and 20270217900000 (the living brain). Safe to run again.

begin;

-- Of the core team's roles, how many have as many backups as they want
create or replace function private.brain_measure_roles_backed_up()
 returns numeric language sql stable security definer set search_path to ''
as $$
  select round(100.0 * count(*) filter (where b.n >= r.backups_wanted) / nullif(count(*), 0))
    from public.core_roles r
    cross join lateral (select count(*) as n from public.core_role_people p where p.role_id = r.id and p.part = 'backup') b
$$;

-- On-site roles with a day in the next 60 when neither the lead nor a backup is here. A role with nobody named is left to
-- "roles with a lead", and one with a lead or backup who has no account is left out: their dates can't be read
create or replace function private.brain_measure_roles_uncovered_60()
 returns numeric language sql stable security definer set search_path to ''
as $$
  with named as (
    select r.id, p.profile_id from public.core_roles r join public.core_role_people p on p.role_id = r.id
     where r.place = 'on_site' and p.part in ('lead', 'backup')
       and not exists (select 1 from public.core_role_people x where x.role_id = r.id and x.part in ('lead', 'backup') and x.profile_id is null)
  ),
  nights as materialized (
    select who.profile_id, h.d from (select distinct profile_id from named) who
      cross join lateral private.core_nights(who.profile_id, private.community_today(), 60) as h(d)
  )
  select count(*) from (select distinct id from named) r
   where (select count(distinct n.d) from named join nights n on n.profile_id = named.profile_id where named.id = r.id) < 60
$$;

-- Ideas and held dates past their "decide by" day
create or replace function private.brain_measure_dates_to_decide()
 returns numeric language sql stable security definer set search_path to ''
as $$ select count(*) from public.year_items where status in ('idea', 'held') and decide_by < private.community_today() $$;

revoke all on function private.brain_measure_roles_backed_up(), private.brain_measure_roles_uncovered_60(), private.brain_measure_dates_to_decide()
  from public, anon, authenticated;

insert into public.brain_measures (key, label, unit, better, admin_only, link, sort, hint) values
  ('roles_backed_up',    'Core team roles with enough backups', '%', 'up',   false, '/circles/core-team', 92, 'As many people who can stand in as each role asks for.'),
  ('roles_uncovered_60', 'Roles with nobody here, next 60 days', '', 'down', false, '/circles/core-team', 94, 'On-site roles with at least one day when neither the lead nor a backup is on site.'),
  ('dates_to_decide',    'Dates past their decision day',        '', 'down', false, '/calendar/year',     195, 'Ideas and held dates whose "decide by" day has gone.')
on conflict (key) do update set label = excluded.label, unit = excluded.unit, better = excluded.better, admin_only = excluded.admin_only,
  link = excluded.link, sort = excluded.sort, hint = excluded.hint;

-- Kept as people left them when this runs again
insert into public.brain_rules (key, measure, op, threshold, title, why, action) values
  ('roles_uncovered', 'roles_uncovered_60', '>=', 1, 'Core team roles nobody would cover in the next 60 days: {value}',
   'Name a backup who is here on those days, or plan the handover before the lead leaves.', '{"kind":"link","href":"/circles/core-team","label":"Open Core team"}'),
  ('roles_no_backup', 'roles_backed_up', '<=', 50, 'Only {value}% of the core team roles have enough backups',
   'The place keeps running when someone is away.', '{"kind":"link","href":"/circles/core-team","label":"Name backups"}'),
  ('dates_to_decide', 'dates_to_decide', '>=', 1, 'Dates in the year past their decision day: {value}',
   'Hold, confirm or drop them, so the days are free for someone else.', '{"kind":"link","href":"/calendar/year","label":"Open the year"}')
on conflict (key) do nothing;

commit;
