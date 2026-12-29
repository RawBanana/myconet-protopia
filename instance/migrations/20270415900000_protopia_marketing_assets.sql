-- Marketing assets (Roux, 29 Dec 2026): posters, photos, clips and logos in folders, with their words and where each was
-- posted. The community reads and adds; the team (admins, circle leads) approves, and only something approved can have a
-- public link. Safe to run again.
begin;

create or replace function private.marketing_team() returns boolean language sql stable security definer set search_path to ''
as $$ select coalesce((select private.my_role()) in ('admin', 'circle_lead'), false) $$;
revoke all on function private.marketing_team() from public, anon;
grant execute on function private.marketing_team() to authenticated;

create table if not exists public.marketing_folders (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (length(btrim(name)) between 1 and 60),
  -- One folder deep: a folder inside a folder, no further
  parent_id  uuid references public.marketing_folders(id) on delete restrict,
  created_by uuid default auth.uid() references public.user_profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint marketing_folders_not_itself check (parent_id <> id)
);
create unique index if not exists marketing_folders_name_idx on public.marketing_folders (coalesce(parent_id, '00000000-0000-0000-0000-000000000000'), lower(btrim(name)));
create index if not exists marketing_folders_parent_idx on public.marketing_folders (parent_id);
create index if not exists marketing_folders_created_by_idx on public.marketing_folders (created_by);

