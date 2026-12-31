-- Protopia: everyone new is a lead, and one timeline per person (Roux, 30 Dec 2026).
--
-- * public.leads: one row per person who reached the community, whichever way they came in: WhatsApp, email, a form or the
--   newsletter box on the website, Instagram, a booking request, an interest sign-up, a portal account, or added by hand.
-- * public.lead_keys: what they're known by (phone, email, Instagram, portal account). A key belongs to one lead, so someone
--   who writes on WhatsApp and then books is one lead. Two people who share a phone stay two (see private.lead_seen).
-- * public.lead_events: what the team did on the lead itself: a note, "not a lead", open again.
-- Where a lead stands (new, in conversation, asked to stay, booked) isn't stored: it is read from the messages and the stay.
-- Triggers add leads. They never stop what they listen to: a problem here is a warning in the log.
-- * public.person_timeline(): everything with one person, newest first, a page at a time. Read when someone's page opens.
-- Who sees what: leads, messages and laundry are for admins, as in the Inbox; the hospitality lead gets the stay's part.
-- Nothing is reachable except through the functions below. Safe to run again.
begin;
-- Gives up rather than hold up the messages behind it
set local lock_timeout = '5s';

create table if not exists public.leads (
  id             uuid primary key default gen_random_uuid(),
  name           text check (length(name) <= 200),
  -- Which name wins: 1 a profile name on WhatsApp or Instagram, 2 typed in a form or email, 3 on a stay or account, 4 the team
  name_rank      smallint not null default 0,
  -- How they first came in
  source         text not null check (source in ('whatsapp', 'email', 'website', 'newsletter', 'instagram', 'booking', 'interest', 'portal', 'hand')),
  first_seen_at  timestamptz not null default now(),
  last_seen_at   timestamptz not null default now(),
  closed_as      text check (closed_as in ('not_lead', 'not_interested')),
  closed_at      timestamptz,
  created_at     timestamptz not null default now()
);
create table if not exists public.lead_keys (
  kind     text not null check (kind in ('phone', 'email', 'instagram', 'profile')),
  value    text not null check (length(value) between 3 and 320),
  lead_id  uuid not null references public.leads(id) on delete cascade,
  primary key (kind, value)
);
create index if not exists lead_keys_lead on public.lead_keys (lead_id);
create table if not exists public.lead_events (
  id       bigint generated always as identity primary key,
  lead_id  uuid not null references public.leads(id) on delete cascade,
  at       timestamptz not null default now(),
  by       uuid references public.user_profiles(id) on delete set null,
  kind     text not null check (kind in ('note', 'not_lead', 'not_interested', 'reopened')),
  body     text check (length(body) <= 2000)
);
create index if not exists lead_events_lead on public.lead_events (lead_id, at desc);
alter table public.leads enable row level security;
alter table public.lead_keys enable row level security;
alter table public.lead_events enable row level security;
revoke all on public.leads, public.lead_keys, public.lead_events from public, anon, authenticated;
grant all on public.leads, public.lead_keys, public.lead_events to service_role;

-- ── Who is who ───────────────────────────────────────────────────────────────

-- Digits only, as WhatsApp gives a number. WhatsApp adds a 1 after Mexico's 52 and a 9 after Argentina's 54; people don't
create or replace function private.lead_phone(p text) returns text language sql immutable set search_path = '' as $$
  select case when d ~ '^521[0-9]{10}$' then '52' || substr(d, 4) when d ~ '^549[0-9]{10}$' then '54' || substr(d, 4) when d ~ '^[0-9]{7,16}$' then d end
  from (select ltrim(regexp_replace(coalesce(p, ''), '[^0-9]', '', 'g'), '0') d) x $$;
-- The ways that number can be written in whatsapp_messages.contact_phone
create or replace function private.lead_phone_forms(p text[]) returns text[] language sql immutable set search_path = '' as $$
  select coalesce(array_agg(f), '{}') from unnest(p) k cross join lateral unnest(array[k,
    case when k ~ '^52[0-9]{10}$' then '521' || substr(k, 3) end, case when k ~ '^54[0-9]{10}$' then '549' || substr(k, 3) end]) f where f is not null $$;
create or replace function private.lead_email(p text) returns text language sql immutable set search_path = '' as $$
  select case when e ~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' and length(e) <= 320 then e end from (select lower(btrim(coalesce(p, ''))) e) x $$;
create or replace function private.lead_first(p text) returns text language sql immutable set search_path = '' as $$
  select nullif(lower(split_part(btrim(coalesce(p, '')), ' ', 1)), '') $$;

/*
 * Someone was here: finds their lead by any of these, or makes one. Keys that belong to two leads bring them together,
 * except when both have an email of their own and their first names differ: a couple with one phone, or a phone typed for
 * someone else. Then the account wins over the email and the email over the phone, and the key stays where it was.
 * p_force: a person on the team says these belong together.
 */
