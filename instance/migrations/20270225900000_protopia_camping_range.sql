-- Protopia: natural camping, for one tent or a group of ten (Roux, 23 Dec 2026: "I think it should show a range… we have
-- spots for up to 10 people, but we also have smaller ones, and it's more like natural camping where you can choose a
-- spot, or we can give you some areas"; "we just want to start offering it, and then we build the infrastructure when
-- people book").
--
--   · Three sizes of spot instead of one: small (2 people), medium (4), large (10). Each is a kind of place, so the
--     booking form shows a card a size and gives any free one. Where the tent goes is a question in the form.
--   · One price a person, however many share the spot ("each": true). "two" stays beside it for a copy of the portal that
--     doesn't know "each" yet.
--   · One limit on campers a night, over all spots (the shared bathroom has 2 showers and 2 toilets).
--   · Days of notice before a first night, so the ground can be got ready.
--   · Opening needs a price. The rain and path checks no longer stand in the way: they are due before the first camper,
--     and the first request for a spot writes the team a task with that date.
-- Run after 20270220900000_protopia_camping.sql. It doesn't open camping. Safe to run again: it never changes prices,
-- sizes in use or settings that are already there.

alter table public.camping_settings
  add column if not exists small       smallint not null default 6 check (small between 0 and 50),
  add column if not exists medium      smallint not null default 3 check (medium between 0 and 50),
  add column if not exists large       smallint not null default 1 check (large between 0 and 20),
  add column if not exists max_people  smallint not null default 20 check (max_people between 1 and 200),
  add column if not exists notice_days smallint not null default 7 check (notice_days between 0 and 90),
  -- Who gets the task to get the ground ready (null: nobody yet)
  add column if not exists ready_by    uuid references public.user_profiles(id) on delete set null;
comment on column public.camping_settings.sites is 'Spots in use, all sizes together (small + medium + large)';

-- The ten first sites become the three sizes, once: 1 to 6 small, 7 to 9 medium, 10 large
update public.booking_items i set
    name = case when n <= 6 then 'Small campsite ' || n when n <= 9 then 'Medium campsite ' || (n - 6) else 'Large campsite ' || (n - 9) end,
    code = case when n <= 6 then 'CS' || n when n <= 9 then 'CM' || (n - 6) else 'CL' || (n - 9) end,
    capacity = case when n <= 6 then 2 when n <= 9 then 4 else 10 end,
    location = 'Camping ground',
    stay_prices = i.stay_prices || '{"each": true}',
    description = case when n <= 6 then 'Natural camping for one or two people with their own tent. '
                       when n <= 9 then 'Natural camping for a family or friends, up to four people with their own tents. '
                       else 'Natural camping for a group, up to ten people with their own tents. ' end
      || 'Choose your own spot on the land or in the forest, or ask us for one. The price is a person, with three meals a day. Bring your tents, mats and rain gear: this is the rainforest, so expect rain.'
  from (select id, substring(name from '^Campsite ([0-9]+)$')::int as n from public.booking_items where 'campsite' = any (tags) and name ~ '^Campsite [0-9]+$') x
 where x.id = i.id;

-- "Large campsite 2" → large; null for a place that isn't one of these
create or replace function private.campsite_size(p_name text) returns text language sql immutable set search_path to ''
as $$ select lower(substring(p_name from '^(Small|Medium|Large) campsite [0-9]+$')) $$;

create or replace function private.campsite_in_use(p_name text, c public.camping_settings) returns boolean language sql immutable set search_path to ''
as $$ select coalesce(private.campsite_no(p_name) <= case private.campsite_size(p_name) when 'small' then c.small when 'medium' then c.medium when 'large' then c.large end, false) $$;

create or replace function private.campsite_follows_camping() returns trigger language plpgsql security definer set search_path to ''
as $$
declare c public.camping_settings;
begin
  if new.is_active and 'campsite' = any (new.tags) then
    select * into c from public.camping_settings where id;
    if not coalesce(c.is_open, false) or not private.campsite_in_use(new.name, c) then new.is_active := false; end if;
  end if;
  return new;
end $$;
revoke all on function private.campsite_follows_camping() from public, anon, authenticated;

-- Every spot in use exists (a new one copies the first of its size), and each is active as it should be
create or replace function private.camping_sync() returns void language plpgsql security definer set search_path to ''
as $$
declare c public.camping_settings; s record;
begin
  select * into c from public.camping_settings where id;
  for s in select * from (values ('Small', 'CS', c.small), ('Medium', 'CM', c.medium), ('Large', 'CL', c.large)) x(word, letters, many) loop
    insert into public.booking_items (name, description, category, tags, capacity, requires_approval, admins_approve, is_active,
                                      stay_prices, code, location, photo_url, photos)
    select s.word || ' campsite ' || n, m.description, 'accommodation', m.tags, m.capacity, m.requires_approval, m.admins_approve, false,
           m.stay_prices, case when exists (select 1 from public.booking_items x where x.code = s.letters || n) then null else s.letters || n end,
           m.location, m.photo_url, m.photos
      from generate_series(2, s.many) n
      join public.booking_items m on m.name = s.word || ' campsite 1' and 'campsite' = any (m.tags)
     where not exists (select 1 from public.booking_items x where x.name = s.word || ' campsite ' || n);
  end loop;
  update public.booking_items i set is_active = (c.is_open and private.campsite_in_use(i.name, c))
   where 'campsite' = any (i.tags) and i.is_active is distinct from (c.is_open and private.campsite_in_use(i.name, c));
end $$;
revoke all on function private.camping_sync() from public, anon, authenticated;
select private.camping_sync();

-- ── The limit on campers a night ─────────────────────────────────────────────
-- People camping each night from p_from to the night before p_to: everyone on a stay with a spot booked, and one for a
-- spot booked without a stay. p_except and p_booking: a stay being booked now, and its booking, counted by the caller
create or replace function private.campers(p_from date, p_to date, p_except uuid default null, p_booking uuid default null)
 returns table (night date, people int) language sql stable security definer set search_path to ''
as $$
  with held as (
    select b.starts_at::date as a, b.ends_at::date as z,
           coalesce((select nullif(count(*), 0) from public.stay_people p join public.stays s on s.id = p.stay_id
                      where s.booking_id = b.id and s.id is distinct from p_except), case when exists (select 1 from public.stays s where s.booking_id = b.id) or b.id = p_booking then 0 else 1 end)::int as n
      from public.bookings b join public.booking_items i on i.id = b.item_id
     where 'campsite' = any (i.tags) and b.status in ('pending', 'confirmed') and b.starts_at < p_to and b.ends_at > p_from
  )
  select d::date, coalesce(sum(h.n), 0)::int
    from generate_series(p_from, p_to - 1, interval '1 day') d
    left join held h on h.a <= d::date and h.z > d::date
   group by 1
$$;
revoke all on function private.campers(date, date, uuid, uuid) from public, anon, authenticated;

-- The same for the booking form's server: how many more people each night has room for
create or replace function public.camping_room(p_from date, p_to date)
 returns table (night date, room int) language sql stable security definer set search_path to ''
as $$ select c.night, greatest(s.max_people - c.people, 0) from private.campers(p_from, least(p_to, p_from + 800)) c, public.camping_settings s $$;
revoke all on function public.camping_room(date, date) from public, anon, authenticated;
grant execute on function public.camping_room(date, date) to service_role;

-- A spot is never booked past the limit
create or replace function private.camping_limit() returns trigger language plpgsql security definer set search_path to ''
as $$
declare v_max int; v_mine int; v_night date; v_people int;
begin
  if new.booking_id is null or new.check_in is null or new.check_out is null
     or not exists (select 1 from public.booking_items where id = new.item_id and 'campsite' = any (tags)) then return new; end if;
  select max_people into v_max from public.camping_settings where id for update;
  select greatest(count(*), 1) into v_mine from public.stay_people where stay_id = new.id;
  select c.night, c.people + v_mine into v_night, v_people from private.campers(new.check_in, new.check_out, new.id, new.booking_id) c order by c.people desc, c.night limit 1;
  if v_people > v_max then
    raise exception 'That makes % campers on %, over the limit of %: pick other dates, or raise the limit on the Camping page', v_people, to_char(v_night, 'FMDD Mon'), v_max using errcode = '22023';
  end if;
  return new;
end $$;
revoke all on function private.camping_limit() from public, anon, authenticated;
drop trigger if exists camping_limit on public.stays;
create trigger camping_limit before insert or update of booking_id, item_id, check_in, check_out on public.stays
  for each row execute function private.camping_limit();

-- ── The first request: a task to get the ground ready, with its date ─────────
create or replace function private.camping_first_camper() returns trigger language plpgsql security definer set search_path to ''
as $$
declare c public.camping_settings; v_due date; v_task public.deliverables;
begin
  if new.check_in is null or new.check_in < private.community_today() or new.stage not in ('new', 'talking', 'call_booked', 'confirmed', 'deposit_paid', 'fully_paid', 'arriving')
     or not exists (select 1 from public.booking_items where id = new.item_id and 'campsite' = any (tags)) then return null; end if;
  select * into c from public.camping_settings where id;
  if c.rain_ok and c.path_ok then return null; end if;
  v_due := greatest(new.check_in - 2, private.community_today());
  select * into v_task from public.deliverables where source_item = 'camping:first' order by created_at desc limit 1;
  if v_task.id is null then
    insert into public.deliverables (title, notes, circle, initiative_id, status, priority, source, source_item, assignee_id, due_date, created_by)
    values ('Get the camping ground ready: the first camper is coming',
            'Someone asked to camp from ' || to_char(new.check_in, 'FMDD FMMonth YYYY') || ' (stay ' || new.ref || '). Before then: see where water stands in heavy rain, make the path safe with a bag and in the dark, and mark the spots. Tick rain and path on the Camping page.',
            (select slug from public.circles where slug = 'infrastructure'), (select id from public.initiatives where lower(title) = 'camping' order by created_at limit 1),
            'backlog', 'high', 'agent', 'camping:first', c.ready_by, v_due, null);
  elsif v_task.status <> 'done' and (v_task.due_date is null or v_task.due_date > v_due) then
    update public.deliverables set due_date = v_due where id = v_task.id;
  end if;
  update public.deliverables set due_date = v_due
   where source_item in ('camping:rain', 'camping:path') and status <> 'done' and (due_date is null or due_date > v_due);
  return null;
exception when others then
  -- A guest's request is never lost over a task
  raise warning 'camping_first_camper: %', sqlerrm;
  return null;
end $$;
revoke all on function private.camping_first_camper() from public, anon, authenticated;
drop trigger if exists camping_first_camper on public.stays;
create trigger camping_first_camper after insert or update of item_id, check_in, stage on public.stays
  for each row execute function private.camping_first_camper();

-- ── Admins run it ────────────────────────────────────────────────────────────
drop function if exists public.camping_save(int, jsonb, text, boolean, text, boolean, text);
-- p: small, medium, large, max_people, notice_days, prices ({night, week, month} a person), words ({small, medium, large}),
-- rain_ok, rain_note, path_ok, path_note. What isn't there stays as it is
create or replace function public.camping_save(p jsonb) returns public.camping_settings
 language plpgsql security definer set search_path to ''
as $$
declare
  c public.camping_settings;
  v_prices jsonb;
  v_booked text;
begin
  if (select auth.uid()) is not null and not coalesce((select private.stays_admin()), false) then
    raise exception 'Only an admin can change camping' using errcode = '42501';
  end if;
  select * into c from public.camping_settings where id for update;
  c.small := coalesce((p ->> 'small')::int, c.small); c.medium := coalesce((p ->> 'medium')::int, c.medium); c.large := coalesce((p ->> 'large')::int, c.large);
  c.max_people := coalesce((p ->> 'max_people')::int, c.max_people); c.notice_days := coalesce((p ->> 'notice_days')::int, c.notice_days);
  c.rain_ok := coalesce((p ->> 'rain_ok')::boolean, c.rain_ok); c.path_ok := coalesce((p ->> 'path_ok')::boolean, c.path_ok);
  if p ? 'rain_note' then c.rain_note := nullif(btrim(p ->> 'rain_note'), ''); end if;
  if p ? 'path_note' then c.path_note := nullif(btrim(p ->> 'path_note'), ''); end if;
  if c.small + c.medium + c.large not between 1 and 50 then raise exception 'Between 1 and 50 spots in all' using errcode = '22023'; end if;
  if p ? 'prices' then
    if jsonb_typeof(p -> 'prices') = 'object' then
      select jsonb_object_agg(k, (p -> 'prices' ->> k)::numeric) into v_prices from unnest(array['night', 'week', 'month']) k where (p -> 'prices' ->> k)::numeric >= 0;
      v_prices := v_prices || jsonb_build_object('each', true, 'two', (select jsonb_object_agg(key, value::text::numeric * 2) from jsonb_each(v_prices)));
    end if;
    if c.is_open and coalesce((v_prices ->> 'night')::numeric, 0) <= 0 then
      raise exception 'Camping is open, so it needs a price a night' using errcode = '22023';
    end if;
  end if;
  -- A spot someone has booked stays in use
  select string_agg(distinct i.name, ', ') into v_booked
    from public.booking_items i join public.bookings b on b.item_id = i.id
   where 'campsite' = any (i.tags) and not private.campsite_in_use(i.name, c)
     and b.status in ('pending', 'confirmed') and b.ends_at > now();
  if v_booked is not null then raise exception '% is booked: move that stay first', v_booked using errcode = '22023'; end if;

  update public.camping_settings set
    small = c.small, medium = c.medium, large = c.large, sites = c.small + c.medium + c.large, max_people = c.max_people, notice_days = c.notice_days,
    rain_ok = c.rain_ok, rain_note = c.rain_note, path_ok = c.path_ok, path_note = c.path_note, updated_at = now(), updated_by = (select auth.uid())
   where id returning * into c;
  if p ? 'prices' then update public.booking_items set stay_prices = v_prices where 'campsite' = any (tags) and stay_prices is distinct from v_prices; end if;
  update public.booking_items set description = nullif(btrim(p -> 'words' ->> private.campsite_size(name)), '')
   where 'campsite' = any (tags) and p -> 'words' ? private.campsite_size(name) and description is distinct from nullif(btrim(p -> 'words' ->> private.campsite_size(name)), '');
  perform private.camping_sync();
  return c;
end $$;
revoke all on function public.camping_save(jsonb) from public, anon;
grant execute on function public.camping_save(jsonb) to authenticated;

create or replace function public.camping_open(p_open boolean) returns public.camping_settings
 language plpgsql security definer set search_path to ''
as $$
declare c public.camping_settings;
begin
  if (select auth.uid()) is not null and not coalesce((select private.stays_admin()), false) then
    raise exception 'Only an admin can open or close camping' using errcode = '42501';
  end if;
  if p_open is null then raise exception 'Open or closed?' using errcode = '22023'; end if;
  select * into c from public.camping_settings where id for update;
  if p_open and exists (select 1 from public.booking_items where 'campsite' = any (tags) and private.campsite_in_use(name, c)
                         and coalesce((stay_prices ->> 'night')::numeric, 0) <= 0) then
    raise exception 'Set a price a night first' using errcode = '22023';
  end if;
  update public.camping_settings set is_open = p_open, updated_at = now(), updated_by = (select auth.uid()) where id returning * into c;
  perform private.camping_sync();
  return c;
end $$;
revoke all on function public.camping_open(boolean) from public, anon;
grant execute on function public.camping_open(boolean) to authenticated;

select c.is_open, c.small, c.medium, c.large, c.max_people, c.notice_days,
       (select string_agg(code || ' ' || capacity || ' ' || (stay_prices ->> 'night'), ', ' order by name) from public.booking_items where 'campsite' = any (tags)) as spots
  from public.camping_settings c;
