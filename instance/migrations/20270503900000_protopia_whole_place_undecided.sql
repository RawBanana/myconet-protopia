-- Who has the place during an event in The year: only them, alongside co-living, or not decided yet (Bookings).
--   year_items.whole_place: true = the whole place, its nights are closed; false = alongside co-living; empty = not decided
-- It was true or false, and false only meant "nobody ticked it", so those become empty. Ticked ones stay ticked.
-- Opens and closes nothing: only true closes nights. Needs 20270502900000. Safe to run again: the second time does nothing.
do $$ begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'year_items' and column_name = 'whole_place' and is_nullable = 'NO') then
    alter table public.year_items
      alter column whole_place drop default,
      alter column whole_place drop not null,
      alter column whole_place type boolean using nullif(whole_place, false);
  end if;
end $$;
comment on column public.year_items.whole_place is 'Held or confirmed: true = nobody else can ask for its nights, false = alongside co-living, empty = not decided';
notify pgrst, 'reload schema';
