-- Protopia: "Still coming?" on Today (Roux, 28 Dec 2026). A guest cancelled on WhatsApp weeks before and still showed as
-- arriving, so nobody checked. From 3 days before each arrival, the team sees the stay on Today and answers once:
--   Yes, still coming  stamps stays.still_coming_at/by; the stay leaves the list
--   Cancelled          the stay becomes Cancelled and its bed goes back on the calendar (private.stays_free_bed)
-- Nothing is sent to the guest either way: this is the team's own check (asking the guest on WhatsApp needs a Meta
-- template, later). Who answers: admins and the hospitality lead (private.stays_host), as on the stay page.

alter table public.stays add column if not exists still_coming_at timestamptz;
alter table public.stays add column if not exists still_coming_by uuid references auth.users(id) on delete set null;
comment on column public.stays.still_coming_at is 'The team checked the guest is still coming (Today, "Still coming?", from 3 days before)';

-- Arrivals in the next 3 days (not today: the arrival day has its own confirm) that nobody has checked yet
create or replace function private.still_coming_due()
 returns table (stay_id uuid, ref text, check_in date, names text, place text)
 language sql stable security definer set search_path to ''
as $$
  select s.id, s.ref, s.check_in,
         coalesce(string_agg(coalesce(nullif(btrim(u.first_name), ''), nullif(btrim(sp.first_name), ''), 'A guest'), ' and ' order by sp.sort_order)
                    filter (where not coalesce(sp.is_child, false)), 'A guest'),
         (select coalesce(i.code, i.name) from public.booking_items i where i.id = s.item_id)
    from public.stays s
    left join public.stay_people sp on sp.stay_id = s.id
    left join public.user_profiles u on u.id = sp.profile_id
   where s.stage in ('confirmed', 'deposit_paid', 'fully_paid', 'arriving')
     and s.still_coming_at is null
     and s.check_in between private.community_today() + 1 and private.community_today() + 3
     and not exists (select 1 from public.stay_people tp join public.presence t on t.profile_id = tp.profile_id
                      where tp.stay_id = s.id and t.presence = 'test')
   group by s.id
   order by s.check_in, s.ref
$$;
revoke all on function private.still_coming_due() from public, anon, authenticated;

-- For Today: the list, for those who may answer (empty for everyone else)
create or replace function public.still_coming_list()
 returns jsonb language sql stable security definer set search_path to ''
as $$
  select case when coalesce(private.stays_host(), false) then
    (select coalesce(jsonb_agg(jsonb_build_object('stay', d.stay_id, 'ref', d.ref, 'day', d.check_in, 'names', d.names, 'place', d.place)), '[]')
       from private.still_coming_due() d)
  else '[]'::jsonb end
$$;

create or replace function public.still_coming(p_stay uuid, p_coming boolean)
 returns void language plpgsql security definer set search_path to ''
as $$
declare me uuid := (select auth.uid());
begin
  if not coalesce(private.stays_host(), false) then
    raise exception 'Only the hosting team can answer this' using errcode = '42501';
  end if;
  if not exists (select 1 from private.still_coming_due() d where d.stay_id = p_stay) then
    raise exception 'This arrival isn''t waiting for an answer any more' using errcode = 'P0001';
  end if;
  if p_coming then
    update public.stays set still_coming_at = now(), still_coming_by = me where id = p_stay;
    insert into public.stay_events (stay_id, by, kind, body) values (p_stay, me, 'note', 'Still coming: checked from Today');
  else
    update public.stays set stage = 'not_coming', closed_as = 'cancelled', closed_at = now(), still_coming_at = now(), still_coming_by = me
     where id = p_stay;
    insert into public.stay_events (stay_id, by, kind, body) values (p_stay, me, 'note', 'Not coming: cancelled from Today. No email was sent.');
  end if;
end $$;

revoke all on function public.still_coming_list(), public.still_coming(uuid, boolean) from public, anon;
grant execute on function public.still_coming_list(), public.still_coming(uuid, boolean) to authenticated;
