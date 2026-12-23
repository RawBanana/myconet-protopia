-- Protopia: camping, tracked from day one (Roux, 23 Dec 2026: "let's do it right now and next, and then measure it,
-- track it all in our system").
--
--   camping_listings   the websites camping goes on: ready, sent, live or not possible, with what each still needs. Each has its
--                      own booking link (/book?via=<via>), so an enquiry says which website it came from.
--   camping_results()  enquiries, bookings, nights and money, in all and by website. Money for admins only.
--   Operations         one project, "Camping": the photos and details the listings wait for, the ground checks, and a task a website. A listing marked live
--                      ticks its task; so do the rain and path checks and opening camping, on the Camping page.
--   The living brain   reads five numbers from here (private.brain_measure_camping_*).
--
-- Run after 20270225900000_protopia_camping_range.sql. Nothing here opens camping or publishes anything. Safe to run again: it
-- adds what is missing and never changes a listing or a task that is there.

create table if not exists public.camping_listings (
  via         text primary key check (via ~ '^[a-z0-9][a-z0-9_.-]{1,39}$'),
  name        text not null check (length(name) between 1 and 80),
  site_url    text not null check (site_url ~ '^https://'),
  kind        text not null default 'camping' check (kind in ('camping', 'booking', 'map', 'community')),
  -- check: not sure it takes us · ready: only our sign-up or yes is missing · sent: waiting for the website · live · no
  status      text not null default 'check' check (status in ('check', 'ready', 'sent', 'live', 'no')),
  needs       text check (length(needs) <= 300),
  -- Which of the prepared texts fits, and whether the website lets a listing link to our booking page
  words       text not null default 'full' check (words in ('full', 'short', 'facts', 'community', 'message')),
  links_ok    boolean not null default true,
  listing_url text check (listing_url ~ '^https?://' and length(listing_url) <= 500),
  live_on     date,
  task_id     uuid references public.deliverables (id) on delete set null,
  sort        int not null default 100,
  updated_at  timestamptz not null default now(),
  updated_by  uuid references public.user_profiles (id) on delete set null
);
comment on table public.camping_listings is 'The websites camping is listed on, one booking link each (?via=)';
alter table public.camping_listings enable row level security;
drop policy if exists "team reads camping listings" on public.camping_listings;
create policy "team reads camping listings" on public.camping_listings for select to authenticated using ((select private.year_team()));
drop policy if exists "team updates camping listings" on public.camping_listings;
create policy "team updates camping listings" on public.camping_listings for update to authenticated using ((select private.year_team())) with check ((select private.year_team()));
revoke all on public.camping_listings from anon, authenticated;
grant select on public.camping_listings to authenticated;
grant update (status, listing_url, needs) on public.camping_listings to authenticated;

-- Live needs its address; the day it went live is kept, and its task follows
create or replace function private.camping_listing_moves() returns trigger
 language plpgsql security definer set search_path to ''
as $$
begin
  new.updated_at := now(); new.updated_by := (select auth.uid());
  if new.status = 'live' and nullif(btrim(new.listing_url), '') is null then
    raise exception 'Paste the address of the listing first' using errcode = '22023';
  end if;
  if new.status is distinct from old.status then
    new.live_on := case when new.status = 'live' then private.community_today() end;
    if new.task_id is not null then
      update public.deliverables set status = case new.status when 'live' then 'done' when 'sent' then 'review' when 'no' then 'later' else 'backlog' end,
             progress = case when new.status = 'live' then 1 else 0 end
       where id = new.task_id;
    end if;
  end if;
  return new;
end $$;
revoke all on function private.camping_listing_moves() from public, anon, authenticated;
drop trigger if exists camping_listing_moves on public.camping_listings;
create trigger camping_listing_moves before update on public.camping_listings for each row execute function private.camping_listing_moves();

-- The checks and the switch on the Camping page tick their own tasks (found by source_item)
create or replace function private.camping_checks_tick() returns trigger
 language plpgsql security definer set search_path to ''
as $$
declare t record;
begin
  for t in select * from (values ('camping:rain', old.rain_ok, new.rain_ok), ('camping:path', old.path_ok, new.path_ok),
                                 ('camping:open', old.is_open, new.is_open)) x(item, was, now) where was is distinct from now loop
    update public.deliverables set status = case when t.now then 'done' else 'backlog' end, progress = case when t.now then 1 else 0 end
     where source_item = t.item;
  end loop;
  return null;
end $$;
revoke all on function private.camping_checks_tick() from public, anon, authenticated;
drop trigger if exists camping_checks_tick on public.camping_settings;
create trigger camping_checks_tick after update on public.camping_settings for each row execute function private.camping_checks_tick();

-- ── What it brings ───────────────────────────────────────────────────────────
-- A camping stay: it asked for a campsite, or it came through one of the camping links
create or replace function private.camping_stays()
 returns table (id uuid, via text, stage text, booked boolean, created_at timestamptz, check_in date, check_out date, on_site boolean)
 language sql stable security definer set search_path to ''
as $$
  select s.id, l.via, s.stage, s.stage = any (array['confirmed', 'deposit_paid', 'fully_paid', 'arriving', 'on_site', 'left']),
         s.created_at, s.check_in, s.check_out, coalesce('campsite' = any (i.tags), false)
    from public.stays s
    left join public.booking_items i on i.id = s.item_id
    left join public.camping_listings l on l.via = s.source_note
   where not s.booked_before and (l.via is not null or 'campsite' = any (i.tags))
$$;
revoke all on function private.camping_stays() from public, anon, authenticated;

create or replace function public.camping_results() returns jsonb
 language plpgsql stable security definer set search_path to ''
as $$
declare money boolean := (select auth.uid()) is null or coalesce((select private.stays_admin()), false);
begin
  if (select auth.uid()) is not null and not coalesce((select private.year_team()), false) then
    raise exception 'Only the team sees this' using errcode = '42501';
  end if;
  return (
    with st as (
      select c.*, case when c.booked and c.on_site then greatest(c.check_out - c.check_in, 0) else 0 end as nights,
             case when money then coalesce((select sum(p.amount) from public.stay_payments p where p.stay_id = c.id and p.checked_at is not null and p.currency = 'USD'), 0) end as paid
        from private.camping_stays() c
    ), per as (
      select coalesce(via, '') as via, count(*) as enquiries, count(*) filter (where booked) as bookings, sum(nights) as nights, sum(paid) as income from st group by 1
    )
    select jsonb_build_object(
      'enquiries', coalesce(sum(enquiries), 0), 'bookings', coalesce(sum(bookings), 0), 'nights', coalesce(sum(nights), 0),
      'income', case when money then coalesce(sum(income), 0) end,
      'by', coalesce(jsonb_object_agg(per.via, jsonb_build_object('enquiries', enquiries, 'bookings', bookings, 'nights', nights, 'income', income)), '{}'::jsonb))
    from per);
end $$;
revoke all on function public.camping_results() from public, anon;
grant execute on function public.camping_results() to authenticated;

-- ── The living brain's numbers ───────────────────────────────────────────────
create or replace function private.brain_measure_camping_open() returns numeric language sql stable security definer set search_path to '' as $$
  select case when exists (select 1 from public.camping_settings where is_open)
               and exists (select 1 from public.booking_items where is_active and 'campsite' = any (tags)) then 1 else 0 end::numeric $$;
create or replace function private.brain_measure_camping_listings() returns numeric language sql stable security definer set search_path to '' as $$
  select count(*)::numeric from public.camping_listings where status = 'live' $$;
create or replace function private.brain_measure_camping_enquiries_30() returns numeric language sql stable security definer set search_path to '' as $$
  select count(*)::numeric from private.camping_stays() where created_at > now() - interval '30 days' $$;
create or replace function private.brain_measure_camping_nights_30() returns numeric language sql stable security definer set search_path to '' as $$
  select coalesce(sum(greatest(least(check_out, private.community_today() + 30) - greatest(check_in, private.community_today()), 0)), 0)::numeric
    from private.camping_stays() where booked and on_site and stage <> 'left' $$;
create or replace function private.brain_measure_camping_income_30() returns numeric language sql stable security definer set search_path to '' as $$
  select coalesce(sum(p.amount), 0)::numeric from public.stay_payments p join private.camping_stays() c on c.id = p.stay_id
   where c.on_site and p.currency = 'USD' and p.checked_at > now() - interval '30 days' $$;
revoke all on function private.brain_measure_camping_open(), private.brain_measure_camping_listings(), private.brain_measure_camping_enquiries_30(),
  private.brain_measure_camping_nights_30(), private.brain_measure_camping_income_30() from public, anon, authenticated;

-- ── The websites (checked 23 Dec 2026) ───────────────────────────────────────
insert into public.camping_listings (via, name, site_url, kind, status, needs, words, links_ok, sort) values
  ('ioverlander',        'iOverlander',            'https://ioverlander.com',                    'camping',   'ready', 'An account, then add the place on the map. A moderator checks it. Free.', 'short', true, 10),
  ('pitchup',            'Pitchup',                'https://www.pitchup.com/join/',              'camping',   'ready', 'An account. Ask what the commission is. The price can’t be higher than elsewhere.', 'full', false, 20),
  ('park4night',         'park4night',             'https://park4night.com',                     'camping',   'ready', 'An account, then add the place in the app. An administrator checks it.', 'short', true, 30),
  ('campspace',          'Campspace',              'https://campspace.com',                      'camping',   'ready', 'A host account. It adds a fee for the guest.', 'full', false, 40),
  ('google-camping',     'Google Maps',            'https://www.google.com/business/',           'map',       'ready', 'A sign-in to Protopia’s Google profile, to add camping and photos. Free.', 'short', true, 50),
  ('openstreetmap',      'OpenStreetMap',          'https://www.openstreetmap.org',              'map',       'ready', 'An account and the map pin for the field. Feeds OsmAnd, Maps.me and others. Free.', 'facts', true, 60),
  ('airbnb',             'Airbnb',                 'https://www.airbnb.com/host/homes',          'booking',   'ready', 'A host account with ID. Choose Campsite. Takes a fee.', 'full', false, 70),
  ('booking',            'Booking.com',            'https://join.booking.com',                   'booking',   'ready', 'A partner account and its contract. Choose Campsite. Takes a commission.', 'full', false, 80),
  ('hostelworld',        'Hostelworld',            'https://global.hostelworld.com/list-your-property', 'booking', 'ready', 'A property account. Ask if own-tent pitches are fine. Takes a commission.', 'full', false, 90),
  ('expedia',            'Expedia and Hotels.com', 'https://join.expediapartnercentral.com',     'booking',   'ready', 'A partner account and its contract. Takes a commission.', 'full', false, 100),
  ('agoda',              'Agoda',                  'https://ycs.agoda.com',                      'booking',   'ready', 'A partner account and its contract. Takes a commission.', 'full', false, 110),
  ('tripadvisor',        'Tripadvisor',            'https://www.tripadvisor.com/Owners',         'booking',   'ready', 'An owner account. Has a campground page for Costa Rica.', 'short', false, 120),
  ('coliving-com',       'Coliving.com',           'https://coliving.com/host',                  'community', 'ready', 'A host account with ID and phone. Free to list. Best for month stays.', 'community', false, 130),
  ('ecovillage',         'Global Ecovillage Network', 'https://ecovillage.org',                  'community', 'ready', 'An account and a community profile.', 'community', true, 140),
  ('ic',                 'Intentional Communities (ic.org)', 'https://www.ic.org/directory/',    'community', 'ready', 'An account and a community profile. Free.', 'community', true, 150),
  ('numundo',            'NuMundo',                'https://numundo.org',                        'community', 'ready', 'An account. Lists centers in Costa Rica. Ask about fees.', 'community', true, 160),
  ('coworker',           'Coworker',               'https://www.coworker.com/costa-rica',        'community', 'ready', 'An account. Lists the coworking space, with camping as a place to stay.', 'community', true, 170),
  ('wikivoyage',         'Wikivoyage',             'https://en.wikivoyage.org/wiki/Wikivoyage:Welcome,_business_owners', 'map', 'ready', 'An account that says it’s the owner’s. One listing, plain facts only.', 'facts', true, 180),
  ('apple-maps',         'Apple Maps',             'https://businessconnect.apple.com',          'map',       'ready', 'An Apple account for Protopia. Free.', 'short', true, 190),
  ('acampando-cr',       'Acampando en Costa Rica (Facebook)', 'https://www.facebook.com/acampandoencostarica/', 'community', 'ready', 'Your yes to send them the message, from Protopia’s page.', 'message', true, 200),
  ('camping-cr',         'Camping Costa Rica (Facebook)', 'https://www.facebook.com/campingcr',  'community', 'ready', 'Your yes to send them the message, from Protopia’s page.', 'message', true, 210),
  ('camplinq',           'CamplinQ',               'https://camplinq.com/campsite-pricing',      'camping',   'check', 'Has a free plan and covers countries beyond Europe. Ask if Costa Rica is one.', 'full', true, 300),
  ('oxit',               'Oxit',                   'https://oxitapp.com',                        'camping',   'check', 'A Costa Rican camping app. Ask how to add a place.', 'message', true, 310),
  ('alltrails',          'AllTrails',              'https://www.alltrails.com',                  'map',       'check', 'Lists trails, not campsites, and prefers public land. Our trails could go on with camping in the notes.', 'facts', true, 320),
  ('coliving-community', 'coliving.community',     'https://coliving.community/in/costa-rica',   'community', 'check', 'Lists Costa Rica. Ask how to add a place.', 'community', true, 330),
  ('mapmelon',           'Mapmelon',               'https://mapmelon.com',                       'community', 'check', 'Its founders choose the places. Write to them.', 'community', true, 340),
  ('nomads-com',         'Nomads.com',             'https://nomads.com',                         'community', 'check', 'Ask how to add a coliving.', 'community', true, 350),
  ('hostelz',            'Hostelz',                'https://www.hostelz.com/about',              'booking',   'check', 'Free, and shows some campgrounds. Ask how to be added.', 'short', true, 360),
  ('govisitcostarica',   'Go Visit Costa Rica',    'https://www.govisitcostarica.com/advertise.asp', 'map',   'check', 'Paid featured listing. Ask the price.', 'short', true, 370),
  ('visitcostarica',     'Visit Costa Rica',       'https://www.visitcostarica.com',             'map',       'check', 'The tourism board. Its recognition is free but needs a health permit and papers.', 'short', true, 380),
  ('bing-places',        'Bing Places',            'https://www.bingplaces.com',                 'map',       'check', 'Free. Not confirmed for Costa Rica.', 'short', true, 390),
  ('encuentra24',        'Encuentra24',            'https://www.encuentra24.com/costa-rica-es',  'booking',   'check', 'Classified ads in Costa Rica. Look for a section that fits.', 'message', true, 400),
  ('hipcamp',            'Hipcamp',                'https://www.hipcamp.com',                    'camping',   'no', 'Doesn’t work in Costa Rica.', 'full', true, 500),
  ('thedyrt',            'The Dyrt',               'https://thedyrt.com',                        'camping',   'no', 'Only covers the United States.', 'full', true, 510),
  ('campendium',         'Campendium',             'https://www.campendium.com',                 'camping',   'no', 'Covers the United States, Canada and Mexico.', 'full', true, 520),
  ('campercontact',      'Campercontact',          'https://www.campercontact.com',              'camping',   'no', 'Only for motorhomes, and the way in is too tight for them.', 'full', true, 530),
  ('couchsurfing',       'Couchsurfing',           'https://www.couchsurfing.com',               'community', 'no', 'Doesn’t allow charging for a stay.', 'full', true, 540),
  ('warmshowers',        'Warmshowers',            'https://www.warmshowers.org',                'community', 'no', 'Hosts aren’t supposed to charge.', 'full', true, 550),
  ('glampinghub',        'Glamping Hub',           'https://glampinghub.com',                    'camping',   'no', 'For tents that are already set up with beds. Fits if we put up our own.', 'full', true, 560)
on conflict (via) do nothing;

-- ── Operations: one project, the photos and details the listings wait for, the ground checks, and a task a website ──
do $$
declare v_project uuid; v_team text; l record; v_task uuid;
begin
  select id into v_project from public.initiatives where lower(title) = 'camping' order by created_at limit 1;
  if v_project is null then
    insert into public.initiatives (title, description, status, created_by)
    values ('Camping', 'Natural camping for people with their own tent, on every website that fits. More people here, more income, and a way in for people who wouldn’t book a room. Run it and see the results in Bookings, Manage places, Camping.', 'active', null)
    returning id into v_project;
  end if;
  insert into public.deliverables (title, notes, circle, initiative_id, status, priority, source, source_item, created_by)
  select t.title, t.notes, (select slug from public.circles where slug = t.circle), v_project, 'backlog', t.priority, 'agent', t.item, null
    from (values
      ('Send the camping photos and details for the listings', E'The listing texts are written and wait only for this. Short answers are fine, and all but the photos and the pin can change later.\n1. Photos of the camping ground: 3 to 5 in daylight, wide, at least 2048 pixels, ideally with a tent up. One of a forest spot and one of the path in.\n2. The map pin, and where a car can park.\n3. How many spots fit a group of ten, and how many fit two or four.\n4. Arrival and departure times, and the shortest stay.\n5. The cancelling rule.\n6. Are children, pets and campfires fine?\n7. The phone number and email the websites show, and who answers.\n8. Websites we already have an account on: Google, Airbnb, Booking.com, Tripadvisor, Hostelworld.', 'marketing-and-communications', 'high', 'camping:material'),
      ('See the camping ground in heavy rain', 'Before the first camper arrives. Where does water stand, and do tents need platforms or a roof? Tick it on the Camping page, with what you found.', 'infrastructure', 'high', 'camping:rain'),
      ('Walk the path to the camping ground', 'Before the first camper arrives. With a bag, in the dark and in the wet. Tick it on the Camping page, with what needs fixing.', 'infrastructure', 'high', 'camping:path'),
      ('Open camping to guests', 'On the Camping page. It needs a price; the rain and path checks are due before the first camper arrives.', 'hospitality', 'high', 'camping:open'),
      ('Ask the websites we aren’t sure about', 'They are under "To ask" on the Camping page, each with what to ask.', 'marketing-and-communications', 'low', 'camping:ask')
    ) t(title, notes, circle, priority, item)
   where not exists (select 1 from public.deliverables d where d.source_item = t.item);
  update public.deliverables set status = 'done', progress = 1
   where source_item = 'camping:open' and status <> 'done' and exists (select 1 from public.camping_settings where is_open);
  for l in select * from public.camping_listings where status = 'ready' and task_id is null order by sort loop
    insert into public.deliverables (title, notes, circle, initiative_id, status, priority, source, source_item, created_by)
    values ('List camping on ' || l.name, coalesce(l.needs || ' ', '') || 'Text, photos and booking link are on the Camping page. Mark it live there and this task is done.',
            (select slug from public.circles where slug = 'marketing-and-communications'), v_project, 'backlog', 'medium', 'agent', 'camping:list:' || l.via, null)
    returning id into v_task;
    update public.camping_listings set task_id = v_task where via = l.via;
  end loop;
end $$;

do $$
begin
  if to_regprocedure('private.watch_for_portal(text)') is not null then perform private.watch_for_portal('camping_listings'); end if;
end $$;

select (select id from public.initiatives where lower(title) = 'camping' order by created_at limit 1) as project,
       (select count(*) from public.deliverables d join public.initiatives i on i.id = d.initiative_id where lower(i.title) = 'camping') as tasks,
       count(*) filter (where status = 'ready') as ready, count(*) filter (where status = 'check') as to_ask,
       count(*) filter (where status = 'live') as live, public.camping_results() as results
  from public.camping_listings;
