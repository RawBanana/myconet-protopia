-- Protopia: "my stay" on WhatsApp names every room of a stay, with its dates.
-- It read only the stay's first room, so someone who changes rooms was told that they keep one the whole time.
-- Run after 20270330900000 (stay_rooms) and 20270422900000. Changes no rows. Safe to run again.
begin;
set local lock_timeout = '4s';

create or replace function private.hub_my_stay() returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('ref', s.ref, 'stage', s.stage, 'check_in', s.check_in, 'check_out', s.check_out, 'ongoing', s.ongoing, 'room', case when r.n > 1 then null else coalesce(r.first, i.name) end,
      'rooms', case when r.n > 1 then r.list end, 'room_changes', case when r.n > 1 then r.n - 1 end,
      'with', (select string_agg(p.first_name, ', ' order by p.sort_order) from public.stay_people p where p.stay_id = s.id and p.profile_id is distinct from (select auth.uid()))))
    || case when private.my_booking(s.id) then jsonb_build_object('currency', s.currency, 'price', s.total_amount, 'deposit', s.deposit_amount,
      'paid', (select coalesce(sum(m.amount), 0) from public.stay_payments m where m.stay_id = s.id and m.checked_at is not null),
      'paid_not_checked_yet', (select coalesce(sum(m.amount), 0) from public.stay_payments m where m.stay_id = s.id and m.checked_at is null),
      'still_open', (select o.owed from private.stay_owed(s.id) o), 'extra_charges', (select coalesce(jsonb_agg(jsonb_build_object('for', c.kind, 'amount', c.amount, 'currency', c.currency, 'note', c.note)), '[]') from public.stay_charges c where c.stay_id = s.id)) else '{}' end order by s.check_in desc), '[]')
    from public.stays s left join public.booking_items i on i.id = s.item_id
      left join lateral (select count(*) as n, min(x.name) as first, jsonb_agg(jsonb_build_object('room', x.name, 'from', q.starts_on, 'to', q.ends_on) order by q.starts_on) as list
        from public.stay_rooms q left join public.booking_items x on x.id = q.item_id where q.stay_id = s.id) r on true
    where private.my_stay(s.id) and s.closed_as is null and s.stage <> 'not_coming'
$$;
update private.hub_actions set about = 'the own stay of the person who writes: dates, room (or rooms, each from and to, when they change rooms: say all of them), price, deposit, what was paid, extra charges, what is still open'
 where name = 'my_stay';
commit;
