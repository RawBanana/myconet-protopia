-- Protopia: has someone arrived, has someone left (asked for by Roux, 1 Jan 2027).
-- On Today, "Needs the team" asks from the arrival day whether they came, and from the last day whether they've gone:
--   Arrived     stamps stays.arrived_at and puts the stay On site, as public.stay_arrived does
--   Left        the stay becomes Departed and stamps stays.left_at; its dates stay as they were agreed
--   Not coming  for someone who never came: the stay becomes Cancelled and its bed goes back on the calendar
--   Undo        for an hour, whoever answered: back to exactly what it was (not after Not coming, which asks first)
-- No date, price or message changes with any of them. Who answers: admins and the hospitality lead (private.stays_host),
-- as for "Still coming?" (20270326900000). Nobody answering changes nothing: the daily job still moves stays along.
-- Safe to run again.

begin;

-- ── When they left, and who says so (arrived_at's twin) ──────────────────────
alter table public.stays add column if not exists left_at timestamptz;
alter table public.stays add column if not exists left_by uuid references public.user_profiles(id) on delete set null;
comment on column public.stays.left_at is 'When the team confirmed they''ve gone (null on a Departed stay: the daily job moved it)';

-- Stays already over aren't asked about. Only the first time: later, an empty left_at is a question for the team
do $$ begin
  if not exists (select 1 from public.stays where left_at is not null) then
    update public.stays set left_at = stage_changed_at where stage = 'left';
  end if;
end $$;

-- As in 20270126000000, and the same for leaving: a person who moves a stay to Departed confirms it, the daily job doesn't
create or replace function private.stays_arrival()
 returns trigger language plpgsql set search_path to ''
as $$
begin
  if new.stage = 'on_site' and old.stage is distinct from 'on_site' then
    if new.arrived_at is null and (select auth.uid()) is not null then
      new.arrived_at := now();
      new.arrived_by := (select auth.uid());
    end if;
  elsif new.stage not in ('on_site', 'left') and old.stage in ('on_site', 'left') then
    new.arrived_at := null;
    new.arrived_by := null;
  end if;
  if new.stage = 'left' and old.stage is distinct from 'left' then
    if new.left_at is null and (select auth.uid()) is not null then
      new.left_at := now();
      new.left_by := (select auth.uid());
    end if;
  elsif new.stage <> 'left' and old.stage = 'left' then
    new.left_at := null;
    new.left_by := null;
  end if;
  return new;
end $$;

-- ── What to ask ──────────────────────────────────────────────────────────────
-- kind 'in': their arrival day has come and nobody confirmed they're here. kind 'out': their last day has come and nobody
-- confirmed they've gone; `came` is false when the arrival was never confirmed either, so they may never have come.
-- An arrival is asked about for two weeks, leaving for three days after
create or replace function private.day_due()
 returns table (stay_id uuid, ref text, kind text, day date, names text, many boolean, place text, came boolean)
 language sql stable security definer set search_path to ''
as $$
  with today as (select private.community_today() as d),
  s as (
    select s.*, case when s.check_out <= today.d then 'out' else 'in' end as ask, case when s.check_out <= today.d then s.check_out else s.check_in end as on_day,
           (select array_agg(p.profile_id) filter (where p.profile_id is not null) from public.stay_people p where p.stay_id = s.id) as ids
      from public.stays s, today
     where s.check_in <= today.d
       and case when s.check_out <= today.d
                then s.check_out >= today.d - 3 and not s.ongoing and s.left_at is null
                     and s.stage in ('confirmed', 'deposit_paid', 'fully_paid', 'arriving', 'on_site', 'left')
                else s.check_in >= today.d - 14 and s.arrived_at is null
                     and s.stage in ('confirmed', 'deposit_paid', 'fully_paid', 'arriving', 'on_site') end
  )
  select s.id, s.ref, s.ask, s.on_day, coalesce(n.names, 'A guest'), coalesce(n.n, 1) > 1,
         (select coalesce(i.code, i.name) from public.booking_items i where i.id = s.item_id), s.arrived_at is not null
    from s
    left join lateral (select string_agg(coalesce(nullif(btrim(u.first_name), ''), nullif(btrim(p.first_name), ''), 'A guest'), ' and ' order by p.is_booker desc, p.sort_order) as names, count(*) as n
                         from public.stay_people p left join public.user_profiles u on u.id = p.profile_id
                        where p.stay_id = s.id and not coalesce(p.is_child, false)) n on true
   where not exists (select 1 from public.presence t where t.profile_id = any (s.ids) and t.presence = 'test')
     -- Another stay right before or after is changing rooms, not coming or going (as in private.comings)
     and not exists (select 1 from public.stays o join public.stay_people op on op.stay_id = o.id
                      where o.id <> s.id and op.profile_id = any (s.ids)
                        and o.stage in ('confirmed', 'deposit_paid', 'fully_paid', 'arriving', 'on_site', 'left')
                        and case s.ask when 'in' then o.check_in < s.check_in and o.check_out >= s.check_in - 1
                                       else o.check_out > s.check_out and o.check_in <= s.check_out + 1 end)
     -- The team already said they live here, before this stay or after it
     and not exists (select 1 from public.presence t where t.profile_id = any (s.ids) and t.presence = 'on_site'
                        and (t.ends_on is null or t.ends_on > s.on_day) and (s.ask = 'out' or t.starts_on < s.on_day))
$$;
revoke all on function private.day_due() from public, anon, authenticated;

-- What this person answered in the last hour and can still take back: the last answer per stay, while it still stands
create or replace function private.day_answered(p_by uuid)
 returns table (stay_id uuid, answer text, was jsonb)
 language sql stable security definer set search_path to ''
as $$
  select e.stay_id, e.data->>'day_answer', e.data->'was'
    from (select distinct on (x.stay_id) x.* from public.stay_events x
           where x.kind = 'changed' and x.data ? 'day_answer' and x.at > now() - interval '1 hour' order by x.stay_id, x.at desc, x.id desc) e
    join public.stays s on s.id = e.stay_id
   where e.by = p_by and e.data->'was'->>'stage' in ('confirmed', 'deposit_paid', 'fully_paid', 'arriving', 'on_site', 'left')
     and case e.data->>'day_answer' when 'arrived' then s.stage = 'on_site' and s.arrived_at is not null
                                    when 'left' then s.stage = 'left' and s.left_at is not null else false end
$$;
revoke all on function private.day_answered(uuid) from public, anon, authenticated;

-- For Today: what to ask, and your own fresh answers with Undo (`done`). Empty for everyone else
create or replace function public.day_questions()
 returns jsonb language sql stable security definer set search_path to ''
as $$
  select case when coalesce(private.stays_host(), false) then
    (select coalesce(jsonb_agg(to_jsonb(q) order by q.done nulls first, q.day, q.kind desc, q.names), '[]') from (
       select d.stay_id as stay, d.ref, d.kind, d.day, d.names, d.many, d.place, d.came, null::text as done from private.day_due() d
       union all
       select s.id, s.ref, case a.answer when 'left' then 'out' else 'in' end, case a.answer when 'left' then s.check_out else s.check_in end,
              coalesce(n.names, 'A guest'), coalesce(n.n, 1) > 1, null, true, a.answer
         from private.day_answered((select auth.uid())) a join public.stays s on s.id = a.stay_id
         left join lateral (select string_agg(coalesce(nullif(btrim(u.first_name), ''), nullif(btrim(p.first_name), ''), 'A guest'), ' and ' order by p.is_booker desc, p.sort_order) as names, count(*) as n
                              from public.stay_people p left join public.user_profiles u on u.id = p.profile_id
                             where p.stay_id = s.id and not coalesce(p.is_child, false)) n on true) q)
  else '[]'::jsonb end
$$;

-- p_answer: arrived, left, not_coming, undo
create or replace function public.day_answer(p_stay uuid, p_answer text)
 returns void language plpgsql security definer set search_path to ''
as $$
declare me uuid := (select auth.uid()); s public.stays; d record; a record;
begin
  if not coalesce(private.stays_host(), false) then
    raise exception 'Only the hosting team can answer this' using errcode = '42501';
  end if;
  if p_answer is null or p_answer not in ('arrived', 'left', 'not_coming', 'undo') then
    raise exception 'Choose arrived, left, not_coming or undo' using errcode = '22023';
  end if;
  select * into s from public.stays where id = p_stay for update;
  if s.id is null then raise exception 'No such stay' using errcode = 'P0002'; end if;

  if p_answer = 'undo' then
    select * into a from private.day_answered(me) x where x.stay_id = p_stay;
    if a.stay_id is null then raise exception 'Too late to undo here: change it on their stay' using errcode = 'P0001'; end if;
    update public.stays set stage = a.was->>'stage' where id = p_stay;
    -- Apart, after the move: moving to On site by hand counts as confirming (private.stays_arrival)
    update public.stays set arrived_at = (a.was->>'arrived_at')::timestamptz, arrived_by = (a.was->>'arrived_by')::uuid, left_at = null, left_by = null where id = p_stay;
    insert into public.stay_events (stay_id, by, kind, body, data)
    values (p_stay, me, 'changed', case a.answer when 'left' then 'Not left after all (Undo on Today)' else 'Not arrived after all (Undo on Today)' end, '{"day_answer": "undo"}');
    return;
  end if;

  select * into d from private.day_due() x where x.stay_id = p_stay;
  if d.stay_id is null or (p_answer = 'arrived' and d.kind <> 'in') or (p_answer = 'left' and d.kind <> 'out') or (p_answer = 'not_coming' and d.came) then
    raise exception 'This isn''t waiting for an answer any more' using errcode = 'P0001';
  end if;
  if p_answer = 'not_coming' then
    update public.stays set stage = 'not_coming', closed_as = 'cancelled', closed_at = now() where id = p_stay;
    insert into public.stay_events (stay_id, by, kind, body, data)
    values (p_stay, me, 'changed', 'Never came: cancelled from Today. No email was sent.', '{"day_answer": "not_coming"}');
    return;
  end if;
  if p_answer = 'arrived' then
    update public.stays set stage = 'on_site', arrived_at = now(), arrived_by = me where id = p_stay;
  else
    update public.stays set stage = 'left', left_at = now(), left_by = me,
           arrived_at = coalesce(arrived_at, now()), arrived_by = case when arrived_at is null then me else arrived_by end where id = p_stay;
  end if;
  insert into public.stay_events (stay_id, by, kind, body, data)
  values (p_stay, me, 'changed', case p_answer when 'left' then 'Has left: confirmed on Today' else 'Arrival confirmed on Today' end,
          jsonb_build_object('day_answer', p_answer, 'was', jsonb_build_object('stage', s.stage, 'arrived_at', s.arrived_at, 'arrived_by', s.arrived_by)));
end $$;

revoke all on function public.day_questions(), public.day_answer(uuid, text) from public, anon;
grant execute on function public.day_questions(), public.day_answer(uuid, text) to authenticated;

-- ── "Coming and going" says Arrived once they're here. As in 20270321900000, with `here` ─────────────────────────────
create or replace function public.ties_now()
 returns jsonb language plpgsql stable security definer set search_path to ''
as $$
declare me uuid := (select auth.uid()); team boolean := coalesce((select private.year_team()), false); adm boolean := coalesce((select private.my_role()) = 'admin', false);
begin
  if me is null then return '{}'; end if;
  return jsonb_build_object(
    'comings', case when private.accepted_person(me) then (select coalesce(jsonb_agg(jsonb_build_object('stay', c.stay_id, 'way', c.way, 'day', c.day, 'names', c.names,
                 'here', c.way = 'in' and exists (select 1 from public.stays s where s.id = c.stay_id and s.arrived_at is not null),
                 'host', case when c.host_id is not null then private.first_name(c.host_id) end, 'mine', coalesce(c.host_id = me, false)) order by c.day, c.way, c.names), '[]') from private.comings() c) else '[]' end,
    'leaving', (select coalesce(jsonb_agg(jsonb_build_object('id', l.profile_id, 'name', private.first_name(l.profile_id), 'me', l.profile_id = me, 'leaves_on', l.leaves_on, 'gone', l.gone, 'n', h.n) order by l.leaves_on desc), '[]')
                  from private.people_leaving() l cross join lateral (select count(*) as n from private.holds(l.profile_id)) h
                 where h.n > 0 and (team or l.profile_id = me)),
    'asks', case when team then (select count(*) from public.brain_signals where status = 'open' and source <> 'rule') else 0 end,
    'broken', case when adm then (select coalesce(jsonb_agg(jsonb_build_object('key', p.key, 'means', p.means, 'since', p.broken_since) order by p.broken_since), '[]')
                 from public.system_pulse p where p.broken_since is not null) else '[]' end);
end $$;

-- ── The same from WhatsApp and /api/mcp ──────────────────────────────────────
insert into private.hub_actions (name, fn, about, looks, ask, after) values
 ('arrived_or_left_list', 'public.day_questions', 'who should have arrived (kind in) or left (kind out) by now and nobody confirmed it yet', true, false, null),
 ('arrived_or_left', 'public.day_answer', 'say that someone from arrived_or_left_list has arrived or has left. p_answer: arrived, left, or undo within an hour. Their dates and price stay as they are. Someone who never came: cancel the stay instead', false, false, null)
on conflict (name) do update set fn = excluded.fn, about = excluded.about, looks = excluded.looks, ask = excluded.ask, after = excluded.after;
update private.hub_actions set who = 'lead' where name in ('arrived_or_left_list', 'arrived_or_left');

commit;
notify pgrst, 'reload schema';
