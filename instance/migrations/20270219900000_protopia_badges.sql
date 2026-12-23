-- Badges people earn at Protopia and can share (Roux, 22 Dec 2026: "you can earn a Protopia badge, then you could share
-- that on social media as a link and as a post"). modules/m08-contributions, /achievements and /badge/<link>.
--
--   badges        the catalogue: what each badge is for, its drawing and colour. "given" by an admin, or
--                 "earned" by itself (a finished profile, joining, being a member, staying here)
--   badge_awards  who has which. Private: the person and the admins read it. It gets a public page only when the
--                 person themselves shares it, with the name they choose, and stops being public when they stop.
--
-- Nobody writes badge_awards directly: give_badge, take_back_badge and share_badge do, and check who's asking.
-- Safe to run again.

create table if not exists public.badges (
  key         text primary key check (key ~ '^[a-z0-9_]{2,60}$'),
  title       text not null check (length(trim(title)) between 2 and 40),
  -- What the badge says about the person who has it; on the public page too
  description text not null check (length(trim(description)) between 2 and 200),
  -- How to get it, shown to people who don't have it yet
  hint        text not null default '' check (length(hint) <= 200),
  -- A drawing of the land (core/components/v4/circle-land.ts) and the colour of the seal
  glyph       text not null default 'ring' check (glyph ~ '^[a-z]{2,20}$'),
  color       text not null default '#2F6B47' check (color ~ '^#[0-9A-Fa-f]{6}$'),
  how         text not null default 'given' check (how in ('given', 'earned')),
  -- Off: not offered any more. People who have it keep it
  active      boolean not null default true,
  sort_order  integer not null default 100,
  created_by  uuid references public.user_profiles(id) on delete set null,
  created_at  timestamptz not null default now()
);

create table if not exists public.badge_awards (
  id            uuid primary key default gen_random_uuid(),
  badge_key     text not null references public.badges(key) on update cascade on delete restrict,
  user_id       uuid not null references public.user_profiles(id) on delete cascade,
  -- "2026" in Builder of the year 2026; empty when the badge has no year or season
  edition       text not null default '' check (length(edition) <= 20),
  -- What it was for, in the giver's words. The person sees it, and chooses whether the public page shows it
  reason        text check (length(reason) <= 200),
  awarded_by    uuid references public.user_profiles(id) on delete set null,
  awarded_at    timestamptz not null default now(),
  taken_back_at timestamptz,
  taken_back_by uuid references public.user_profiles(id) on delete set null,
  -- The public page: /badge/<link>. shared_at is null until the person shares it
  link          text not null unique default substr(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 20, 20),
  shared_at     timestamptz,
  share_name    text check (length(trim(share_name)) between 1 and 60),
  share_reason  boolean not null default false,
  check (shared_at is null or (share_name is not null and taken_back_at is null))
);
create unique index if not exists badge_awards_once on public.badge_awards (badge_key, user_id, edition) where taken_back_at is null;
create index if not exists badge_awards_user on public.badge_awards (user_id) where taken_back_at is null;

alter table public.badges enable row level security;
alter table public.badge_awards enable row level security;
revoke all on public.badges, public.badge_awards from anon, authenticated;
grant select on public.badges to anon, authenticated;
grant insert, update on public.badges to authenticated;
grant select on public.badge_awards to authenticated;

drop policy if exists "badges: anyone reads the catalogue" on public.badges;
create policy "badges: anyone reads the catalogue" on public.badges for select to anon, authenticated using (true);
drop policy if exists "badges: admins add" on public.badges;
create policy "badges: admins add" on public.badges for insert to authenticated with check ((select private.my_role()) = 'admin' and how = 'given');
drop policy if exists "badges: admins edit" on public.badges;
create policy "badges: admins edit" on public.badges for update to authenticated
  using ((select private.my_role()) = 'admin') with check ((select private.my_role()) = 'admin');

drop policy if exists "badge awards: your own, and admins" on public.badge_awards;
create policy "badge awards: your own, and admins" on public.badge_awards for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_admin()));

-- ── Giving and taking back (admins, as with points) ────────────────────────────────────

