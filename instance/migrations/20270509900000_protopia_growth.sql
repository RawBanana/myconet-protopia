-- Growth (Roux, 31 Dec 2026): who comes in, who leaves, where they came from, and a link of its own for every post.
--
-- * public.growth_links: one row per tracked link: where it goes, and its campaign tags (source, medium, campaign). Its code
--   is in the short address (/go/<code>) and in the long one (utm_content=<code>), and stays with the visit from there.
-- * public.growth_hits: how often, per day: opened, visited, pressed book/WhatsApp/email. Only sums. No visitor, no address
--   of a visitor, no cookie: nothing here can be about someone. Kept 13 months, with a limit per day.
-- * public.growth_arrivals: the form, sign-up or stay request that came by a link. On WhatsApp the link's code is in the message.
-- * public.growth_now(): everything the Growth page shows, as sums without names. Admins and circle leads.
-- * public.growth_link_add(), growth_link_change(): the same people make and change links.
-- * For the servers only: growth_follow() (someone opened a link), growth_count(), growth_arrived().
-- Needs 20270417900000 (posts) and 20270507900000 (leads). None of it is on the live channel: a visit must not refresh open
-- pages. Safe to run again.
begin;
set local lock_timeout = '5s';

create table if not exists public.growth_links (
  code        text primary key check (code ~ '^[a-z0-9]{6}$'),
  name        text not null check (length(btrim(name)) between 1 and 120),
  target      text not null check (target ~ '^https://[^\s]+$' and length(target) <= 1000),
  -- utm_source (instagram), utm_medium (social), utm_campaign (incubator-launch)
  source      text not null check (source ~ '^[a-z0-9][a-z0-9_.-]{0,39}$'),
  medium      text not null default 'social' check (medium ~ '^[a-z0-9][a-z0-9_.-]{0,39}$'),
  campaign    text check (campaign ~ '^[a-z0-9][a-z0-9_.-]{0,59}$'),
  -- The scheduled post it was made for
  post_id     uuid unique references public.marketing_posts(id) on delete set null,
  is_off      boolean not null default false,
  created_by  uuid references public.user_profiles(id) on delete set null,
  created_at  timestamptz not null default now()
);
create index if not exists growth_links_created_by_idx on public.growth_links (created_by);
comment on table public.growth_links is 'Tracked links. An off link still opens its page, it only leaves the list.';

create table if not exists public.growth_hits (
  day     date not null,
  kind    text not null check (kind in ('open', 'visit', 'book', 'whatsapp', 'email', 'form')),
  -- '' when it wasn't one of our links
  code    text not null default '' check (length(code) <= 6),
  source  text not null default '' check (length(source) <= 40),
  page    text not null default '' check (length(page) <= 80),
  n       integer not null default 0,
  primary key (day, kind, code, source, page)
);

create table if not exists public.growth_arrivals (
  kind  text not null check (kind in ('stay', 'form', 'interest')),
  ref   uuid not null,
  code  text not null references public.growth_links(code) on delete cascade,
  at    timestamptz not null default now(),
  primary key (kind, ref)
);
create index if not exists growth_arrivals_code_idx on public.growth_arrivals (code);

alter table public.growth_links enable row level security;
alter table public.growth_hits enable row level security;
alter table public.growth_arrivals enable row level security;
revoke all on public.growth_links, public.growth_hits, public.growth_arrivals from public, anon, authenticated;
grant all on public.growth_links, public.growth_hits, public.growth_arrivals to service_role;

-- The community's own day of a moment (private.booking_day reads the days of room bookings, which are kept in UTC)
create or replace function private.growth_day(p timestamptz) returns date language sql stable set search_path = '' as $$
  select (p at time zone coalesce((select time_zone from public.community_settings where id), 'UTC'))::date $$;

-- ── Links ────────────────────────────────────────────────────────────────────

create or replace function private.growth_team() returns void language plpgsql stable set search_path = '' as $$
begin
  if not coalesce((select private.marketing_team()), false) then raise exception 'Only admins and circle leads see this.' using errcode = '42501'; end if;
end $$;

-- Six letters and figures, none that look alike
create or replace function private.growth_code() returns text language plpgsql volatile set search_path = '' as $$
declare v text; a constant text := '23456789abcdefghjkmnpqrstuvwxyz';
begin
  loop
    select string_agg(substr(a, 1 + floor(random() * length(a))::int, 1), '') into v from generate_series(1, 6);
    -- One with a figure in it at least, so it is never a word
    exit when v ~ '[0-9]' and not exists (select 1 from public.growth_links where code = v);
  end loop;
  return v;
