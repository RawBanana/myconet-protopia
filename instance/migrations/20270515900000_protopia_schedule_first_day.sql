-- Protopia: nobody has a turn on their first day here (Roux, 1 Jan 2027).
-- The rota already picked nobody on the day they arrive (private.schedule_pick). Two ways round it are closed:
--   1. private.schedule_fill: someone's regular duty starts the day after they arrive; that day is covered like a day off.
--   2. private.schedule_mend: when someone comes later than planned, a turn on their new first day goes to someone else.
-- A cell the team sets by hand stays as it is. Coming back from time away isn't a first day.
-- Same functions as in 20270210900000 otherwise. Needs 20270514900000. Safe to run again.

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
            or private.schedule_is_off(sl.day, sl.profile_id, sl.name)
            -- their first day here, such as when they come later than planned (not a cell the team set by hand)
            or (sl.source <> 'hand' and exists (select 1 from private.schedule_here(sl.day) h where h.profile_id = sl.profile_id and h.arriving)))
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
           or (r.profile_id is not null and not exists (select 1 from private.schedule_here(v_day) h where h.profile_id = r.profile_id and not h.arriving)) then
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
