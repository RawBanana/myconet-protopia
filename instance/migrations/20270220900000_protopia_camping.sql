-- Protopia: camping as a place to book, closed until the team opens it (Roux, 22 Dec 2026).
--
-- A campsite is a place to stay like any other (booking_items, tag campsite, codes C1…C50), so the booking form, the
-- calendar, automatic places, prices and approval all work as they do for beds. What's new is one record of the whole
-- campground: how many sites are in use, the two things to look at first (rain on the ground, the path to it) and
-- whether guests may book.
--   · A site is active only while camping is open and its number is within the count. The trigger holds that whichever
--     screen or script changes it, so Restore on one site can't open camping by accident.
--   · Opening needs a price and both checks.
--   · Closing leaves the stays already booked as they are.
-- Prices start at USD 30 a person a night, meals included: PROVISIONAL, to be confirmed by Roux before opening. A week
-- and a month keep the dorm bed's proportions (345/50 and 1200/50, rounded).
-- Safe to run again: it never changes sites, prices or settings that are already there.

create table if not exists public.camping_settings (
  id          boolean primary key default true check (id),
  is_open     boolean not null default false,
  sites       smallint not null default 10 check (sites between 1 and 50),
  rain_ok     boolean not null default false,
  rain_note   text check (length(rain_note) <= 500),
  path_ok     boolean not null default false,
  path_note   text check (length(path_note) <= 500),
  updated_at  timestamptz not null default now(),
  updated_by  uuid references auth.users(id) on delete set null
);
comment on table public.camping_settings is 'The campground as a whole: open to guests or not, sites in use, what was checked first. Written by camping_save and camping_open.';
insert into public.camping_settings (id) values (true) on conflict (id) do nothing;

alter table public.camping_settings enable row level security;
drop policy if exists "stays team reads camping" on public.camping_settings;
create policy "stays team reads camping" on public.camping_settings for select to authenticated using ((select private.stays_host()));
revoke all on public.camping_settings from anon, authenticated;
grant select on public.camping_settings to authenticated;

-- "Campsite 7" → 7
create or replace function private.campsite_no(p_name text) returns int language sql immutable set search_path to ''
as $$ select substring(p_name from '([0-9]{1,3})$')::int $$;

-- Whatever is asked, a site is active only when camping is open and the site is in use
create or replace function private.campsite_follows_camping() returns trigger language plpgsql security definer set search_path to ''
as $$
declare c public.camping_settings;
begin
  if new.is_active and 'campsite' = any (new.tags) then
    select * into c from public.camping_settings where id;
    if not coalesce(c.is_open, false) or coalesce(private.campsite_no(new.name), 0) > c.sites then new.is_active := false; end if;
  end if;
  return new;
end $$;
revoke all on function private.campsite_follows_camping() from public, anon, authenticated;
drop trigger if exists campsite_follows_camping on public.booking_items;
create trigger campsite_follows_camping before insert or update on public.booking_items
  for each row execute function private.campsite_follows_camping();

