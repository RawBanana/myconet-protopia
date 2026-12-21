-- Protopia: people on site with no portal account get one, so the portal shows them as here and the rota can pick
-- them (Roux, 21 Dec 2026: "If there's people that should be in the portal ... you need to add them").
--
--   Lynne   volunteer, here 4–6 months, on the board as Dorm bathroom lead Tue Thu Sat
--   Alonso  volunteer, on the board as "Gonzo", here about 2 months
--   Xenia   staff (off the rota by type; her breakfast and lunch stay hers as regulars)
--
-- Each gets a portal account with a placeholder email (name.portal@protopia.community: nothing is sent to it; swap in
-- their real email in Supabase Auth when they want to sign in), marked on site from 21 Dec with no end date (the
-- team's word, public.presence), and a stay type. Lynne's and Xenia's name-only regulars now point at their accounts.
-- Someone who already has an account under that first name keeps it: nothing is made twice. Safe to run again.
-- Run after 20270210900000–0500.

do $$
declare
  p record;
  v_id uuid;
begin
  for p in select * from (values
      ('Lynne',  null::text, 'lynne',  'volunteer', 'Volunteer, here 4–6 months (Roux, 21 Dec)'),
      ('Alonso', 'Gonzo',    'alonso', 'volunteer', 'Volunteer, "Gonzo" on the board, here about 2 months (Roux, 21 Dec)'),
      ('Xenia',  null::text, 'xenia',  'staff',     'Staff: cooks breakfast and lunch on weekdays (Roux, 21 Dec)')
    ) t(first_name, board_name, mail, stay_type, note)
  loop
    select u.id into v_id from public.user_profiles u
     where lower(trim(u.first_name)) = lower(p.first_name) or u.username = p.mail
     order by u.created_at limit 1;

    if v_id is null then
      v_id := gen_random_uuid();
      -- public.handle_new_user() makes the profile (username from the first name)
      insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
      values (v_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
              p.mail || '.portal@protopia.community',
              '{"provider":"email","providers":["email"]}', jsonb_build_object('first_name', p.first_name), now(), now());
    end if;

    insert into public.presence (profile_id, presence, starts_on, ends_on, note, set_at)
    values (v_id, 'on_site', date '2026-12-21', null, 'On site, added to the portal 21 Dec 2026 (Roux); weekly schedule', now())
    on conflict (profile_id) do nothing;
    insert into public.presence_log (profile_id, presence, starts_on, note)
    select v_id, 'on_site', date '2026-12-21', 'Added to the portal 21 Dec 2026 (Roux); weekly schedule'
     where not exists (select 1 from public.presence_log l where l.profile_id = v_id and l.note like '%weekly schedule');

    insert into public.schedule_people (profile_id, board_name, stay_type, note)
    values (v_id, p.board_name, p.stay_type, p.note)
    on conflict (profile_id) do update
      set board_name = coalesce(excluded.board_name, public.schedule_people.board_name),
          stay_type = excluded.stay_type, note = excluded.note, updated_at = now();

    update public.schedule_regulars set profile_id = v_id
     where profile_id is null and lower(trim(name)) in (lower(p.first_name), lower(coalesce(p.board_name, p.first_name)));
    update public.schedule_slots set profile_id = v_id
     where profile_id is null and lower(trim(name)) in (lower(p.first_name), lower(coalesce(p.board_name, p.first_name)));
  end loop;

  -- GoTrue reads these as text and fails on null
  for p in select c.column_name from information_schema.columns c
            where c.table_schema = 'auth' and c.table_name = 'users' and c.data_type in ('character varying', 'text')
              and c.column_name in ('confirmation_token', 'recovery_token', 'email_change_token_new', 'email_change',
                                    'email_change_token_current', 'phone_change', 'phone_change_token', 'reauthentication_token')
  loop
    execute format('update auth.users set %I = '''' where %I is null and email like ''%%.portal@protopia.community''',
                   p.column_name, p.column_name);
  end loop;
end $$;

-- The rest of this week and the weeks ahead, now with them on the rota
select private.schedule_fill(date '2026-12-21', greatest(date '2026-12-22', private.community_today()));

-- Stand-ins the rota put in hand-set cells are picked again with the new people in the mix (as in 0500)
do $$
declare
  v_from date := greatest(date '2026-12-22', private.community_today());
  c record;
begin
  create temp table schedule_redo on commit drop as
  select s.day, s.duty_id, count(*)::int as n from public.schedule_slots s
   where s.week_start = date '2026-12-21' and s.day >= v_from and s.source = 'auto'
     and exists (select 1 from public.schedule_slots h where h.day = s.day and h.duty_id = s.duty_id and h.source = 'hand')
   group by 1, 2;
  delete from public.schedule_slots s using schedule_redo r
   where s.day = r.day and s.duty_id = r.duty_id and s.source = 'auto';
  for c in select r.* from schedule_redo r join public.schedule_duties d on d.id = r.duty_id order by r.day, d.sort loop
    insert into public.schedule_slots (day, week_start, duty_id, profile_id, name, source)
    select c.day, date '2026-12-21', c.duty_id, k.profile_id, k.name, 'auto'
      from private.schedule_pick(c.day, c.duty_id, date '2026-12-21', c.n) k
    on conflict do nothing;
  end loop;
  drop table schedule_redo;
end $$;

select private.schedule_sweep();
