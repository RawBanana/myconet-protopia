# M19 — Map

The land with every place on it. Route: `/map` (in the v4 menu under Community, after Amenities & tools).

- **The picture** is the community's site plan or aerial photo: `community_settings.site_map_url`, the same
  one the Amenities map uses. Admins upload it in Admin › Bookings › Map.
- **Places** are rows in `places` (migration `supabase/migrations/20261211000000_places.sql`): `slug`, `name`,
  `kind`, `map_x` / `map_y` (percent of the picture), `photo_url`, `description`, plus an optional `circle`
  that looks after it and an optional task (`project_id`). Kinds: stay, space, amenity, garden, water,
  nature, gathering, other (`lib/places.ts › KIND_META` gives each a label, icon and pin colour).
- **Bookable things** stay in `booking_items`. One whose pin sits on a place (within 3% of the picture,
  `lib/places.ts › NEAR`) shows in that place's card ("Book …" / "To book here"); the others get their own pin.
- **A place's card** has its photo, kind and circle, the description, a booking button, the circle and the
  task. On a computer it opens beside the pin; on a phone under the map.
- **Who changes places:** admins, and circle leads for places of the circles they lead ("Edit places":
  add, edit, place or move the pin, remove). Photos go to the public `branding` bucket, so only admins can
  upload them. Everyone signed in reads.
- **Links:** `/map?place=<slug>` opens a place's card; `/map?kind=water` starts filtered.

The map itself (zoom, drag, pinch, the card, the list beside it) is the shared
`core/components/v4/SiteMap.tsx`, also behind the Amenities map (`m15-bookings/AmenitiesMap.tsx`).

**Importing places** (for example from the second brain): insert rows by `slug` with
`on conflict (slug) do update` for the fields you own. Never add a second row for the same place.

**Second brain:** places aren't written to the second brain yet. Follow-up: a `places/` note per place
(front matter: kind, circle, visibility `members`, a link to `/map?place=<slug>`), updated in place.

Since v4.110.0 there can be more photos after the cover (`photos`, text[]): shown as a swipe strip (`core/components/PhotoStrip.tsx`). Editing them in the forms is still to do.

## Finds and trails

- **Finds** (`finds`): Find, Art, Special place, Bench or Mystery sign, with a photo, a story, a spot and, if someone picks
  one, an emoji on the pin instead of the icon (`emoji`). Accepted people read and add them
  (`private.i_am_accepted()`); whoever added one and the team (admins, circle leads) change it; the team hides it.
  Photos go to the bucket `finds`, redrawn on the phone first (`lib/finds.ts › smallPhoto`), so no location goes with them.
- **Trails** (`trails`, `trail_stops`): the team joins finds and places. The first stop shows, the next ones show their
  clue until someone taps "Show me where it is". How far someone got stays on their phone. Saved with `save_trail()`.
  A stop with an `answer` is a riddle: it shows once someone types the answer (`lib/finds.ts › solves`), or gives up after a
  wrong one. The answer goes to the browser: it's a game, not a secret. `treasure` makes the map look like old paper, with an
  X at the last stop.
- **The public website** shows only what an admin ticked (`on_website` on finds, trails and places; WebsiteModal.tsx). A
  change by anyone else unticks it. `website_map()` gives the website's server its picture, the spots and the trails,
  without anyone's name, coordinates or places people sleep in (kind `stay`). A trail shows once two of its stops are ticked.

## From the air, with GPS

- **Pictures** (`map_setup`, one row; SetupModal.tsx, admins): one from the air for people here and another for the
  website. Both show the same view as the drawn map, so a pin's percent fits all three. Without them the drawn map shows,
  and the website shows no map.
- **Lining up** (`lib/geo.ts`): an admin stands at two or more spots at least 60 m apart that can be seen in the picture,
  and taps each one. That gives the turn, scale and shift between coordinates and the picture (`fit`). `private.on_picture()`
  does the same sum for the website: change both together.
- **A find's coordinates** (`finds.lat/lng`) come from "I'm standing there". Its pin follows from them; a tap on the picture
  clears them.
- **A trail's path** is walked (`trails.walked`, coordinates: recorded in the page or from a GPX file) or drawn
  (`trails.drawn`, percent). It shows only as far as the last stop someone found. Recording needs the page open and the
  screen on, because browsers stop giving a location otherwise (`gps.ts`); a walking app with GPX export has no such limit.
- The location is asked for only after a tap. `Permissions-Policy` allows it for this site's own pages.
