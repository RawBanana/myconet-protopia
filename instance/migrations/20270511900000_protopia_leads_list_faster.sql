-- The leads read faster (20270507900000 made leads_list). Same answer, but each table is read once for the whole list instead of
-- once per lead, so ten times the leads stays quick. Asked for one lead it reads only that one, and after it the few with the same
-- first name: they may be the same person (web/src/modules/people/leads.ts, alike). Only reads; no rows and no triggers change.
-- Safe to run twice.
begin;
set local lock_timeout = '5s';

-- "José María" and "jose" start with the same name
create or replace function private.lead_first_plain(p text) returns text language sql immutable set search_path = '' as $$
  select nullif(split_part(btrim(lower(regexp_replace(normalize(coalesce(p, ''), NFD), '[\u0300-\u036f]', '', 'g'))), ' ', 1), '') $$;
revoke all on function private.lead_first_plain(text) from public, anon, authenticated;

-- jit off: planning machine code for this took longer than running it
create or replace function public.leads_list(p_lead uuid default null) returns jsonb language plpgsql stable security definer set search_path = '' set jit = off as $$
declare v jsonb; v_ids uuid[];
begin
  perform private.lead_admin();
  if p_lead is null then
    v_ids := array(select id from public.leads order by last_seen_at desc limit 3000);
  else
    v_ids := array(select id from public.leads where id = p_lead) || array(
      select o.id from public.leads o join public.leads me on me.id = p_lead and o.id <> me.id
      where private.lead_first_plain(o.name) = private.lead_first_plain(me.name) order by o.last_seen_at desc limit 20);
  end if;
  with lk as materialized (select lead_id, kind, value from public.lead_keys where lead_id = any (v_ids)),
  k as materialized (
    select lead_id, coalesce(array_agg(value order by value) filter (where kind = 'phone'), '{}') as phones, coalesce(array_agg(value order by value) filter (where kind = 'email'), '{}') as emails,
      max(value) filter (where kind = 'instagram') as instagram, (max(value) filter (where kind = 'profile'))::uuid as profile_id from lk group by lead_id),
  -- The stay that says most about them now: one still open, else the newest
  st as materialized (
    select distinct on (x.lead_id) x.lead_id, sp.id as person_id, jsonb_build_object('id', t.id, 'ref', t.ref, 'stage', t.stage, 'closed_as', t.closed_as, 'closed_at', t.closed_at, 'check_in', t.check_in, 'check_out', t.check_out) as stay
    from (
      select k.lead_id, p.id from k join public.stay_people p on p.profile_id = k.profile_id
      union select lk.lead_id, p.id from lk join public.stay_people p on p.email = lk.value where lk.kind = 'email'
      union select lk.lead_id, p.id from lk join (select person_id, private.lead_phone(phone) as phone from public.stay_contacts) c on c.phone = lk.value
        join public.stay_people p on p.id = c.person_id and p.email is null and p.profile_id is null where lk.kind = 'phone') x
    join public.stay_people sp on sp.id = x.id and not sp.is_child join public.stays t on t.id = sp.stay_id
    order by x.lead_id, (t.stage not in ('not_coming', 'left') and coalesce(t.check_out, current_date) >= current_date) desc, t.stage in ('confirmed', 'deposit_paid', 'fully_paid', 'arriving', 'on_site', 'left') desc, t.created_at desc, t.check_in, t.id),
  lb as materialized (
    select lk.lead_id, array_agg(distinct x) as labels from lk join (select private.lead_phone(phone) as phone, labels from public.whatsapp_contacts where labels <> '{}') c on c.phone = lk.value, unnest(c.labels) x
    where lk.kind = 'phone' group by lk.lead_id),
  -- Which email and which message is the last is settled first, so only those texts are read
  el as materialized (
    select lk.lead_id, (array_agg(m.id order by m.created_at desc))[1] as id, bool_or(m.direction = 'outbound' and m.status <> 'failed') as answered
    from lk join public.email_messages m on m.contact_email = lk.value where lk.kind = 'email' group by lk.lead_id),
  wl as materialized (
    select f.lead_id, (array_agg(m.id order by m.created_at desc))[1] as id, bool_or(m.direction = 'outbound' and coalesce(m.status, '') <> 'failed') as answered
    from (select k.lead_id, unnest(private.lead_phone_forms(k.phones)) as phone from k) f join public.whatsapp_messages m on m.contact_phone = f.phone
    where coalesce(m.message_type, '') <> 'reaction' group by f.lead_id)
  select coalesce(jsonb_agg(to_jsonb(r) order by r.id is distinct from p_lead, r.last_seen_at desc), '[]') into v from (
    select l.id, l.name, l.source, l.first_seen_at, l.last_seen_at, l.closed_as, l.closed_at, coalesce(k.phones, '{}') as phones, coalesce(k.emails, '{}') as emails, k.instagram, k.profile_id,
      p.role, p.avatar_url, coalesce(p.username, '') as username,
      (select pr.presence from public.presence pr where pr.profile_id = k.profile_id and (pr.ends_on is null or pr.ends_on >= current_date) limit 1) as presence,
      st.person_id, st.stay, coalesce(lb.labels, '{}') as labels, case when w.id is not null then jsonb_build_object('at', w.created_at, 'in', w.direction = 'inbound', 'type', w.message_type, 'text', left(w.body, 160)) end as whatsapp,
      case when e.id is not null then jsonb_build_object('at', e.created_at, 'in', e.direction = 'inbound', 'type', case when e.provider_id like 'web-newsletter-%' then 'newsletter' when e.provider_id like 'web-%' then 'website' else 'email' end,
        'text', left(coalesce(e.subject, e.body_text), 160)) end as email,
      coalesce(wl.answered, false) or coalesce(el.answered, false) as answered
    from public.leads l
    left join k on k.lead_id = l.id
    left join public.user_profiles p on p.id = k.profile_id
    left join st on st.lead_id = l.id
    left join lb on lb.lead_id = l.id
    left join el on el.lead_id = l.id
    left join public.email_messages e on e.id = el.id
    left join wl on wl.lead_id = l.id
    left join public.whatsapp_messages w on w.id = wl.id
    where l.id = any (v_ids)
  ) r;
  return v;
end $$;
revoke all on function public.leads_list(uuid) from public, anon;
grant execute on function public.leads_list(uuid) to authenticated;
commit;
