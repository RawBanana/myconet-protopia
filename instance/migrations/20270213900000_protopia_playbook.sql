-- Protopia: the Playbook (/playbook). Roux, 21 Dec 2026: "the complete playbook with internal and external bringing
-- everything together", in two internal layers.
--
--   - playbook_pages: one row per page, markdown. `audience` says who reads it:
--       everyone   visitors too
--       residents  people with a confirmed stay, now or coming (and anyone the team marked on site), and the team
--       team       circle leads, project leads, the hospitality lead and admins
--     A portal account alone opens nothing internal: joining is instant (instance/config.jsonc › joinAtOnce).
--   - playbook_versions: every earlier version, kept by a trigger on each change and delete. Admins only.
-- The rule is in the database (row security), so the page, the assistant and the API can't show more than it allows.
-- Only admins write. The pages' text is NOT in this repo, which is public: it is loaded by hand from the project's
-- files. Safe to run again.

create table if not exists public.playbook_pages (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(slug) <= 80 and slug <> 'edit'),
  section text not null check (length(trim(section)) between 1 and 80),
  title text not null check (length(trim(title)) between 1 and 120),
  summary text not null default '' check (length(summary) <= 240),
  body text not null default '' check (length(body) <= 60000),
  audience text not null default 'team' check (audience in ('everyone', 'residents', 'team')),
  -- Order on the Playbook: a section sits where its first page does
  sort int not null default 1000,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null
);

create table if not exists public.playbook_versions (
  id bigint generated always as identity primary key,
  page_id uuid not null,
  slug text not null,
  section text not null,
  title text not null,
  summary text not null,
  body text not null,
  audience text not null,
  sort int not null,
  -- When this version was written and by whom, and when it was replaced (or its page deleted)
  written_at timestamptz not null,
  written_by uuid references auth.users(id) on delete set null,
  replaced_at timestamptz not null default now(),
  deleted boolean not null default false
);
create index if not exists playbook_versions_page on public.playbook_versions (page_id, replaced_at desc);

create or replace function private.playbook_keep_version()
 returns trigger language plpgsql security definer set search_path to ''
as $$
begin
  if tg_op = 'UPDATE' and (new.slug, new.section, new.title, new.summary, new.body, new.audience, new.sort)
       is not distinct from (old.slug, old.section, old.title, old.summary, old.body, old.audience, old.sort) then
    return new;
  end if;
  insert into public.playbook_versions (page_id, slug, section, title, summary, body, audience, sort, written_at, written_by, deleted)
  values (old.id, old.slug, old.section, old.title, old.summary, old.body, old.audience, old.sort, old.updated_at, old.updated_by, tg_op = 'DELETE');
  if tg_op = 'DELETE' then return old; end if;
  new.updated_at := clock_timestamp();
  new.updated_by := (select auth.uid());
  return new;
end $$;
revoke all on function private.playbook_keep_version() from public, anon, authenticated;
drop trigger if exists playbook_keep_version on public.playbook_pages;
create trigger playbook_keep_version before update or delete on public.playbook_pages
  for each row execute function private.playbook_keep_version();

-- What the person asking may read: 'team', 'residents' or 'everyone' (visitors too)
create or replace function public.playbook_level()
 returns text language sql stable security definer set search_path to ''
as $$
  select case
    when (select auth.uid()) is null then 'everyone'
    when coalesce((select role in ('circle_lead', 'project_lead', 'admin') from public.user_profiles where id = (select auth.uid())), false)
      or coalesce((select private.hosts_guests()), false) then 'team'
    when exists (select 1 from private.on_site_now() o where o.profile_id = (select auth.uid()))
      or exists (
        select 1 from public.stays s join public.stay_people sp on sp.stay_id = s.id
         where sp.profile_id = (select auth.uid())
           and s.stage in ('confirmed', 'deposit_paid', 'fully_paid', 'arriving', 'on_site')
           and (s.check_out is null or s.check_out >= private.community_today())) then 'residents'
    else 'everyone'
  end
$$;
revoke all on function public.playbook_level() from public;
grant execute on function public.playbook_level() to anon, authenticated;

alter table public.playbook_pages enable row level security;
alter table public.playbook_versions enable row level security;

drop policy if exists "playbook: each reads their layer" on public.playbook_pages;
create policy "playbook: each reads their layer" on public.playbook_pages for select to anon, authenticated
  using (audience = 'everyone'
      or (audience = 'residents' and (select public.playbook_level()) in ('residents', 'team'))
      or (audience = 'team' and (select public.playbook_level()) = 'team'));
drop policy if exists "playbook: admins add" on public.playbook_pages;
create policy "playbook: admins add" on public.playbook_pages for insert to authenticated
  with check ((select public.is_admin()));
drop policy if exists "playbook: admins change" on public.playbook_pages;
create policy "playbook: admins change" on public.playbook_pages for update to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));
drop policy if exists "playbook: admins delete" on public.playbook_pages;
create policy "playbook: admins delete" on public.playbook_pages for delete to authenticated
  using ((select public.is_admin()));
drop policy if exists "playbook: admins read versions" on public.playbook_versions;
create policy "playbook: admins read versions" on public.playbook_versions for select to authenticated
  using ((select public.is_admin()));

revoke all on public.playbook_pages, public.playbook_versions from anon, authenticated;
grant select on public.playbook_pages to anon, authenticated;
grant insert, update, delete on public.playbook_pages to authenticated;
grant select on public.playbook_versions to authenticated;

notify pgrst, 'reload schema';
