-- Protopia: the ten volunteer role cards as pages of the Playbook. Roux, 28 Dec 2026: "build the Protopia role cards into
-- the portal and the website … so that they're easily found".
--
-- One page a card, in the public section "Role cards", with the words of the PDF "Volunteer roles & expectations". Admins edit
-- them in the portal like any other page (earlier versions are kept). The PDFs to print are in web/public/role-cards/, by
-- the page's address. Nothing private is in them. Needs 20270213900000_protopia_playbook.sql.
-- Safe to run again: a page that someone has edited in the portal is left alone.

insert into public.playbook_pages (slug, section, title, summary, audience, sort, body) values
  ('role-kitchen-cleaning-crew', 'Role cards', 'Kitchen cleaning crew', '2 people a day (3 when more than 20 people are here), every day, about 1.5 to 2.5 hours a day.', 'everyone', 91, $pb$## When

- **Monday to Friday:** after lunch (2:00 to 2:45 PM) and after dinner (7:00 to 7:45 PM)
- **Saturday and Sunday:** after brunch (11:30 AM to 12:15 PM) and after dinner (7:00 to 7:45 PM)

## What to do

1. Put leftovers away in containers.
2. Wash all dishes.
3. Clean the sinks and remove leftovers from the drain. They go in the trash, not the compost!
4. Dry all dishes so the drying rack is empty.
5. Wipe down the counters, the oven and the top of the oven.
6. Wipe down the main table.
7. Clean the sponges and rags.$pb$),
  ('role-water-refill', 'Role cards', 'Water refill', '1 person, every day, about 15 minutes.', 'everyone', 92, $pb$## What to do

1. Refill the large spring water container when it drops below one third full.
2. Refill the water purifier container when it is low.$pb$),
  ('role-sweeping-overlord', 'Role cards', 'Sweeping overlord', '1 person, every day, about half an hour to an hour.', 'everyone', 93, $pb$## When

- **Monday to Friday:** before dinner (4:00 to 6:00 PM)
- **Saturday and Sunday:** before brunch (by 8:30 AM) and before dinner (4:00 to 6:00 PM)

## What to do

1. Sweep the entire Honey House with the large broom.
2. **Twice a week:** sweep and mop the loft and the steps.$pb$),
  ('role-prepare-rooms', 'Role cards', 'Prepare rooms for guests', '1 person, before arrivals, about an hour a day.', 'everyone', 94, $pb$## What to do

1. Take all dirty towels, sheets and blankets to “Laundry Departure”.
2. Clean all wood shelves.
3. Clean all interior and exterior windows of build-up and debris.
4. **Cabins:** spray clean the toilet, the shower with its floor, and the sink, top to bottom.
5. **Cabins:** refill the hand and body soaps.
6. Sweep and mop the entire space.
7. Dress the bed: mattress protector and clean sheets. Add 2 towels per person.
8. Sweep all walkways leading to the room.
9. Light palo santo or salvia an hour before the guest arrives.$pb$),
  ('role-surface-overlord', 'Role cards', 'Surface overlord', '1 person, every day, about half an hour.', 'everyone', 95, $pb$## When

- **Monday to Friday:** before breakfast (8:00 AM) and before dinner (6:00 PM)
- **Saturday and Sunday:** before brunch (10:30 AM) and before dinner (6:00 PM)

> Use the right towels and cleaning spray on all surfaces.

## What to do

1. Wipe down all tables, coffee tables and side tables.
2. **Twice a week:** wipe down the ledges.$pb$),
  ('role-compost-toilets', 'Role cards', 'Compost toilets and Art House', '1 person, Monday, Wednesday and Friday, about an hour a day.', 'everyone', 96, $pb$> Use the right towels and cleaning spray on all surfaces.

## What to do

1. Wipe down the sink and counters. Use the toilet brush inside the toilet.
2. Clean the toilets top to bottom, including the lid, seat and surrounding wood.
3. Clean cobwebs and dirt off the wooden ledges with the broom.
4. Sweep the bathrooms and the Art House bedroom.
5. Check toilet paper, hand soap and shower soap. Refill if running low.
6. Throw out the trash when it’s half full, otherwise it starts smelling.
7. **Once a week:** wipe down the shower.
8. **Twice a week:** sweep the pathway to the bathrooms.$pb$),
  ('role-yoga-shala', 'Role cards', 'Yoga shala', '1 person, Monday, Wednesday and Friday, about half an hour a day.', 'everyone', 97, $pb$> Use the right towels and cleaning spray on all surfaces.

## What to do

1. Clean the toilet top to bottom and all around it.
2. Clean the sink and wood counter top.
3. Wipe down the mirror and the wood ledges.
4. Sweep the yoga shala and around the wood chairs.
5. **Once a week:** mop the floor.$pb$),
  ('role-walkway-sweeper', 'Role cards', 'Walkway sweeper', '1 person, 3 days a week, about half an hour to an hour a day.', 'everyone', 98, $pb$> Choose the days based on weather, wind and how busy it is.

## What to do

1. Sweep all walkways around the dorms, the path to the main bathrooms and the path to the Honey House.
2. **Once a week:** sweep the male and female dorms, and mop the dorm floors.$pb$),
  ('role-dorm-bathrooms', 'Role cards', 'Dorm bathroom lead', '1 person, Monday to Saturday, about half an hour a day.', 'everyone', 99, $pb$> You must be trained before taking this role.

## What to do

1. Spray and wipe all wood counters and sinks, and spray the shower.
2. Wipe the wood ledges around the toilet area clear of debris and bugs.
3. Wipe down toilets and clean inside with the toilet brush.
4. Wipe down mirrors and stone ledges.
5. Spray the stone shower floors and sweep out leaves and dirt.
6. Sweep the bathroom floors.
7. Remove the bugs from the walls.
8. Throw out the trash when it’s half full, otherwise it starts smelling.
9. **Wednesday and Saturday:** mop the floors.
10. Wash your hands after cleaning the bathroom, every time! :)$pb$),
  ('role-garden-gnome', 'Role cards', 'Garden gnome, chickens and compost', '2 people, Monday, Wednesday, Friday and Sunday, about half an hour a day.', 'everyone', 100, $pb$## What to do

1. Carry the two buckets by the trash can to the chicken and compost area.
2. Add one large cup of feed (by the coop) to the large black tire.
3. Feed the chickens all leftovers in the large pile.
4. Check for eggs and put them in the egg drawer.
5. Add the compost bucket to the large pile and cover it with extra leaves.
6. **Twice a week:** water all hanging plants in the Honey House and Greenhouse.
7. **Once a week:** weed the Greenhouse garden.$pb$)
on conflict (slug) do update set section = excluded.section, title = excluded.title, summary = excluded.summary,
  audience = excluded.audience, sort = excluded.sort, body = excluded.body
  where playbook_pages.updated_by is null;