create table if not exists public.marketing_assets (
  id           uuid primary key default gen_random_uuid(),
  folder_id    uuid not null references public.marketing_folders(id) on delete restrict,
  name         text not null check (length(btrim(name)) between 1 and 120),
  -- <who added it>/<random>.<ext> in the bucket "marketing"; small_path is the little picture for the list
  path         text not null unique check (path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|png|webp|gif|svg|pdf|mp4|mov)$'),
  small_path   text check (small_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}-small\.jpg$'),
  bytes        bigint not null default 0 check (bytes >= 0),
  width        integer check (width > 0),
  height       integer check (height > 0),
  -- The words that go with it
  caption      text check (length(caption) <= 3000),
  status       text not null default 'draft' check (status in ('draft', 'approved', 'posted')),
  posted_where text check (length(posted_where) <= 300),
  posted_on    date,
  public_link  boolean not null default false,
  created_by   uuid default auth.uid() references public.user_profiles(id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  constraint marketing_assets_public_is_approved check (not public_link or status <> 'draft')
);
comment on table public.marketing_assets is 'Marketing assets page. public_link: anyone with /api/marketing/<id>.<ext> may open the file.';
create index if not exists marketing_assets_folder_idx on public.marketing_assets (folder_id);
create index if not exists marketing_assets_created_by_idx on public.marketing_assets (created_by);

create or replace function private.marketing_folder_guard() returns trigger language plpgsql security definer set search_path to ''
as $$
begin
  if tg_op = 'UPDATE' then new.created_by := old.created_by; end if;
  if new.parent_id is not null and (
    exists (select 1 from public.marketing_folders f where f.id = new.parent_id and f.parent_id is not null)
    or exists (select 1 from public.marketing_folders f where f.parent_id = new.id)) then
    raise exception 'A folder can hold folders, but those can’t hold more folders.' using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke all on function private.marketing_folder_guard() from public, anon, authenticated;
drop trigger if exists marketing_folder_guard on public.marketing_folders;
create trigger marketing_folder_guard before insert or update on public.marketing_folders for each row execute function private.marketing_folder_guard();

-- Who may change what. The team: everything. Whoever added it: everything but approving and the public link, and a change to
-- something approved makes it a draft again. Everyone else in the community: only that it was posted, where and when.
-- Changes from the SQL editor (nobody signed in) pass.
create or replace function private.marketing_asset_guard() returns trigger language plpgsql security definer set search_path to ''
as $$
declare
  v_me uuid := (select auth.uid());
  v_team boolean := v_me is null or (select private.marketing_team());
  v_posted text[] := array['status', 'posted_where', 'posted_on', 'updated_at'];
begin
  if tg_op = 'INSERT' then
    if v_me is not null then
      if split_part(new.path, '/', 1) <> v_me::text or split_part(coalesce(new.small_path, new.path), '/', 1) <> v_me::text then
        raise exception 'That file isn’t yours to add.' using errcode = '42501';
      end if;
      if not v_team then new.status := 'draft'; new.public_link := false; end if;
    end if;
    return new;
  end if;

  new.updated_at := now();
  if v_me is not null then
    new.created_by := old.created_by; new.path := old.path; new.small_path := old.small_path; new.bytes := old.bytes; new.created_at := old.created_at;
  end if;
  if not v_team then
    if old.created_by is distinct from v_me and (to_jsonb(new) - v_posted) is distinct from (to_jsonb(old) - v_posted) then
      raise exception 'Only whoever added it and the team change this.' using errcode = '42501';
    end if;
    if new.status is distinct from old.status and not (old.status = 'approved' and new.status = 'posted') and not (old.created_by = v_me and new.status = 'draft') then
      raise exception 'Someone on the team approves it first.' using errcode = '42501';
    end if;
    if new.public_link and not old.public_link then raise exception 'Only the team makes a public link.' using errcode = '42501'; end if;
    if old.status <> 'draft' and (new.name, new.caption) is distinct from (old.name, old.caption) then new.status := 'draft'; end if;
  end if;
  if new.status = 'draft' then new.public_link := false; end if;
  return new;
end $$;
revoke all on function private.marketing_asset_guard() from public, anon, authenticated;
drop trigger if exists marketing_asset_guard on public.marketing_assets;
create trigger marketing_asset_guard before insert or update on public.marketing_assets for each row execute function private.marketing_asset_guard();

alter table public.marketing_folders enable row level security;
alter table public.marketing_assets enable row level security;

drop policy if exists "marketing folders: the community reads" on public.marketing_folders;
create policy "marketing folders: the community reads" on public.marketing_folders for select to authenticated using ((select private.i_am_accepted()));
drop policy if exists "marketing folders: the community adds" on public.marketing_folders;
create policy "marketing folders: the community adds" on public.marketing_folders for insert to authenticated
  with check ((select private.i_am_accepted()) and created_by = (select auth.uid()));
drop policy if exists "marketing folders: who made it and the team change" on public.marketing_folders;
create policy "marketing folders: who made it and the team change" on public.marketing_folders for update to authenticated
  using ((select private.i_am_accepted()) and (created_by = (select auth.uid()) or (select private.marketing_team())))
  with check ((select private.i_am_accepted()));
drop policy if exists "marketing folders: who made it and the team remove" on public.marketing_folders;
create policy "marketing folders: who made it and the team remove" on public.marketing_folders for delete to authenticated
  using ((select private.i_am_accepted()) and (created_by = (select auth.uid()) or (select private.marketing_team())));

drop policy if exists "marketing assets: the community reads" on public.marketing_assets;
create policy "marketing assets: the community reads" on public.marketing_assets for select to authenticated using ((select private.i_am_accepted()));
drop policy if exists "marketing assets: the community adds" on public.marketing_assets;
create policy "marketing assets: the community adds" on public.marketing_assets for insert to authenticated
  with check ((select private.i_am_accepted()) and created_by = (select auth.uid()));
-- What each person may change is in the guard above
drop policy if exists "marketing assets: the community changes" on public.marketing_assets;
create policy "marketing assets: the community changes" on public.marketing_assets for update to authenticated
  using ((select private.i_am_accepted())) with check ((select private.i_am_accepted()));
drop policy if exists "marketing assets: who added it and the team remove" on public.marketing_assets;
create policy "marketing assets: who added it and the team remove" on public.marketing_assets for delete to authenticated
  using ((select private.i_am_accepted()) and (created_by = (select auth.uid()) or (select private.marketing_team())));

revoke all on public.marketing_folders, public.marketing_assets from anon;
grant select, insert, update, delete on public.marketing_folders, public.marketing_assets to authenticated;

-- The files: private, 25 MB each, and together at most 400 MB so the rest of the portal keeps its room
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('marketing', 'marketing', false, 26214400, array['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/svg+xml', 'application/pdf', 'video/mp4', 'video/quicktime'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create or replace function private.marketing_has_room() returns boolean language sql stable security definer set search_path to ''
as $$ select coalesce(sum((o.metadata->>'size')::bigint), 0) < 419430400 from storage.objects o where o.bucket_id = 'marketing' $$;
revoke all on function private.marketing_has_room() from public, anon;
grant execute on function private.marketing_has_room() to authenticated;

drop policy if exists "marketing files: the community adds" on storage.objects;
create policy "marketing files: the community adds" on storage.objects for insert to authenticated
  with check (bucket_id = 'marketing' and (storage.foldername(name))[1] = (select auth.uid())::text and (select private.i_am_accepted()) and (select private.marketing_has_room()));
drop policy if exists "marketing files: the community reads" on storage.objects;
create policy "marketing files: the community reads" on storage.objects for select to authenticated
  using (bucket_id = 'marketing' and (select private.i_am_accepted()));
drop policy if exists "marketing files: who added it and the team remove" on storage.objects;
create policy "marketing files: who added it and the team remove" on storage.objects for delete to authenticated
  using (bucket_id = 'marketing' and (((storage.foldername(name))[1] = (select auth.uid())::text and (select private.i_am_accepted())) or (select private.marketing_team())));

select private.watch_for_portal(t) from unnest(array['marketing_folders', 'marketing_assets']) t;
commit;
