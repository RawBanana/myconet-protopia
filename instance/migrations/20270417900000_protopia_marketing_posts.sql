-- Marketing assets into the posting schedule (Roux, 29 Dec 2026): what was put in Postiz for which channel and when, and
-- what became of it. Only the portal's server writes here, after it checked who asks; the community reads. Only something
-- approved can be scheduled, and it stays as approved while it waits. Safe to run again. After 20270415900000.
begin;

-- Why we have it, in our own words (Launch, Ask people…), and how it can be used
alter table public.marketing_assets add column if not exists reason text check (length(btrim(reason)) between 1 and 40);
alter table public.marketing_assets add column if not exists uses text[] not null default '{}'
  check (uses <@ array['post', 'story', 'poll', 'question', 'reel', 'print', 'website']);

create table if not exists public.marketing_posts (
  id           uuid primary key default gen_random_uuid(),
  asset_id     uuid not null references public.marketing_assets(id) on delete cascade,
  -- Postiz's own numbers: the post and the channel
  postiz_id    text unique,
  channel_id   text not null,
  channel_name text not null,
  platform     text not null,
  post_at      timestamptz not null,
  -- sending: on its way to Postiz · held: a draft there · cancelled: taken off, here or there
  state        text not null default 'sending' check (state in ('sending', 'scheduled', 'held', 'published', 'error', 'cancelled')),
  error        text check (length(error) <= 500),
  url          text check (url ~ '^https?://' and length(url) <= 1000),
  created_by   uuid references public.user_profiles(id) on delete set null,
  created_at   timestamptz not null default now(),
  -- When Postiz was last asked
  checked_at   timestamptz not null default now()
);
comment on table public.marketing_posts is 'Marketing assets put in the Postiz schedule. Written by the portal''s server only (modules/marketing/postiz).';
create index if not exists marketing_posts_asset_idx on public.marketing_posts (asset_id);
create index if not exists marketing_posts_created_by_idx on public.marketing_posts (created_by);
-- A second tap doesn't post twice
create unique index if not exists marketing_posts_once_idx on public.marketing_posts (asset_id, channel_id, post_at) where state in ('sending', 'scheduled', 'held');

create or replace function private.marketing_post_guard() returns trigger language plpgsql security definer set search_path to ''
as $$
begin
  -- Locked, so it can't go back to draft in the same moment
  if coalesce((select a.status from public.marketing_assets a where a.id = new.asset_id for update), 'draft') = 'draft' then
    raise exception 'Someone on the team approves it first.' using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke all on function private.marketing_post_guard() from public, anon, authenticated;
drop trigger if exists marketing_post_guard on public.marketing_posts;
create trigger marketing_post_guard before insert on public.marketing_posts for each row execute function private.marketing_post_guard();

-- After marketing_asset_guard (triggers run by name), which may have made it a draft again
create or replace function private.marketing_asset_keep_schedule() returns trigger language plpgsql security definer set search_path to ''
as $$
begin
  if (tg_op = 'DELETE' or new.status = 'draft' or new.caption is distinct from old.caption)
     and exists (select 1 from public.marketing_posts p where p.asset_id = old.id and p.state in ('sending', 'scheduled', 'held')) then
    raise exception 'It’s in the posting schedule. Take it off there first.' using errcode = 'P0001';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
revoke all on function private.marketing_asset_keep_schedule() from public, anon, authenticated;
drop trigger if exists marketing_asset_keep_schedule on public.marketing_assets;
create trigger marketing_asset_keep_schedule before update or delete on public.marketing_assets for each row execute function private.marketing_asset_keep_schedule();

alter table public.marketing_posts enable row level security;
drop policy if exists "marketing posts: the community reads" on public.marketing_posts;
create policy "marketing posts: the community reads" on public.marketing_posts for select to authenticated using ((select private.i_am_accepted()));
revoke all on public.marketing_posts from anon, authenticated;
grant select on public.marketing_posts to authenticated;
grant select, insert, update, delete on public.marketing_posts to service_role;

select private.watch_for_portal('marketing_posts');
commit;
