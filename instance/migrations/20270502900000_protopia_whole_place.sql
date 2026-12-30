-- A retreat with the whole place (Bookings, "Book the whole place"; The year keeps its dates, people, price and notes).
--   year_items.whole_place: while its dates are held or confirmed, its nights are closed to new booking requests
--   (web: m20-stays/lib/closed-days-server.ts). Who may set it: private.year_items_guard already keeps held and confirmed
--   dates to admins, and nobody else can hold them, so a tick on an idea closes nothing.
-- Closes nothing by itself: every row starts as false. Run before the release that uses it. Safe to run again.
alter table public.year_items add column if not exists whole_place boolean not null default false;
comment on column public.year_items.whole_place is 'Held or confirmed: nobody else can ask for its nights';
notify pgrst, 'reload schema';