create or replace function private.lead_seen(p_source text, p_name text, p_at timestamptz, p_phone text default null, p_email text default null,
  p_instagram text default null, p_profile uuid default null, p_rank int default 1, p_last timestamptz default null, p_force uuid default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_phone text := private.lead_phone(p_phone); v_email text := private.lead_email(p_email);
  v_name text := nullif(left(btrim(coalesce(p_name, '')), 200), ''); v_last timestamptz := coalesce(p_last, p_at);
  v_profile uuid := p_profile; v_lead uuid := p_force; v_other uuid; k record; v_a text; v_b text;
begin
  -- Their portal account, when the email or number is one we know
  if v_profile is null and v_email is not null then select p.id into v_profile from auth.users u join public.user_profiles p on p.id = u.id where u.email = v_email limit 1; end if;
  if v_profile is null and v_phone is not null then
    select user_id into v_profile from public.whatsapp_team_people where private.lead_phone(phone) = v_phone limit 1;
    if v_profile is null then select profile_id into v_profile from public.profile_contacts where private.lead_phone(phone) = v_phone limit 1; end if;
  end if;
  if v_phone is null and v_email is null and p_instagram is null and v_profile is null then return null; end if;
  -- Two messages at once from someone new make one lead
  perform pg_advisory_xact_lock(hashtext('protopia-leads'));

  for k in select * from (values (1, 'profile', v_profile::text), (2, 'email', v_email), (3, 'instagram', p_instagram), (4, 'phone', v_phone)) x(n, kind, value) where value is not null order by n loop
    select lead_id into v_other from public.lead_keys where kind = k.kind and value = k.value;
    if v_lead is null then
      -- A number alone doesn't say who it is when this person has another email and another name than the lead with that number
      if v_other is not null and k.kind = 'phone' and v_email is not null
         and exists (select 1 from public.lead_keys where lead_id = v_other and kind = 'email')
         and private.lead_first(v_name) is distinct from (select private.lead_first(name) from public.leads where id = v_other) then continue; end if;
      v_lead := v_other;
    elsif v_other is not null and v_other <> v_lead then
      select private.lead_first(name) into v_a from public.leads where id = v_lead;
      select private.lead_first(name) into v_b from public.leads where id = v_other;
      if p_force is null and coalesce(v_name, '') <> '' then v_a := private.lead_first(v_name); end if;
      if p_force is null and v_a is distinct from v_b
         and exists (select 1 from public.lead_keys where lead_id = v_other and kind in ('email', 'profile'))
         and (v_email is not null or exists (select 1 from public.lead_keys where lead_id = v_lead and kind in ('email', 'profile'))) then continue; end if;
      -- Two portal accounts are two people, whatever they share
      if exists (select 1 from public.lead_keys where lead_id = v_other and kind = 'profile' and value is distinct from v_profile::text)
         and (v_profile is not null or exists (select 1 from public.lead_keys where lead_id = v_lead and kind = 'profile')) then continue; end if;
      update public.lead_keys set lead_id = v_lead where lead_id = v_other;
      update public.lead_events set lead_id = v_lead where lead_id = v_other;
      update public.leads l set
        source = case when o.first_seen_at < l.first_seen_at then o.source else l.source end,
        first_seen_at = least(l.first_seen_at, o.first_seen_at), last_seen_at = greatest(l.last_seen_at, o.last_seen_at),
        name = case when l.name is null or o.name_rank > l.name_rank then coalesce(o.name, l.name) else l.name end, name_rank = greatest(l.name_rank, o.name_rank)
        from public.leads o where l.id = v_lead and o.id = v_other;
      delete from public.leads where id = v_other;
    end if;
  end loop;

  if v_lead is null then
    insert into public.leads (name, name_rank, source, first_seen_at, last_seen_at) values (v_name, case when v_name is null then 0 else p_rank end, p_source, p_at, v_last) returning id into v_lead;
  else
    update public.leads set
      name = case when v_name is not null and (name is null or p_rank >= name_rank) then v_name else name end,
      name_rank = case when v_name is not null and (name is null or p_rank >= name_rank) then p_rank else name_rank end,
      source = case when p_at < first_seen_at then p_source else source end,
      first_seen_at = least(first_seen_at, p_at), last_seen_at = greatest(last_seen_at, v_last)
      where id = v_lead;
    -- Someone who wasn't interested and writes again is open again
    if exists (select 1 from public.leads where id = v_lead and closed_as = 'not_interested' and v_last > closed_at) and p_source <> 'hand' then
      update public.leads set closed_as = null, closed_at = null where id = v_lead;
      insert into public.lead_events (lead_id, kind, at) values (v_lead, 'reopened', v_last);
    end if;
  end if;
  insert into public.lead_keys (kind, value, lead_id) select x.kind, x.value, v_lead
    from (values ('phone', v_phone), ('email', v_email), ('instagram', p_instagram), ('profile', v_profile::text)) x(kind, value) where x.value is not null
    -- One account each
    and not (x.kind = 'profile' and exists (select 1 from public.lead_keys where lead_id = v_lead and kind = 'profile'))
    on conflict (kind, value) do nothing;
  return v_lead;
end $$;

-- A machine's address, or our own: not a person
create or replace function private.lead_machine(p_email text, p_mailbox text) returns boolean language sql immutable set search_path = '' as $$
  select split_part(e, '@', 2) = split_part(lower(coalesce(p_mailbox, '')), '@', 2)
    or split_part(e, '@', 1) ~ '(no-?_?reply|do-?_?not-?_?reply|mailer-daemon|^postmaster$|^bounces?([+-]|$)|^notifications?([+-]|$))'
  from (select lower(p_email) e) x $$;
-- "Phone: +506 8888 0000" among the answers of a form on the website
create or replace function private.lead_form_phone(p text) returns text language sql immutable set search_path = '' as $$
  select (regexp_match(coalesce(p, ''), '(?:^|\n)(?:Phone|WhatsApp)[^:\n]{0,40}: *(\+?[0-9][0-9 ().-]{6,24})', 'i'))[1] $$;

-- ── What makes a lead ────────────────────────────────────────────────────────

-- Waits two seconds at most for another lead being made: a statement that ran out of time would take the message with it
create or replace function private.lead_on_change() returns trigger language plpgsql security definer set search_path = '' set lock_timeout = '2s' as $$
declare s record;
begin
  begin
    case tg_table_name
      when 'whatsapp_contacts' then
        if new.messages_in > 0 then
          perform private.lead_seen('whatsapp', coalesce(new.name_by_team, new.whatsapp_name), new.first_seen_at, new.phone, p_rank => case when new.name_by_team is null then 1 else 4 end, p_last => new.last_seen_at);
        end if;
      when 'email_messages' then
        if new.direction = 'inbound' and not private.lead_machine(new.contact_email, new.mailbox) then
          perform private.lead_seen(case when new.provider_id like 'web-newsletter-%' then 'newsletter' when new.provider_id like 'web-%' then 'website' else 'email' end,
            new.contact_name, new.created_at, case when new.provider_id like 'web-%' then private.lead_form_phone(new.body_text) end, new.contact_email, p_rank => 2);
        end if;
      when 'instagram_contacts' then
        perform private.lead_seen('instagram', coalesce(new.name, '@' || new.username), new.first_seen_at, p_instagram => new.ig_id, p_last => new.last_seen_at);
      when 'year_interest' then
        perform private.lead_seen('interest', new.name, new.created_at, to_jsonb(new)->>'phone', new.email, p_rank => 2);
      when 'user_profiles' then
        -- A placeholder the team made comes with its stay, below
        if exists (select 1 from auth.users u where u.id = new.id and coalesce(u.raw_user_meta_data->>'placeholder', '') <> 'true' and coalesce(u.raw_app_meta_data->>'ghost', '') <> 'true') then
          perform private.lead_seen('portal', concat_ws(' ', nullif(btrim(new.first_name), ''), nullif(btrim(new.last_name), '')), new.created_at, p_email => (select email from auth.users where id = new.id), p_profile => new.id, p_rank => 3);
        end if;
      when 'profile_contacts' then
        if new.phone is not null or new.email is not null then
          select concat_ws(' ', nullif(btrim(first_name), ''), nullif(btrim(last_name), '')) as name, created_at into s from public.user_profiles where id = new.profile_id;
          perform private.lead_seen('portal', s.name, s.created_at, new.phone, new.email, p_profile => new.profile_id, p_rank => 3);
        end if;
      else -- stay_people and stay_contacts
        select p.first_name, p.last_name, p.email, p.profile_id, p.is_child, c.phone, t.created_at, t.entered_via, t.source_channel into s
          from public.stay_people p join public.stays t on t.id = p.stay_id left join public.stay_contacts c on c.person_id = p.id
          where p.id = case tg_table_name when 'stay_people' then (to_jsonb(new)->>'id')::uuid else (to_jsonb(new)->>'person_id')::uuid end;
        if found and not s.is_child then
          perform private.lead_seen(case when s.entered_via <> 'hand' then 'booking' when s.source_channel in ('whatsapp', 'instagram', 'email') then s.source_channel else 'hand' end,
            concat_ws(' ', s.first_name, nullif(btrim(s.last_name), '')), s.created_at, s.phone, s.email, p_profile => s.profile_id, p_rank => 3);
        end if;
    end case;
  exception when others then
    raise warning 'leads (%): %', tg_table_name, sqlerrm;
  end;
  return null;
end $$;

-- A stay added by mistake and undone, or personal details deleted when their time is up, don't live on as a lead
create or replace function private.lead_on_delete() returns trigger language plpgsql security definer set search_path = '' set lock_timeout = '2s' as $$
declare v_phone text; v_lead uuid;
begin
  begin
    if tg_table_name = 'stay_contacts' then
      v_phone := private.lead_phone(old.phone);
      if v_phone is not null and not exists (select 1 from public.whatsapp_messages where contact_phone = any (private.lead_phone_forms(array[v_phone])))
         and not exists (select 1 from public.stay_contacts where private.lead_phone(phone) = v_phone) and not exists (select 1 from public.profile_contacts where private.lead_phone(phone) = v_phone) then
        delete from public.lead_keys where kind = 'phone' and value = v_phone returning lead_id into v_lead;
      end if;
    else
      select lead_id into v_lead from public.lead_keys where (kind = 'profile' and value = old.profile_id::text) or (kind = 'email' and value = old.email) limit 1;
    end if;
    if v_lead is not null then
      delete from public.leads l where l.id = v_lead and l.source in ('hand', 'booking')
        and not exists (select 1 from public.lead_events e where e.lead_id = l.id)
        and not exists (select 1 from public.lead_keys k where k.lead_id = l.id and (
          (k.kind = 'phone' and exists (select 1 from public.whatsapp_messages m where m.contact_phone = any (private.lead_phone_forms(array[k.value]))))
          or (k.kind = 'email' and (exists (select 1 from public.email_messages m where m.contact_email = k.value) or exists (select 1 from public.stay_people p where p.email = k.value)))
          or (k.kind = 'profile' and (exists (select 1 from public.stay_people p where p.profile_id::text = k.value)
            or exists (select 1 from auth.users u where u.id::text = k.value and coalesce(u.raw_user_meta_data->>'placeholder', '') <> 'true')))
          or k.kind = 'instagram'));
    end if;
  exception when others then
    raise warning 'leads (% deleted): %', tg_table_name, sqlerrm;
  end;
  return null;
end $$;

-- The tables to listen to. Instagram's come with their own change (20270215900000): run this function once more after it
create or replace function private.leads_watch() returns text[] language plpgsql set search_path = '' as $$
declare t record; v_on text[] := '{}';
begin
  for t in select * from (values
    ('whatsapp_contacts', 'insert or update of messages_in, name_by_team'), ('email_messages', 'insert'), ('instagram_contacts', 'insert or update of name, username, last_seen_at'),
    ('year_interest', 'insert'), ('user_profiles', 'insert'), ('profile_contacts', 'insert or update of phone, email'),
    ('stay_people', 'insert or update of email, profile_id, first_name, last_name'), ('stay_contacts', 'insert or update of phone')) x(name, what) loop
    if to_regclass('public.' || t.name) is null then continue; end if;
    execute format('drop trigger if exists lead_on_change on public.%I', t.name);
    execute format('create trigger lead_on_change after %s on public.%I for each row execute function private.lead_on_change()', t.what, t.name);
    v_on := v_on || t.name;
  end loop;
  drop trigger if exists lead_on_delete on public.stay_people;
  create trigger lead_on_delete after delete on public.stay_people for each row execute function private.lead_on_delete();
  drop trigger if exists lead_on_delete on public.stay_contacts;
  create trigger lead_on_delete after delete on public.stay_contacts for each row execute function private.lead_on_delete();
  return v_on;
end $$;

-- ── Reading ──────────────────────────────────────────────────────────────────

create or replace function private.lead_admin() returns void language plpgsql stable set search_path = '' as $$
begin
  if not coalesce((select private.stays_admin()), false) then raise exception 'Only admins see leads.' using errcode = '42501'; end if;
end $$;

-- Every lead with what its state is worked out from (web/src/modules/people/leads.ts), newest first; one with p_lead
create or replace function public.leads_list(p_lead uuid default null) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v jsonb;
begin
  perform private.lead_admin();
  select coalesce(jsonb_agg(to_jsonb(r) order by r.last_seen_at desc), '[]') into v from (
    select l.id, l.name, l.source, l.first_seen_at, l.last_seen_at, l.closed_as, l.closed_at, k.phones, k.emails, k.instagram, k.profile_id,
      p.role, p.avatar_url, coalesce(p.username, '') as username,
      (select pr.presence from public.presence pr where pr.profile_id = k.profile_id and (pr.ends_on is null or pr.ends_on >= current_date) limit 1) as presence,
      s.person_id, s.stay, w.labels, w.last as whatsapp, e.last as email,
      w.answered or e.answered as answered
    from (select * from public.leads x where p_lead is null or x.id = p_lead order by x.last_seen_at desc limit 1000) l
    cross join lateral (select coalesce(array_agg(value order by value) filter (where kind = 'phone'), '{}') as phones, coalesce(array_agg(value order by value) filter (where kind = 'email'), '{}') as emails,
      max(value) filter (where kind = 'instagram') as instagram, (max(value) filter (where kind = 'profile'))::uuid as profile_id from public.lead_keys where lead_id = l.id) k
    left join public.user_profiles p on p.id = k.profile_id
    -- The stay that says most about them now: one still open, else the newest
    left join lateral (
      select sp.id as person_id, jsonb_build_object('id', t.id, 'ref', t.ref, 'stage', t.stage, 'closed_as', t.closed_as, 'closed_at', t.closed_at, 'check_in', t.check_in, 'check_out', t.check_out) as stay
      from public.stay_people sp join public.stays t on t.id = sp.stay_id
      where not sp.is_child and (sp.profile_id = k.profile_id or sp.email = any (k.emails)
        or (sp.email is null and sp.profile_id is null and exists (select 1 from public.stay_contacts c where c.person_id = sp.id and private.lead_phone(c.phone) = any (k.phones))))
      order by (t.stage not in ('not_coming', 'left') and coalesce(t.check_out, current_date) >= current_date) desc, t.stage in ('confirmed', 'deposit_paid', 'fully_paid', 'arriving', 'on_site', 'left') desc, t.created_at desc limit 1) s on true
    cross join lateral (select
      (select coalesce(array_agg(distinct x), '{}') from public.whatsapp_contacts c, unnest(c.labels) x where private.lead_phone(c.phone) = any (k.phones)) as labels,
      (select jsonb_build_object('at', m.created_at, 'in', m.direction = 'inbound', 'type', m.message_type, 'text', left(m.body, 160)) from public.whatsapp_messages m
        where m.contact_phone = any (private.lead_phone_forms(k.phones)) and coalesce(m.message_type, '') <> 'reaction' order by m.created_at desc limit 1) as last,
      exists (select 1 from public.whatsapp_messages m where m.contact_phone = any (private.lead_phone_forms(k.phones)) and m.direction = 'outbound' and coalesce(m.message_type, '') <> 'reaction' and coalesce(m.status, '') <> 'failed') as answered) w
    cross join lateral (select
      (select jsonb_build_object('at', m.created_at, 'in', m.direction = 'inbound', 'type', case when m.provider_id like 'web-newsletter-%' then 'newsletter' when m.provider_id like 'web-%' then 'website' else 'email' end, 'text', left(coalesce(m.subject, m.body_text), 160))
        from public.email_messages m where m.contact_email = any (k.emails) order by m.created_at desc limit 1) as last,
      exists (select 1 from public.email_messages m where m.contact_email = any (k.emails) and m.direction = 'outbound' and m.status <> 'failed') as answered) e
  ) r;
  return v;
end $$;

-- The lead behind a phone, an email, an Instagram account, a portal account, or a guest on a stay
create or replace function private.lead_of(p_kind text, p_value text) returns uuid language sql stable security definer set search_path = '' as $$
  select lead_id from public.lead_keys where kind = p_kind and value = case p_kind when 'phone' then private.lead_phone(p_value) when 'email' then private.lead_email(p_value) else p_value end $$;
create or replace function public.lead_find(p_kind text, p_value text) returns uuid language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.lead_admin();
  return private.lead_of(p_kind, p_value);
end $$;

/*
 * Everything with one person, newest first: { lead_id, items, more }. By their lead (admins), their portal account, or
 * their place on a stay. p_before: the moment the page before ended at. Items of the same moment stay on one page.
 */
create or replace function public.person_timeline(p_lead uuid default null, p_profile uuid default null, p_person uuid default null, p_before timestamptz default null, p_limit int default 60)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_admin boolean := coalesce((select private.stays_admin()), false);
  v_lim int := least(greatest(coalesce(p_limit, 60), 10), 200); v_to timestamptz := coalesce(p_before, 'infinity');
  v_lead uuid; v_profiles uuid[]; v_phones text[]; v_emails text[]; v_ig text[] := '{}'; v_stays uuid[]; v_all jsonb := '[]'; v_page jsonb; v_part jsonb; v_full boolean := false;
begin
  if not v_admin and not coalesce((select private.stays_host()), false) then raise exception 'Only the team sees this.' using errcode = '42501'; end if;
  if p_lead is not null and not v_admin then perform private.lead_admin(); end if;

  -- What they're known by: what the page was opened with, their lead's keys, their account and their stays
  v_profiles := array_remove(array[p_profile, (select profile_id from public.stay_people where id = p_person)], null);
  v_emails := array(select email from public.stay_people where id = p_person and email is not null union select email from auth.users where id = any (v_profiles) and email is not null
    union select email from public.stay_people where profile_id = any (v_profiles) and email is not null union select email from public.profile_contacts where profile_id = any (v_profiles) and email is not null);
  v_phones := array(select private.lead_phone(c.phone) from public.stay_contacts c join public.stay_people p on p.id = c.person_id where (p.id = p_person or p.profile_id = any (v_profiles)) and c.phone is not null
    union select private.lead_phone(phone) from public.profile_contacts where profile_id = any (v_profiles) and phone is not null);
  v_lead := coalesce(p_lead, (select private.lead_of('profile', x::text) from unnest(v_profiles) x limit 1), (select private.lead_of('email', x) from unnest(v_emails) x where private.lead_of('email', x) is not null limit 1),
    (select private.lead_of('phone', x) from unnest(v_phones) x where private.lead_of('phone', x) is not null limit 1));
  if v_lead is not null then
    v_profiles := array(select unnest(v_profiles) union select value::uuid from public.lead_keys where lead_id = v_lead and kind = 'profile');
    v_emails := array(select unnest(v_emails) union select value from public.lead_keys where lead_id = v_lead and kind = 'email');
    v_phones := array(select unnest(v_phones) union select value from public.lead_keys where lead_id = v_lead and kind = 'phone');
    v_ig := array(select value from public.lead_keys where lead_id = v_lead and kind = 'instagram');
  end if;
  v_phones := array_remove(v_phones, null);
  v_stays := array(select p.stay_id from public.stay_people p where p.id = p_person or p.profile_id = any (v_profiles) or p.email = any (v_emails)
    or (p.email is null and p.profile_id is null and not p.is_child and exists (select 1 from public.stay_contacts c where c.person_id = p.id and private.lead_phone(c.phone) = any (v_phones))));

  -- Each part gives one more than a page holds, so "more" is known without counting (now and then the last page is empty)
  -- The stay: asked, approved, paid, arrived, notes
  select coalesce(jsonb_agg(to_jsonb(x)), '[]') into v_part from (
    select 'stay-' || e.id as id, e.at, case when e.kind in ('paid', 'wise', 'checked', 'matched', 'deal') then 'money' when e.kind = 'note' then 'note' else 'stay' end as kind,
      e.kind as what, e.body, t.ref as extra, '/admin/stays/' || e.stay_id as href, private.lead_who(e.by) as by
    from public.stay_events e join public.stays t on t.id = e.stay_id where e.stay_id = any (v_stays) and e.at < v_to order by e.at desc fetch first (v_lim + 1) rows with ties) x;
  v_all := v_all || v_part; v_full := v_full or jsonb_array_length(v_part) > v_lim;
  -- Tasks given to them, and finished
  select coalesce(jsonb_agg(to_jsonb(x)), '[]') into v_part from (
    select 'task-' || d.id as id, d.created_at as at, 'task' as kind, case when d.status = 'done' then 'task_done' else 'task' end as what, d.title as body, null as extra,
      case when d.project_id is null then '/operations?task=' || d.id else '/operations/' || d.project_id || '?task=' || d.id end as href, null as by
    from public.deliverables d where (d.assignee_id = any (v_profiles) or d.people && v_profiles) and d.created_at < v_to order by d.created_at desc fetch first (v_lim + 1) rows with ties) x;
  v_all := v_all || v_part; v_full := v_full or jsonb_array_length(v_part) > v_lim;
  select coalesce(jsonb_agg(to_jsonb(x)), '[]') into v_part from (
    select 'account-' || p.id as id, p.created_at as at, 'portal' as kind, 'account' as what, null as body, null as extra, null as href, null as by from public.user_profiles p where p.id = any (v_profiles) and p.created_at < v_to
    union all select 'event-' || r.event_id || r.user_id, r.created_at, 'portal', 'event', v.title, r.status, '/calendar', null
      from public.event_rsvps r join public.events v on v.id = r.event_id where r.user_id = any (v_profiles) and r.created_at < v_to order by 2 desc fetch first (v_lim + 1) rows with ties) x;
  v_all := v_all || v_part; v_full := v_full or jsonb_array_length(v_part) > v_lim;

  if v_admin then
    select coalesce(jsonb_agg(to_jsonb(x)), '[]') into v_part from (
      select 'wa-' || m.id as id, m.created_at as at, 'message' as kind, case when m.direction = 'inbound' then 'whatsapp_in' else 'whatsapp_out' end as what, coalesce(m.body, '') as body,
        coalesce(m.message_type, 'text') as extra, '/admin/inbox?open=wa:' || m.contact_phone as href, case when m.direction = 'inbound' then null else m.source end as by, m.status = 'failed' as failed
      from public.whatsapp_messages m where m.contact_phone = any (private.lead_phone_forms(v_phones)) and coalesce(m.message_type, '') <> 'reaction' and m.created_at < v_to order by m.created_at desc fetch first (v_lim + 1) rows with ties) x;
    v_all := v_all || v_part; v_full := v_full or jsonb_array_length(v_part) > v_lim;
    select coalesce(jsonb_agg(to_jsonb(x)), '[]') into v_part from (
      select 'em-' || m.id as id, m.created_at as at, 'message' as kind,
        case when m.direction = 'outbound' then 'email_out' when m.provider_id like 'web-newsletter-%' then 'newsletter' when m.provider_id like 'web-%' then 'website' else 'email_in' end as what,
        -- An email that came as HTML only shows its subject; the Inbox reads it
        left(m.body_text, 6000) as body, m.subject as extra, '/admin/inbox?open=em:' || m.contact_email as href, null as by, m.status = 'failed' as failed
      from public.email_messages m where m.contact_email = any (v_emails) and m.created_at < v_to order by m.created_at desc fetch first (v_lim + 1) rows with ties) x;
    v_all := v_all || v_part; v_full := v_full or jsonb_array_length(v_part) > v_lim;
    if cardinality(v_ig) > 0 and to_regclass('public.instagram_messages') is not null then
      select coalesce(jsonb_agg(to_jsonb(x)), '[]') into v_part from (
        select 'ig-' || m.id as id, m.created_at as at, 'message' as kind, case when m.direction = 'inbound' then 'instagram_in' else 'instagram_out' end as what, case when m.deleted then null else m.body end as body,
          null as extra, '/admin/inbox?open=ig:' || m.contact_ig_id as href, null as by, m.status = 'failed' as failed
        from public.instagram_messages m where m.contact_ig_id = any (v_ig) and m.created_at < v_to order by m.created_at desc fetch first (v_lim + 1) rows with ties) x;
      v_all := v_all || v_part; v_full := v_full or jsonb_array_length(v_part) > v_lim;
    end if;
    select coalesce(jsonb_agg(to_jsonb(x)), '[]') into v_part from (
      select 'ask-' || q.id as id, q.created_at as at, 'message' as kind, 'question' as what, q.question as body, q.answer as extra, '/admin/whatsapp/ai' as href, null as by
      from public.whatsapp_ai_questions q where not q.answered and q.contact_phone = any (private.lead_phone_forms(v_phones)) and q.created_at < v_to order by q.created_at desc fetch first (v_lim + 1) rows with ties) x;
    v_all := v_all || v_part; v_full := v_full or jsonb_array_length(v_part) > v_lim;
    select coalesce(jsonb_agg(to_jsonb(x)), '[]') into v_part from (
      select 'int-' || i.id as id, i.created_at as at, 'portal' as kind, 'interest' as what, y.title as body, null as extra, '/calendar/year' as href, null as by
      from public.year_interest i join public.year_items y on y.id = i.item_id where i.email = any (v_emails) and i.created_at < v_to order by i.created_at desc fetch first (v_lim + 1) rows with ties) x;
    v_all := v_all || v_part; v_full := v_full or jsonb_array_length(v_part) > v_lim;
    select coalesce(jsonb_agg(to_jsonb(x)), '[]') into v_part from (
      select 'laundry-' || v.what || l.id as id, v.at, case when v.what = 'laundry' then 'stay' else 'money' end as kind, v.what, case when v.what = 'laundry' then l.room else concat_ws(' ', l.amount, l.currency) end as body, null as extra, '/laundry' as href, null as by
      from public.laundry_requests l cross join lateral (values ('laundry', l.requested_at), ('laundry_weighed', l.weighed_at), ('laundry_paid', l.paid_at)) v(what, at)
      where l.status <> 'cancelled' and (l.profile_id = any (v_profiles) or l.contact_phone = any (private.lead_phone_forms(v_phones))) and v.at < v_to order by v.at desc fetch first (v_lim + 1) rows with ties) x;
    v_all := v_all || v_part; v_full := v_full or jsonb_array_length(v_part) > v_lim;
    select coalesce(jsonb_agg(to_jsonb(x)), '[]') into v_part from (
      select 'lead-' || e.id as id, e.at, 'note' as kind, 'lead_' || e.kind as what, e.body, null as extra, null as href, private.lead_who(e.by) as by
      from public.lead_events e where e.lead_id = v_lead and e.at < v_to order by e.at desc fetch first (v_lim + 1) rows with ties) x;
    v_all := v_all || v_part; v_full := v_full or jsonb_array_length(v_part) > v_lim;
  end if;

  select coalesce(jsonb_agg(i order by (i->>'at')::timestamptz desc, i->>'id'), '[]') into v_page
    from (select i from jsonb_array_elements(v_all) i order by (i->>'at')::timestamptz desc fetch first v_lim rows with ties) x;
  return jsonb_build_object('lead_id', case when v_admin then v_lead end, 'items', v_page, 'more', v_full or jsonb_array_length(v_all) > jsonb_array_length(v_page));
end $$;

create or replace function private.lead_who(p uuid) returns text language sql stable security definer set search_path = '' as $$
  select nullif(btrim(concat_ws(' ', first_name, last_name)), '') from public.user_profiles where id = p $$;

-- ── What the team does on a lead ─────────────────────────────────────────────
-- 'note' (its text), 'not_lead', 'not_interested', 'reopen', 'name', 'phone', 'email'. A phone or email someone else's lead
-- already has brings the two together: the team says it's one person. Gives the lead's id
create or replace function public.lead_change(p_lead uuid, p_what text, p_text text default null) returns uuid language plpgsql security definer set search_path = '' as $$
declare v_text text := nullif(btrim(coalesce(p_text, '')), ''); v_kind text; v_value text; v_them uuid; v_id uuid;
begin
  perform private.lead_admin();
  perform 1 from public.leads where id = p_lead for update;
  if not found then raise exception 'This lead isn’t there any more. Reload the page.'; end if;
  if p_what in ('note', 'name', 'phone', 'email') and v_text is null then raise exception 'Write something first.'; end if;
  case
    when p_what = 'note' then insert into public.lead_events (lead_id, by, kind, body) values (p_lead, auth.uid(), 'note', left(v_text, 2000));
    when p_what in ('not_lead', 'not_interested') then
      update public.leads set closed_as = p_what, closed_at = now() where id = p_lead and closed_as is distinct from p_what;
      if found then insert into public.lead_events (lead_id, by, kind) values (p_lead, auth.uid(), p_what); end if;
    when p_what = 'reopen' then
      update public.leads set closed_as = null, closed_at = null where id = p_lead and closed_as is not null;
      if found then insert into public.lead_events (lead_id, by, kind) values (p_lead, auth.uid(), 'reopened'); end if;
    when p_what = 'name' then update public.leads set name = left(v_text, 200), name_rank = 4 where id = p_lead;
    when p_what in ('phone', 'email') then
      v_value := case p_what when 'phone' then private.lead_phone(v_text) else private.lead_email(v_text) end;
      if v_value is null then raise exception '%', case p_what when 'phone' then 'Write the number with its country code, like +506 8888 0000.' else 'That email doesn’t look right.' end; end if;
      v_them := private.lead_of('profile', (select value from public.lead_keys where lead_id = private.lead_of(p_what, v_value) and kind = 'profile'));
      if v_them is not null and v_them <> p_lead and exists (select 1 from public.lead_keys where lead_id = p_lead and kind = 'profile') then
        raise exception 'That belongs to someone else with an account.'; end if;
      v_id := private.lead_seen('hand', null, now(), case when p_what = 'phone' then v_value end, case when p_what = 'email' then v_value end, p_force => p_lead, p_last => '-infinity');
    else raise exception 'Not something a lead can do.';
  end case;
  return p_lead;
end $$;

revoke all on function private.lead_phone(text), private.lead_phone_forms(text[]), private.lead_email(text), private.lead_first(text), private.lead_machine(text, text), private.lead_form_phone(text),
  private.lead_seen(text, text, timestamptz, text, text, text, uuid, int, timestamptz, uuid), private.lead_on_change(), private.lead_on_delete(), private.leads_watch(), private.lead_admin(), private.lead_of(text, text), private.lead_who(uuid)
  from public, anon, authenticated;
revoke all on function public.leads_list(uuid), public.lead_find(text, text), public.person_timeline(uuid, uuid, uuid, timestamptz, int), public.lead_change(uuid, text, text) from public, anon;
grant execute on function public.leads_list(uuid), public.lead_find(text, text), public.person_timeline(uuid, uuid, uuid, timestamptz, int), public.lead_change(uuid, text, text) to authenticated;

-- ── Everyone so far ──────────────────────────────────────────────────────────
do $$
declare r record;
begin
  for r in
    select 'booking' as kind, p.id::text as key, t.created_at as at from public.stay_people p join public.stays t on t.id = p.stay_id where not p.is_child
    union all select 'whatsapp', phone, first_seen_at from public.whatsapp_contacts where messages_in > 0
    union all select 'email', id::text, created_at from public.email_messages where direction = 'inbound'
    union all select 'interest', id::text, created_at from public.year_interest
    union all select 'portal', id::text, created_at from public.user_profiles
    union all select 'contact', profile_id::text, updated_at from public.profile_contacts order by 3
  loop
    case r.kind
      when 'booking' then perform private.lead_seen(case when t.entered_via <> 'hand' then 'booking' else 'hand' end, concat_ws(' ', p.first_name, nullif(btrim(p.last_name), '')), t.created_at, c.phone, p.email, p_profile => p.profile_id, p_rank => 3)
        from public.stay_people p join public.stays t on t.id = p.stay_id left join public.stay_contacts c on c.person_id = p.id where p.id::text = r.key;
      when 'whatsapp' then perform private.lead_seen('whatsapp', coalesce(name_by_team, whatsapp_name), first_seen_at, phone, p_rank => case when name_by_team is null then 1 else 4 end, p_last => last_seen_at) from public.whatsapp_contacts where phone = r.key;
      when 'email' then perform private.lead_seen(case when provider_id like 'web-newsletter-%' then 'newsletter' when provider_id like 'web-%' then 'website' else 'email' end, contact_name, created_at,
        case when provider_id like 'web-%' then private.lead_form_phone(body_text) end, contact_email, p_rank => 2) from public.email_messages where id::text = r.key and not private.lead_machine(contact_email, mailbox);
      when 'interest' then perform private.lead_seen('interest', i.name, i.created_at, to_jsonb(i)->>'phone', i.email, p_rank => 2) from public.year_interest i where i.id::text = r.key;
      when 'portal' then perform private.lead_seen('portal', concat_ws(' ', nullif(btrim(p.first_name), ''), nullif(btrim(p.last_name), '')), p.created_at, p_email => u.email, p_profile => p.id, p_rank => 3)
        from public.user_profiles p join auth.users u on u.id = p.id where p.id::text = r.key and coalesce(u.raw_user_meta_data->>'placeholder', '') <> 'true' and coalesce(u.raw_app_meta_data->>'ghost', '') <> 'true';
      else perform private.lead_seen('portal', null, p.created_at, c.phone, c.email, p_profile => p.id) from public.profile_contacts c join public.user_profiles p on p.id = c.profile_id where p.id::text = r.key;
    end case;
  end loop;
end $$;
select private.leads_watch() as listening, (select count(*) from public.leads) as leads, (select count(*) from public.lead_keys) as keys;
-- Not on the live channel (private.watch_for_portal): every message touches a lead, and each change there makes every open page
-- read itself again. The Leads page listens to the messages and stays instead
commit;