end $$;
-- "Launch week, 6 January" as a tag: launch-week-6-january
create or replace function private.growth_tag(p text, p_max int) returns text language sql immutable set search_path = '' as $$
  select nullif(btrim(left(regexp_replace(translate(lower(btrim(coalesce(p, ''))), 'áàäâãéèëêíìïîóòöôõúùüûñç', 'aaaaaeeeeiiiiooooouuuunc'), '[^a-z0-9_.]+', '-', 'g'), p_max), '-_.'), '') $$;

create or replace function private.growth_link_new(p jsonb, p_by uuid) returns public.growth_links language plpgsql security definer set search_path = '' as $$
declare v public.growth_links;
begin
  insert into public.growth_links (code, name, target, source, medium, campaign, post_id, created_by)
  values (private.growth_code(), left(btrim(p->>'name'), 120), btrim(p->>'target'), private.growth_tag(p->>'source', 40), coalesce(private.growth_tag(p->>'medium', 40), 'social'),
    private.growth_tag(p->>'campaign', 60), (p->>'post_id')::uuid, p_by)
  returning * into v;
  return v;
end $$;
create or replace function public.growth_link_add(p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform private.growth_team();
  return to_jsonb(private.growth_link_new(p - 'post_id', (select auth.uid())));
end $$;
-- The portal's server, for a post it is putting in the schedule. The same post gets the same link
create or replace function public.growth_link_for_post(p jsonb, p_by uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v public.growth_links;
begin
  select * into v from public.growth_links where post_id = (p->>'post_id')::uuid;
  if not found then v := private.growth_link_new(p, p_by); end if;
  return to_jsonb(v);
end $$;
-- Its name, campaign and whether it's in the list. Where it goes and its channel stay: what was counted belongs to them
create or replace function public.growth_link_change(p_code text, p jsonb) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.growth_team();
  update public.growth_links set
    name = case when p ? 'name' then left(btrim(p->>'name'), 120) else name end,
    campaign = case when p ? 'campaign' then private.growth_tag(p->>'campaign', 60) else campaign end,
    is_off = case when p ? 'is_off' then (p->>'is_off')::boolean else is_off end
    where code = p_code;
  if not found then raise exception 'That link is gone.' using errcode = 'P0001'; end if;
end $$;

-- ── Counting ─────────────────────────────────────────────────────────────────

create or replace function private.growth_hit(p_kind text, p_code text, p_source text, p_page text) returns void language plpgsql security definer set search_path = '' as $$
declare
  v_day date := private.community_today();
  v_code text := coalesce((select code from public.growth_links where code = lower(coalesce(p_code, ''))), '');
  v_source text := coalesce((select source from public.growth_links where code = v_code), private.growth_tag(p_source, 40), '');
  v_page text := left(coalesce(p_page, ''), 80);
  v_lines int; v_sum bigint;
begin
  select count(*), coalesce(sum(n), 0) into v_lines, v_sum from public.growth_hits where day = v_day;
  -- Anyone can call this from outside, so a day has an end: past 20,000 nothing more is written, and past 300 different lines the rest
  -- goes on one line per kind and link. The free database can't be filled this way
  if v_sum >= 20000 then return; end if;
  if v_lines >= 300 and not exists (select 1 from public.growth_hits where day = v_day and kind = p_kind and code = v_code and source = v_source and page = v_page)
    then v_source := case when v_code = '' then 'other' else v_source end; v_page := ''; end if;
  -- The first of a day clears what is older than 13 months
  if v_lines = 0 then delete from public.growth_hits where day < v_day - 400; end if;
  insert into public.growth_hits as h (day, kind, code, source, page, n) values (v_day, p_kind, v_code, v_source, v_page, 1)
    on conflict (day, kind, code, source, page) do update set n = h.n + 1;
end $$;

-- Someone opened /go/<code>: where it goes, or null. A robot making a preview gets the page and isn't counted
create or replace function public.growth_follow(p_code text, p_count boolean default true) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v public.growth_links;
begin
  select * into v from public.growth_links where code = lower(p_code);
  if not found then return null; end if;
  if p_count then
    begin perform private.growth_hit('open', v.code, null, ''); exception when others then raise warning 'growth: %', sqlerrm; end;
  end if;
  return jsonb_build_object('code', v.code, 'target', v.target, 'source', v.source, 'medium', v.medium, 'campaign', v.campaign);
end $$;
create or replace function public.growth_count(p_kind text, p_code text default null, p_source text default null, p_page text default null) returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_kind not in ('visit', 'book', 'whatsapp', 'email', 'form') then return; end if;
  perform private.growth_hit(p_kind, p_code, p_source, p_page);
end $$;
-- What was saved came by this link. p_ref: a stay's id, a form's provider_id in email_messages, or the email of an interest sign-up
-- (looked up here; only the row's own id is kept)
create or replace function public.growth_arrived(p_kind text, p_ref text, p_code text) returns boolean language plpgsql security definer set search_path = '' as $$
declare v uuid; v_code text := lower(coalesce(p_code, ''));
begin
  if not exists (select 1 from public.growth_links where code = v_code) then return false; end if;
  case p_kind
    when 'stay' then select id into v from public.stays where id::text = p_ref;
    when 'form' then select id into v from public.email_messages where provider_id = p_ref;
    when 'interest' then select id into v from public.year_interest where email = lower(btrim(p_ref)) order by created_at desc limit 1;
    else return false;
  end case;
  if v is null then return false; end if;
  insert into public.growth_arrivals (kind, ref, code) values (p_kind, v, v_code) on conflict (kind, ref) do nothing;
  return true;
end $$;

-- ── Reading ──────────────────────────────────────────────────────────────────

-- How they say they heard of us, as one of a few words: what they wrote themselves stays on their own page
create or replace function private.growth_heard(p text) returns text language sql immutable set search_path = '' as $$
  select case when t = '' then null
    when t ~ '\y(insta|instagram|ig)\y' then 'instagram' when t ~ '\y(facebook|fb)\y' then 'facebook' when t ~ '\y(tik ?tok)\y' then 'tiktok' when t ~ '\y(youtube|yt)\y' then 'youtube'
    when t ~ '\ylinkedin\y' then 'linkedin' when t ~ '\yworkaway\y' then 'workaway' when t ~ '\yworldpackers\y' then 'worldpackers' when t ~ '\y(google|search|searching)\y' then 'google'
    when t ~ '\y(friend|friends|amig[oa]s?|word of mouth|told me|recommended|recommendation)\y' then 'member' when t ~ '\y(website|web|site)\y' then 'website' else 'other' end
  from (select lower(btrim(coalesce(p, ''))) t) x $$;

/*
 * { today, here, since, weeks: [{ week, came, went, here }], arrivals: [{ week, ahead }], nights, leads: [{ week, origin, way, code, n, asked,
 *   booked, came }], links, hits: [{ week, kind, code, source, n }], counted_since }
 * weeks: 26 back and 12 ahead, each from Monday, "here" on its Sunday night. Someone is here on a day when a stay, a room booking or the
 * team says so (as private.on_site_on, plus stays that are over). Moving rooms or a stay in two parts is neither coming nor leaving.
 * arrivals: for each arrival of the past, how many days ahead it was in the portal; null when that isn't known.
 */
create or replace function public.growth_now() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_today date := private.community_today(); v_this date := date_trunc('week', v_today)::date;
  v_from date := v_this - 26 * 7; v_to date := v_this + 13 * 7 - 1;
  v_people jsonb; v_leads jsonb; v_links jsonb; v_hits jsonb; v_since date;
begin
  perform private.growth_team();

  with spans as (
    select coalesce(p.profile_id, p.id) as who, p.profile_id, s.check_in as a, s.check_out as b, case when s.booked_before then null else private.growth_day(s.created_at) end as made
      from public.stays s join public.stay_people p on p.stay_id = s.id
      where s.stage in ('confirmed', 'deposit_paid', 'fully_paid', 'arriving', 'on_site', 'left') and s.check_in <= v_to and s.check_out > v_from - 1
    union all
    select b.user_id, b.user_id, private.booking_day(b.starts_at), private.booking_day(b.ends_at), private.growth_day(b.created_at)
      from public.bookings b join public.booking_items i on i.id = b.item_id
      where i.category = 'accommodation' and b.status = 'confirmed' and not exists (select 1 from public.stays s where s.booking_id = b.id)
        and private.booking_day(b.starts_at) <= v_to and private.booking_day(b.ends_at) > v_from - 1
    union all
    select t.profile_id, t.profile_id, t.starts_on, coalesce(t.ends_on, v_to + 1), null from public.presence t where t.presence = 'on_site' and t.starts_on <= v_to
  ), days as materialized (
    select d::date as day, s.who, min(s.made) as made, bool_or(s.made is null) as unknown
      from spans s cross join lateral generate_series(greatest(s.a, v_from - 1), least(s.b - 1, v_to), interval '1 day') d
      where not exists (select 1 from public.presence t where t.profile_id = s.profile_id and (t.presence = 'test' or (t.presence = 'away' and t.starts_on <= d and (t.ends_on is null or t.ends_on > d))))
      group by 1, 2
  ), came as (
    select x.* from days x where x.day >= v_from and not exists (select 1 from days y where y.who = x.who and y.day = x.day - 1)
  ), went as (
    select x.who, x.day + 1 as day from days x where x.day < v_to and not exists (select 1 from days y where y.who = x.who and y.day = x.day + 1)
  ), weeks as (select v_from + 7 * g as week from generate_series(0, 38) g)
  select jsonb_build_object(
    'here', (select count(*) from days where day = v_today), 'since', (select min(day) from days where day >= v_from),
    'weeks', (select jsonb_agg(jsonb_build_object('week', w.week, 'here', (select count(*) from days d where d.day = w.week + 6),
      'came', (select count(*) from came c where c.day between w.week and w.week + 6), 'went', (select count(*) from went c where c.day between w.week and w.week + 6)) order by w.week) from weeks w),
    'arrivals', (select coalesce(jsonb_agg(jsonb_build_object('week', date_trunc('week', c.day)::date, 'ahead', case when c.unknown then null else c.day - c.made end)), '[]') from came c where c.day < v_this),
    -- How long someone stays, half of them longer: from those who came in the last half year with a day to leave
    'nights', (select percentile_cont(0.5) within group (order by s.b - s.a) from spans s where s.a between v_from and v_today and s.b <= v_to))
  into v_people;

  with stays as materialized (
    select x.lead_id, s.id, s.stage, s.created_at, s.source_channel, s.source_note, s.answers from (
      select k.lead_id, p.stay_id from public.lead_keys k join public.stay_people p on k.kind = 'profile' and p.profile_id::text = k.value where not p.is_child
      union select k.lead_id, p.stay_id from public.lead_keys k join public.stay_people p on k.kind = 'email' and p.email = k.value where not p.is_child
      union select k.lead_id, p.stay_id from public.stay_contacts c join public.stay_people p on p.id = c.person_id join public.lead_keys k on k.kind = 'phone' and k.value = private.lead_phone(c.phone) where p.email is null and p.profile_id is null and not p.is_child
    ) x join public.stays s on s.id = x.stay_id
  ), codes as (
    select distinct on (lead_id) lead_id, code from (
      select s.lead_id, a.code, a.at from stays s join public.growth_arrivals a on a.kind = 'stay' and a.ref = s.id
      union all select k.lead_id, a.code, a.at from public.growth_arrivals a join public.email_messages m on a.kind = 'form' and m.id = a.ref join public.lead_keys k on k.kind = 'email' and k.value = m.contact_email
      union all select k.lead_id, a.code, a.at from public.growth_arrivals a join public.year_interest y on a.kind = 'interest' and y.id = a.ref join public.lead_keys k on k.kind = 'email' and k.value = y.email
      union all select k.lead_id, l.code, m.created_at from public.whatsapp_messages m join public.growth_links l on l.code = substring(m.body from '\(via ([a-z0-9]{6})\)')
        join public.lead_keys k on k.kind = 'phone' and k.value = private.lead_phone(m.contact_phone) where m.direction = 'inbound' and m.body like '%(via %'
    ) x order by lead_id, at
  ), said as (
    -- The link of their first stay that says something, else what they answered
    select distinct on (lead_id) lead_id, w from (
      select s.lead_id, s.created_at as at, case when lower(s.source_channel) not in ('portal', 'asked', 'bookings', 'whatsapp', 'email', 'link') then lower(s.source_channel) else private.growth_heard(s.answers->>'heard_from') end as w from stays s
      union all select k.lead_id, y.created_at, private.growth_heard(to_jsonb(y)->'answers'->0->>'heard') from public.year_interest y join public.lead_keys k on k.kind = 'email' and k.value = y.email
    ) x where w is not null order by lead_id, at
  ), rows as (
    select date_trunc('week', private.growth_day(l.first_seen_at))::date as week, coalesce(g.source, said.w, 'unknown') as origin, l.source as way, coalesce(c.code, '') as code,
      coalesce(bool_or(s.stage <> 'lead'), false) as asked,
      coalesce(bool_or(s.stage in ('confirmed', 'deposit_paid', 'fully_paid', 'arriving', 'on_site', 'left')), false) as booked, coalesce(bool_or(s.stage in ('on_site', 'left')), false) as came
    from public.leads l left join codes c on c.lead_id = l.id left join public.growth_links g on g.code = c.code left join said on said.lead_id = l.id left join stays s on s.lead_id = l.id
    where l.closed_as is distinct from 'not_lead'
      and not exists (select 1 from public.lead_keys k join public.presence t on t.profile_id::text = k.value and t.presence = 'test' where k.lead_id = l.id and k.kind = 'profile')
    group by l.id, g.source, said.w, c.code
  )
  select coalesce(jsonb_agg(to_jsonb(r)), '[]') into v_leads from (
    select week, origin, way, code, count(*) as n, count(*) filter (where asked) as asked, count(*) filter (where booked) as booked, count(*) filter (where came) as came
    from rows group by week, origin, way, code order by week) r;

  select coalesce(jsonb_agg(to_jsonb(r)), '[]') into v_links from (
    select l.code, l.name, l.target, l.source, l.medium, l.campaign, l.is_off, l.created_at, p.post_at, p.state as post_state, p.channel_name
    from public.growth_links l left join public.marketing_posts p on p.id = l.post_id order by l.created_at desc limit 1000) r;
  select coalesce(jsonb_agg(to_jsonb(r)), '[]') into v_hits from (
    select date_trunc('week', day)::date as week, kind, code, source, sum(n)::int as n from public.growth_hits where day >= v_from group by 1, 2, 3, 4) r;
  select min(day) into v_since from public.growth_hits where kind <> 'open';
  return v_people || jsonb_build_object('today', v_today, 'leads', v_leads, 'links', v_links, 'hits', v_hits, 'counted_since', v_since);
end $$;

-- The link someone first came by, for the page with their timeline (admins, as leads)
create or replace function public.growth_link_of(p_lead uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v jsonb;
begin
  perform private.lead_admin();
  select jsonb_build_object('code', l.code, 'name', l.name, 'source', l.source, 'campaign', l.campaign) into v from (
    select a.code, a.at from public.growth_arrivals a join public.email_messages m on a.kind = 'form' and m.id = a.ref join public.lead_keys k on k.lead_id = p_lead and k.kind = 'email' and k.value = m.contact_email
    union all select a.code, a.at from public.growth_arrivals a join public.year_interest y on a.kind = 'interest' and y.id = a.ref join public.lead_keys k on k.lead_id = p_lead and k.kind = 'email' and k.value = y.email
    union all select a.code, a.at from public.growth_arrivals a join public.stay_people p on a.kind = 'stay' and p.stay_id = a.ref join public.lead_keys k on k.lead_id = p_lead
      and ((k.kind = 'email' and k.value = p.email) or (k.kind = 'profile' and k.value = p.profile_id::text))
    union all select substring(m.body from '\(via ([a-z0-9]{6})\)'), m.created_at from public.whatsapp_messages m
      where m.contact_phone = any (private.lead_phone_forms(array(select value from public.lead_keys where lead_id = p_lead and kind = 'phone'))) and m.direction = 'inbound' and m.body like '%(via %'
  ) x join public.growth_links l on l.code = x.code order by x.at limit 1;
  return v;
end $$;

do $$ declare f text; begin
  foreach f in array array['private.growth_day(timestamptz)', 'private.growth_team()', 'private.growth_code()', 'private.growth_tag(text, int)', 'private.growth_link_new(jsonb, uuid)', 'private.growth_hit(text, text, text, text)', 'private.growth_heard(text)',
    'public.growth_link_add(jsonb)', 'public.growth_link_for_post(jsonb, uuid)', 'public.growth_link_change(text, jsonb)', 'public.growth_follow(text, boolean)', 'public.growth_count(text, text, text, text)',
    'public.growth_arrived(text, text, text)', 'public.growth_now()', 'public.growth_link_of(uuid)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
  foreach f in array array['public.growth_link_add(jsonb)', 'public.growth_link_change(text, jsonb)', 'public.growth_now()', 'public.growth_link_of(uuid)'] loop
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  foreach f in array array['public.growth_link_for_post(jsonb, uuid)', 'public.growth_follow(text, boolean)', 'public.growth_count(text, text, text, text)', 'public.growth_arrived(text, text, text)'] loop
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
commit;