-- Sites 1 to n exist (a new one copies site 1's price, words and photos), and each is active as it should be
create or replace function private.camping_sync() returns void language plpgsql security definer set search_path to ''
as $$
declare c public.camping_settings;
begin
  select * into c from public.camping_settings where id;
  insert into public.booking_items (name, description, category, tags, capacity, requires_approval, admins_approve, is_active,
                                    stay_prices, code, location, photo_url, photos)
  select 'Campsite ' || n, m.description, 'accommodation', m.tags, m.capacity, m.requires_approval, m.admins_approve, false,
         m.stay_prices, case when exists (select 1 from public.booking_items x where x.code = 'C' || n) then null else 'C' || n end,
         m.location, m.photo_url, m.photos
    from generate_series(2, c.sites) n
    join public.booking_items m on m.name = 'Campsite 1' and 'campsite' = any (m.tags)
   where not exists (select 1 from public.booking_items x where x.name = 'Campsite ' || n);
  update public.booking_items i set is_active = (c.is_open and private.campsite_no(i.name) <= c.sites)
   where 'campsite' = any (i.tags) and i.is_active is distinct from (c.is_open and private.campsite_no(i.name) <= c.sites);
end $$;
revoke all on function private.camping_sync() from public, anon, authenticated;

insert into public.booking_items (name, description, category, tags, capacity, requires_approval, admins_approve, is_active, stay_prices, code, location, photo_url, photos)
select 'Campsite 1',
       'Pitch your own tent on the land, with the jungle around you. Three meals a day, hot showers, wifi and everything going on here are included. For one or two people; bring your tent, mat and sleeping bag.',
       'accommodation', array['campsite'], 2, true, true, false,
       '{"night": 30, "week": 205, "month": 720, "two": {"night": 60, "week": 410, "month": 1440}}'::jsonb,
       case when exists (select 1 from public.booking_items x where x.code = 'C1') then null else 'C1' end,
       'Camping field',
       'https://shekagkenahesvjdktqc.supabase.co/storage/v1/object/public/branding/place-main-fireplace-1.jpg',
       array[
         'https://shekagkenahesvjdktqc.supabase.co/storage/v1/object/public/branding/place-honey-house-1.jpg',
         'https://shekagkenahesvjdktqc.supabase.co/storage/v1/object/public/branding/place-waterfall-1-1.jpg',
         'https://shekagkenahesvjdktqc.supabase.co/storage/v1/object/public/branding/place-shared-bathrooms-1.jpg']
 where not exists (select 1 from public.booking_items where name = 'Campsite 1');
select private.camping_sync();

-- Save the campground: sites in use, prices (the same for every site), the words guests read, the two checks. Admins
create or replace function public.camping_save(
  p_sites int, p_prices jsonb, p_description text, p_rain_ok boolean, p_rain_note text, p_path_ok boolean, p_path_note text
) returns public.camping_settings language plpgsql security definer set search_path to ''
as $$
declare
  c public.camping_settings;
  v_booked text;
begin
  if (select auth.uid()) is not null and not (select private.stays_admin()) then
    raise exception 'Only an admin can change camping' using errcode = '42501';
  end if;
  if p_sites is null or p_sites not between 1 and 50 then raise exception 'Between 1 and 50 sites' using errcode = '22023'; end if;
  if p_prices is not null and jsonb_typeof(p_prices) <> 'object' then raise exception 'Prices are not readable' using errcode = '22023'; end if;
  select * into c from public.camping_settings where id for update;
  if c.is_open and coalesce((p_prices ->> 'night')::numeric, 0) <= 0 then
    raise exception 'Camping is open, so it needs a price a night' using errcode = '22023';
  end if;
  if c.is_open and not (coalesce(p_rain_ok, false) and coalesce(p_path_ok, false)) then
    raise exception 'Close camping before taking a check away' using errcode = '22023';
  end if;
  -- A site someone has booked stays in use
  select string_agg(distinct i.name, ', ') into v_booked
    from public.booking_items i join public.bookings b on b.item_id = i.id
   where 'campsite' = any (i.tags) and private.campsite_no(i.name) > p_sites
     and b.status in ('pending', 'confirmed') and b.ends_at > now();
  if v_booked is not null then raise exception '% is booked: move that stay first', v_booked using errcode = '22023'; end if;

  update public.booking_items set stay_prices = p_prices, description = nullif(btrim(p_description), '')
   where 'campsite' = any (tags)
     and (stay_prices is distinct from p_prices or description is distinct from nullif(btrim(p_description), ''));
  update public.camping_settings set
    sites = p_sites, rain_ok = coalesce(p_rain_ok, false), rain_note = nullif(btrim(p_rain_note), ''),
    path_ok = coalesce(p_path_ok, false), path_note = nullif(btrim(p_path_note), ''), updated_at = now(), updated_by = (select auth.uid())
   where id returning * into c;
  perform private.camping_sync();
  return c;
end $$;
revoke all on function public.camping_save(int, jsonb, text, boolean, text, boolean, text) from public, anon;
grant execute on function public.camping_save(int, jsonb, text, boolean, text, boolean, text) to authenticated;

-- Open camping to guests, or close it. Admins
create or replace function public.camping_open(p_open boolean) returns public.camping_settings
 language plpgsql security definer set search_path to ''
as $$
declare c public.camping_settings;
begin
  if (select auth.uid()) is not null and not (select private.stays_admin()) then
    raise exception 'Only an admin can open or close camping' using errcode = '42501';
  end if;
  if p_open is null then raise exception 'Open or closed?' using errcode = '22023'; end if;
  select * into c from public.camping_settings where id for update;
  if p_open then
    if not c.rain_ok or not c.path_ok then raise exception 'Check the rain and the path first' using errcode = '22023'; end if;
    if exists (select 1 from public.booking_items where 'campsite' = any (tags) and private.campsite_no(name) <= c.sites
                and coalesce((stay_prices ->> 'night')::numeric, 0) <= 0) then
      raise exception 'Set a price a night first' using errcode = '22023';
    end if;
  end if;
  update public.camping_settings set is_open = p_open, updated_at = now(), updated_by = (select auth.uid()) where id returning * into c;
  perform private.camping_sync();
  return c;
end $$;
revoke all on function public.camping_open(boolean) from public, anon;
grant execute on function public.camping_open(boolean) to authenticated;

-- The Year's "beds free" counts beds and rooms, so an empty field doesn't make a full house look half empty
do $$
declare v text;
begin
  if to_regprocedure('public.year_beds(date,int)') is not null then
    v := pg_catalog.pg_get_functiondef(to_regprocedure('public.year_beds(date,int)'));
    if v not like '%campsite%' then
      execute replace(v, 'where category = ''accommodation'' and is_active)', 'where category = ''accommodation'' and is_active and not (''campsite'' = any (tags)))');
    end if;
  end if;
  -- Open pages follow the change (20270218900000)
  if to_regprocedure('private.watch_for_portal(text)') is not null then perform private.watch_for_portal('camping_settings'); end if;
end $$;

select c.is_open, c.sites, (select count(*) from public.booking_items where 'campsite' = any (tags)) as campsites,
       (select count(*) from public.booking_items where 'campsite' = any (tags) and is_active) as bookable
  from public.camping_settings c;
