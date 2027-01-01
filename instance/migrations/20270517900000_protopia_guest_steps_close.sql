-- A guest's steps close by themselves (Roux, 1 Jan 2027): once someone has left, nobody is asked to do their steps any more;
-- once they're here, neither are the steps for before they came. Two functions from 20270406900000, nothing else:
--
--   guest_checklist_of  leaves those steps out, unless they were done. Kept after they left: what they still owe (only where
--                       the stay has a total and its money is in the portal), and steps set for after the day they leave
--   guest_today         shows what someone who left still owes for two weeks
--
-- Worked out when read, so a stay put back to "here" has its steps again. Safe to run again.

begin;
set local lock_timeout = '5s';

create or replace function private.guest_checklist_of(s public.stays)
 returns table (step_id uuid, key text, title text, note text, how text, anchor text, days smallint, own boolean, due date, state text, why text, owner_id uuid, by_id uuid, at timestamptz)
 language sql stable security definer set search_path to ''
as $$
  with t as (select private.community_today() as today, private.guest_types(s) as types),
  st as (
    select g.*, case g.anchor when 'arrival' then
             -- Approved close to its day: three days to do it (a message goes the same day), never past the arrival
             case when g.days < 0 then least(greatest(s.check_in + g.days, (coalesce(s.decided_at, s.created_at) at time zone 'America/Costa_Rica')::date + case g.how when 'message' then 0 else 3 end), s.check_in) else s.check_in + g.days end
           else s.check_out + g.days end as due
      from public.guest_steps g, t
     where g.removed_at is null and g.active and s.check_in is not null and s.dates_pending_since is null
       and s.stage in ('confirmed', 'deposit_paid', 'fully_paid', 'arriving', 'on_site', 'left')
       and (g.stay_id = s.id or g.stay_id is null and not (t.types && array['team', 'staff']) and (g.types = '{}' or g.types && t.types))
  )
  select st.id, st.key, st.title, st.note, st.how, st.anchor, st.days, st.stay_id is not null, st.due,
         case when m.state is not null then m.state when c.done then 'done' when st.due < t.today then 'late' else 'open' end,
         case when m.state is null and not coalesce(c.done, false) then c.why end,
         case when st.how = 'person' then coalesce(m.owner_id, st.owner_id, w.profile_id) end,
         case when m.state is not null then m.by_id end, case when m.state is not null then m.at end
    from st cross join t
    left join public.guest_step_marks m on m.stay_id = s.id and m.step_id = st.id
    left join public.welcomes w on w.stay_id = s.id
    left join lateral (select x.done, x.why from private.guest_step_check(st.key, s) x where st.how = 'portal'
                       union all select x.done, x.why from private.guest_message_check(st.id, s.id) x where st.how = 'message') c on true
   where st.due is not null
     -- Doesn't apply to this stay (no price here, for example)
     and not (st.how = 'portal' and c.done is null and m.state is null)
     -- They've left by then, or it's a step for leaving that would fall before they came
     and (st.anchor = 'departure' or st.days <= 0 or s.check_out is null or st.due < s.check_out)
     and (st.anchor = 'arrival' or st.due >= s.check_in)
     -- From before the step existed: only what is done, and what someone who left still owes
     and (st.due >= st.since or m.state is not null or coalesce(c.done, false) or st.key = 'paid' and s.stage = 'left')
     -- Nobody can do it any more: not shown unless it was done. What they still owe stays, and so does a step for after they left
     and (m.state is not null or coalesce(c.done, false) or not (
       (s.stage = 'left' or coalesce(s.check_out < t.today, false) and not s.ongoing) and not (st.anchor = 'departure' and st.days > 0) and coalesce(st.key, '') <> 'paid'
       -- For before they come, and they're here: the call, who welcomes them, how to get here
       or s.arrived_at is not null and st.anchor = 'arrival' and st.days < 0 and (st.how = 'person' or st.key in ('host', 'getting_here'))))
$$;

create or replace function public.guest_today()
 returns jsonb language plpgsql stable security definer set search_path to ''
as $$
declare me uuid := (select auth.uid()); host boolean := coalesce((select private.stays_host()), false); d date := private.community_today();
begin
  if me is null or not (host or coalesce(private.accepted_person(me), false)) then return '[]'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('stay', s.id, 'step', c.step_id, 'title', c.title, 'note', c.note, 'how', c.how, 'due', c.due, 'state', c.state, 'why', c.why,
              'mine', coalesce(c.owner_id = me, false), 'names', n.names, 'href', case when host then '/admin/stays/' || s.id end) order by (c.owner_id = me) desc nulls last, c.due, n.names, c.title), '[]')
    from public.stays s
    cross join lateral (select string_agg(coalesce(nullif(btrim(u.first_name), ''), btrim(p.first_name)), ' and ' order by p.is_booker desc, p.sort_order) as names
                          from public.stay_people p left join public.user_profiles u on u.id = p.profile_id where p.stay_id = s.id and not p.is_child) n
    cross join lateral private.guest_checklist_of(s) c
   where s.stage in ('confirmed', 'deposit_paid', 'fully_paid', 'arriving', 'on_site', 'left')
     and s.check_in <= d + 60 and coalesce(s.check_out, d) >= d - 14
     and not exists (select 1 from public.stay_people p join public.presence t on t.profile_id = p.profile_id where p.stay_id = s.id and t.presence = 'test')
     and c.state in ('open', 'late') and (c.due between d - 14 and d + 1 or c.key = 'paid' and s.stage = 'left')
     and (c.how = 'person' and (c.owner_id = me or host and c.owner_id is null)
       or c.how <> 'person' and host and (c.state = 'late' or c.why like 'WhatsApp could not%') and (c.due >= d - 7 or c.key = 'paid' and s.stage = 'left')
          and coalesce(c.key, '') not in ('still_coming', 'host', 'arrived')));
end $$;

revoke all on function private.guest_checklist_of(public.stays) from public, anon, authenticated;
revoke all on function public.guest_today() from public, anon;
grant execute on function public.guest_today() to authenticated;

notify pgrst, 'reload schema';
commit;