create or replace function public.give_badge(p_user uuid, p_badge text, p_edition text default '', p_reason text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if (select auth.uid()) is null or not coalesce(public.is_admin(), false) then
    raise exception 'Only admins give badges' using errcode = '42501';
  end if;
  if not exists (select 1 from public.badges where key = p_badge and active and how = 'given') then
    raise exception 'That badge can''t be given' using errcode = '22023';
  end if;
  insert into public.badge_awards (badge_key, user_id, edition, reason, awarded_by)
  values (p_badge, p_user, coalesce(trim(p_edition), ''), nullif(trim(p_reason), ''), (select auth.uid()))
  on conflict (badge_key, user_id, edition) where taken_back_at is null do nothing
  returning id into v_id;
  if v_id is null then raise exception 'They already have this badge' using errcode = '23505'; end if;
  return v_id;
end $$;

-- The row stays, so the history shows what was given and taken back. Its public page closes at once
create or replace function public.take_back_badge(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null or not coalesce(public.is_admin(), false) then
    raise exception 'Only admins take badges back' using errcode = '42501';
  end if;
  update public.badge_awards set taken_back_at = now(), taken_back_by = (select auth.uid()), shared_at = null
   where id = p_id and taken_back_at is null;
  if not found then raise exception 'No such badge, or it was already taken back' using errcode = 'P0002'; end if;
end $$;

-- ── Sharing (only the person themselves) ──────────────────────────────────────────────────────────────────────────

create or replace function public.share_badge(p_id uuid, p_name text, p_show_reason boolean default false)
returns text language plpgsql security definer set search_path = '' as $$
declare v_link text; v_name text := trim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
begin
  if length(v_name) not between 1 and 60 then
    raise exception 'Write the name to show, up to 60 letters' using errcode = '22023';
  end if;
  update public.badge_awards
     set shared_at = coalesce(shared_at, now()), share_name = v_name, share_reason = coalesce(p_show_reason, false)
   where id = p_id and user_id = (select auth.uid()) and taken_back_at is null
  returning link into v_link;
  if v_link is null then raise exception 'That isn''t your badge' using errcode = '42501'; end if;
  return v_link;
end $$;

create or replace function public.stop_sharing_badge(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.badge_awards set shared_at = null where id = p_id and user_id = (select auth.uid());
  if not found then raise exception 'That isn''t your badge' using errcode = '42501'; end if;
end $$;

-- What the public page shows, and nothing else: no person's id, no portal profile, no giver
create or replace function public.shared_badge(p_link text)
returns table (title text, edition text, description text, glyph text, color text, name text, reason text, earned_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select b.title, a.edition, b.description, b.glyph, b.color, a.share_name,
         case when a.share_reason then a.reason end, a.awarded_at
    from public.badge_awards a join public.badges b on b.key = a.badge_key
   where a.link = p_link and a.shared_at is not null and a.taken_back_at is null
$$;

-- The badges someone shares, for their profile in the portal (signed-in people)
create or replace function public.shared_badges_of(p_user uuid)
returns table (link text, title text, edition text, glyph text, color text)
language sql stable security definer set search_path = '' as $$
  select a.link, b.title, a.edition, b.glyph, b.color
    from public.badge_awards a join public.badges b on b.key = a.badge_key
   where a.user_id = p_user and a.shared_at is not null and a.taken_back_at is null
   order by a.awarded_at desc
$$;

revoke all on function public.give_badge(uuid, text, text, text), public.take_back_badge(uuid),
  public.share_badge(uuid, text, boolean), public.stop_sharing_badge(uuid), public.shared_badge(text), public.shared_badges_of(uuid)
  from public, anon, authenticated;
grant execute on function public.give_badge(uuid, text, text, text), public.take_back_badge(uuid),
  public.share_badge(uuid, text, boolean), public.stop_sharing_badge(uuid), public.shared_badges_of(uuid) to authenticated;
grant execute on function public.shared_badge(text) to anon, authenticated;

-- ── Earned by itself ──────────────────────────────────────────────────────────────────────────────────────────────

-- Once per person, ever: one that was taken back doesn't come back by itself
create or replace function private.earn_badge(p_user uuid, p_badge text, p_at timestamptz)
returns void language sql security definer set search_path = '' as $$
  insert into public.badge_awards (badge_key, user_id, awarded_at)
  select b.key, p_user, coalesce(p_at, now()) from public.badges b
   where b.key = p_badge and b.active and b.how = 'earned'
     and exists (select 1 from public.user_profiles u where u.id = p_user)
     and not exists (select 1 from public.badge_awards a where a.badge_key = p_badge and a.user_id = p_user)
  on conflict do nothing
$$;

-- user_achievements stays the record of the three first badges (the portal's own code writes it)
create or replace function private.badge_from_achievement()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform private.earn_badge(new.user_id, new.achievement_key, new.earned_at);
  return null;
end $$;
drop trigger if exists user_achievements_badge on public.user_achievements;
create trigger user_achievements_badge after insert on public.user_achievements
  for each row execute function private.badge_from_achievement();

-- Staying here: arrived (the team confirmed it, or the stay is over), and a month or more in one stay. Once a day, so a
-- month is noticed while the person is still here
create or replace function private.earn_stay_badges()
returns void language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  for r in
    select p.profile_id as who, min(s.check_in) as first_day,
           min(s.check_in + 28) filter (where least(s.check_out, current_date) - s.check_in >= 28) as month_day
      from public.stays s
      join lateral (
        select sp.profile_id from public.stay_people sp where sp.stay_id = s.id and sp.profile_id is not null and not sp.is_child
        union select s.booker_id where s.booker_id is not null and not exists (select 1 from public.stay_people sp where sp.stay_id = s.id and sp.is_booker)
      ) p on true
     where (s.stage = 'left' or (s.stage = 'on_site' and s.arrived_at is not null)) and s.check_in <= current_date
     group by p.profile_id
  loop
    perform private.earn_badge(r.who, 'been_here', r.first_day + time '12:00');
    if r.month_day is not null then perform private.earn_badge(r.who, 'one_month', r.month_day + time '12:00'); end if;
  end loop;
end $$;
revoke all on function private.earn_badge(uuid, text, timestamptz), private.badge_from_achievement(), private.earn_stay_badges() from public, anon, authenticated;

-- ── The first badges ──────────────────────────────────────────────────────────────────────────────────────────────

insert into public.badges (key, title, description, hint, glyph, color, how, sort_order) values
  ('builder_of_the_year', 'Builder of the year', 'The pair of hands that built the most of Protopia this year.', 'The team gives this one, once a year.', 'hammer', '#A8481F', 'given', 10),
  ('building_crew', 'Building crew', 'Part of the crew that builds Protopia: earth, bamboo, wood and patience.', 'Help on a build. The building team gives it.', 'hammer', '#8A6A12', 'given', 20),
  ('workshop_host', 'Workshop host', 'Taught something they love to the people of Protopia.', 'Host a workshop here.', 'fire', '#9A2F4F', 'given', 30),
  ('been_here', 'Been to Protopia', 'Came to Protopia and lived with us on the farm.', 'Come and stay with us.', 'ring', '#2F6B47', 'earned', 40),
  ('one_month', 'A month in the jungle', 'Lived at Protopia for a month or more.', 'Stay a month or longer.', 'spiral', '#1F6B75', 'earned', 50),
  ('community_member', 'Community member', 'A full member of the Protopia community.', 'Help on a task, or suggest one in Operations. Once it''s accepted you earn this badge.', 'wheat', '#4B7A1E', 'earned', 60),
  ('community_joiner', 'Community joiner', 'Signed the values and joined the Protopia community.', 'Finish joining to earn this badge.', 'key', '#2B5DA8', 'earned', 70),
  ('profile_complete', 'Profile pioneer', 'Told the community who they are, every section of it.', 'Fill in every section of your profile.', 'brush', '#6A4BA3', 'earned', 80)
on conflict (key) do nothing;

-- What people have already earned, dated when they earned it
select private.earn_badge(user_id, achievement_key, earned_at) from public.user_achievements;
select private.earn_stay_badges();

do $$ begin
  if exists (select 1 from pg_catalog.pg_extension where extname = 'pg_cron') then
    perform cron.schedule('protopia-stay-badges', '20 11 * * *', 'select private.earn_stay_badges()');
  end if;
  -- Live updates (20270218900000)
  if to_regprocedure('private.watch_for_portal(text)') is not null then
    perform private.watch_for_portal('badges');
    perform private.watch_for_portal('badge_awards');
  end if;
end $$;
