-- Protopia: every account the community has with someone else (websites, booking sites, social media, hosting, email), so
-- whoever takes over finds how to get in, who holds the second step of signing in, and what it is for (Roux, 28 Dec 2026).
--
--   shared_accounts        one row an account: what it's for, where to sign in, who holds what, the handover note
--   shared_account_access  who may see them besides admins, and who may change them too
--   shared_account_log     what was added, changed, opened or copied, by whom and when. Only ever added to
--
-- PASSWORDS, CODES AND KEYS NEVER GO IN HERE. They live in the password manager; an account only links to its entry there.
-- Text that looks like one is refused, by the table itself.
-- Nobody reads the tables directly: the functions below decide. Admins and the people an admin lets in see every account;
-- someone named on an account (it's theirs, or they hold its codes) sees that one.
-- No real accounts, addresses or names in this file: the repo is public. Safe to run again.

begin;
set local lock_timeout = '5s';

-- Text that looks like a password, a code or a key. Better to refuse one harmless line than to keep one secret
create or replace function private.looks_secret(t text)
 returns boolean language sql immutable set search_path to ''
as $$
  select coalesce(
       t ~* 'otpauth://|-----BEGIN|send\.bitwarden|#/send/|://[^/\s@]*:[^/\s@]*@'
    or t ~* '(password|passwort|passwd|pwd|passcode|passphrase|contraseñas?|clave|\mpin)\s*(is|es|:|=)\s*\S+\s*($|[\n,;.])'
    or t ~* '(password|passwort|passwd|pwd|passcode|passphrase|contraseñas?|clave|\mpin|\mcodes?|\mkey|secret|token)\s*(is|are|es|:|=)\s*(?=\S*[0-9])\S{6,}'
    or t ~* '\m((sk|xoxb|xoxp)[-_]|(rk|pk|ghp|gho|sbp|re|sb|github_pat)_)[a-z0-9_-]{16,}'
    or t ~ '([A-Z2-7]{4}[ -]?){3,}[A-Z2-7]{4}'
    or t ~* '(\m[0-9a-z]{4,6}-[0-9a-z]{4,6}\M[\s,;]*){3,}'
    or t ~ '(\m[0-9]{4} ?[0-9]{4}\M[\s,;]+){2,}[0-9]{4} ?[0-9]{4}', false)
$$;
revoke all on function private.looks_secret(text) from public, anon, authenticated;
grant execute on function private.looks_secret(text) to service_role;

create table if not exists public.shared_accounts (
  id            uuid primary key default gen_random_uuid(),
  name          text not null check (length(btrim(name)) between 1 and 80),
  category      text not null default 'other' check (category in ('website', 'portal', 'email', 'messages', 'social', 'listing', 'money', 'files', 'other')),
  used_for      text check (length(used_for) <= 300),
  login_url     text check (login_url ~* '^https?://\S+$' and length(login_url) <= 500),
  -- The email or username, never the password
  login_name    text check (length(login_name) <= 200),
  -- A sign-in through another account: losing that one loses this one
  login_with    text not null default 'unknown' check (login_with in ('unknown', 'password', 'google', 'facebook', 'apple', 'github', 'link', 'other')),
  -- Each person is someone in the portal (_id) or a name typed in (_name); neither: unknown
  owner_id      uuid references public.user_profiles(id) on delete set null,
  owner_name    text check (length(owner_name) <= 80),
  backup_id     uuid references public.user_profiles(id) on delete set null,
  backup_name   text check (length(backup_name) <= 80),
  mfa           text not null default 'unknown' check (mfa in ('unknown', 'off', 'on')),
  mfa_kind      text check (mfa_kind in ('app', 'sms', 'email', 'passkey', 'key', 'prompt', 'other')),
  mfa_id        uuid references public.user_profiles(id) on delete set null,
  mfa_name      text check (length(mfa_name) <= 80),
  recovery_id   uuid references public.user_profiles(id) on delete set null,
  recovery_name text check (length(recovery_name) <= 80),
  -- The entry in the password manager
  vault_url     text check (vault_url ~* '^https://\S+$' and length(vault_url) <= 500),
  -- Where the password is until it's in the password manager: "Ada's browser"
  password_at   text check (length(password_at) <= 200),
  cost          numeric(12, 2) check (cost >= 0),
  currency      text not null default 'USD' check (currency in ('USD', 'CRC', 'EUR')),
  cost_every    text not null default 'unknown' check (cost_every in ('unknown', 'free', 'month', 'year', 'once', 'booking')),
  renews_on     date,
  note          text check (length(note) <= 4000),
  status        text not null default 'active' check (status in ('planned', 'active', 'closed')),
  checked_at    timestamptz,
  checked_by    uuid references public.user_profiles(id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint shared_accounts_no_secrets check (not private.looks_secret(concat_ws(E'\n', name, used_for, login_url, login_name, owner_name, backup_name, mfa_name, recovery_name, vault_url, password_at, note)))
);
create unique index if not exists shared_accounts_name on public.shared_accounts (lower(btrim(name))) where status <> 'closed';

create table if not exists public.shared_account_access (
  profile_id uuid primary key references public.user_profiles(id) on delete cascade,
  can_edit   boolean not null default false,
  at         timestamptz not null default now(),
  by_id      uuid references public.user_profiles(id) on delete set null
);

-- Names are kept as they were and nothing points at other tables, so a line stays true when a person or account goes
create table if not exists public.shared_account_log (
  id         bigint generated always as identity primary key,
  account_id uuid,
  account    text,
  -- added, changed, checked, closed, reopened, opened, copied, password (its entry was opened), access
  kind       text not null,
  -- {"field": ["before", "after"]}
  detail     jsonb not null default '{}',
  by_id      uuid,
  by_name    text not null,
  at         timestamptz not null default now()
);
create index if not exists shared_account_log_account on public.shared_account_log (account_id, at desc);

do $$ declare t text; begin
  foreach t in array array['shared_accounts', 'shared_account_access', 'shared_account_log'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
  grant all on public.shared_accounts, public.shared_account_access to service_role;
  revoke all on public.shared_account_log from service_role;
  grant select, insert on public.shared_account_log to service_role;
  perform private.watch_for_portal('shared_accounts');
end $$;

create or replace function private.account_log_kept()
 returns trigger language plpgsql set search_path to ''
as $$ begin raise exception 'The history of the accounts is only ever added to' using errcode = '42501'; end $$;
drop trigger if exists shared_account_log_kept on public.shared_account_log;
create trigger shared_account_log_kept before update or delete or truncate on public.shared_account_log
  for each statement execute function private.account_log_kept();

-- ── Who ──────────────────────────────────────────────────────────────────────
create or replace function private.full_name(p uuid)
 returns text language sql stable security definer set search_path to ''
as $$ select coalesce(nullif(btrim(concat_ws(' ', nullif(btrim(u.first_name), ''), nullif(btrim(u.last_name), ''))), ''), u.username, 'Someone') from public.user_profiles u where u.id = p $$;

-- 'admin', 'edit', 'see', or null: only the accounts they're named on
create or replace function private.accounts_role()
 returns text language sql stable security definer set search_path to ''
as $$
  select case when (select auth.uid()) is null then null
    when coalesce((select public.is_admin()), false) then 'admin'
    else (select case when a.can_edit then 'edit' else 'see' end from public.shared_account_access a where a.profile_id = (select auth.uid())) end
$$;

create or replace function private.account_mine(a public.shared_accounts, p uuid)
 returns boolean language sql immutable set search_path to ''
as $$ select coalesce(p in (a.owner_id, a.backup_id, a.mfa_id, a.recovery_id), false) $$;

create or replace function private.account_log(p_id uuid, p_account text, p_kind text, p_detail jsonb default '{}')
 returns void language sql security definer set search_path to ''
as $$
  insert into public.shared_account_log (account_id, account, kind, detail, by_id, by_name)
  values (p_id, p_account, p_kind, p_detail, (select auth.uid()), coalesce(private.full_name((select auth.uid())), 'Set up for the team'))
$$;

-- What an account says, in words, for the history and for finding what changed
create or replace function private.account_words(a public.shared_accounts)
 returns jsonb language sql stable security definer set search_path to ''
as $$
  select jsonb_build_object('name', a.name, 'category', a.category, 'used_for', a.used_for, 'login_url', a.login_url, 'login_name', a.login_name,
    'login_with', a.login_with, 'owner', coalesce(private.full_name(a.owner_id), a.owner_name), 'backup', coalesce(private.full_name(a.backup_id), a.backup_name),
    'mfa', a.mfa, 'mfa_kind', a.mfa_kind, 'mfa_holder', coalesce(private.full_name(a.mfa_id), a.mfa_name),
    'recovery', coalesce(private.full_name(a.recovery_id), a.recovery_name), 'vault_url', a.vault_url, 'password_at', a.password_at,
    'cost', a.cost, 'currency', a.currency, 'cost_every', a.cost_every, 'renews_on', a.renews_on, 'note', a.note, 'status', a.status)
$$;

create or replace function private.account_changed()
 returns trigger language plpgsql security definer set search_path to ''
as $$
declare old_words jsonb; new_words jsonb := private.account_words(new); diff jsonb;
begin
  if tg_op = 'INSERT' then perform private.account_log(new.id, new.name, 'added'); return null; end if;
  old_words := private.account_words(old);
  select coalesce(jsonb_object_agg(n.key, jsonb_build_array(old_words->n.key, n.value)), '{}') into diff
    from jsonb_each(new_words) n where n.value is distinct from old_words->n.key;
  if diff <> '{}' then
    perform private.account_log(new.id, new.name, case when new.status = 'closed' and old.status <> 'closed' then 'closed'
      when old.status = 'closed' and new.status <> 'closed' then 'reopened' else 'changed' end, diff);
  end if;
  if new.checked_at is distinct from old.checked_at and new.checked_at is not null then perform private.account_log(new.id, new.name, 'checked'); end if;
  return null;
end $$;
drop trigger if exists shared_accounts_changed on public.shared_accounts;
create trigger shared_accounts_changed after insert or update on public.shared_accounts for each row execute function private.account_changed();

revoke all on function private.account_log_kept(), private.full_name(uuid), private.accounts_role(), private.account_mine(public.shared_accounts, uuid),
  private.account_log(uuid, text, text, jsonb), private.account_words(public.shared_accounts), private.account_changed() from public, anon, authenticated;

-- ── Reading ──────────────────────────────────────────────────────────────────
-- The list, without what someone needs to get in: that is in account_read, which writes down who looked
create or replace function public.accounts_board()
 returns jsonb language plpgsql stable security definer set search_path to ''
as $$
declare me uuid := (select auth.uid()); r text := private.accounts_role();
begin
  if me is null then return null; end if;
  if r is null and not exists (select 1 from public.shared_accounts a where private.account_mine(a, me)) then return null; end if;
  return jsonb_build_object('role', coalesce(r, 'named'),
    'accounts', (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'name', a.name, 'category', a.category, 'used_for', a.used_for, 'status', a.status,
        'owner', coalesce(private.full_name(a.owner_id), a.owner_name), 'backup', coalesce(private.full_name(a.backup_id), a.backup_name),
        'mfa', a.mfa, 'mfa_holder', coalesce(private.full_name(a.mfa_id), a.mfa_name), 'renews_on', a.renews_on, 'checked_at', a.checked_at,
        'missing', array_remove(array[
          case when a.owner_id is null and a.owner_name is null then 'owner' end,
          case when a.backup_id is null and a.backup_name is null then 'backup' end,
          case when a.login_name is null and a.login_with <> 'link' then 'login' end,
          case when a.vault_url is null and a.login_with in ('unknown', 'password', 'other') then 'password' end,
          case when a.mfa = 'unknown' then 'mfa' when a.mfa = 'on' and a.mfa_id is null and a.mfa_name is null then 'mfa_holder' end,
          case when a.mfa = 'on' and a.recovery_id is null and a.recovery_name is null then 'recovery' end,
          case when a.note is null then 'note' end], null)) order by lower(a.name)), '[]')
      from public.shared_accounts a where r is not null or private.account_mine(a, me)),
    -- Who can be picked, for those who may change an account
    'people', case when r in ('admin', 'edit') then (select coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'name', private.full_name(u.id)) order by private.full_name(u.id)), '[]')
      from public.user_profiles u where (u.role = 'admin' or private.accepted_person(u.id)
          or exists (select 1 from public.shared_accounts a where private.account_mine(a, u.id)))
        and not exists (select 1 from public.presence t where t.profile_id = u.id and t.presence = 'test')) end,
    'access', case when r = 'admin' then (select coalesce(jsonb_agg(jsonb_build_object('id', x.profile_id, 'name', private.full_name(x.profile_id), 'can_edit', x.can_edit) order by private.full_name(x.profile_id)), '[]')
      from public.shared_account_access x) end);
end $$;

-- Everything about some accounts. p_how: opened, copied (as a handover note) or password (its entry in the password
-- manager was opened). Opening the same one again within ten minutes is one line
create or replace function public.account_read(p_ids uuid[], p_how text default 'opened')
 returns jsonb language plpgsql security definer set search_path to ''
as $$
declare me uuid := (select auth.uid()); r text := private.accounts_role(); a public.shared_accounts; out jsonb := '[]';
begin
  if p_how not in ('opened', 'copied', 'password') then raise exception 'Unknown way of opening' using errcode = 'P0001'; end if;
  for a in select * from public.shared_accounts x where x.id = any(p_ids) and me is not null and (r is not null or private.account_mine(x, me)) order by lower(x.name) loop
    if p_how <> 'opened' or not exists (select 1 from public.shared_account_log l where l.account_id = a.id and l.by_id = me and l.kind = 'opened' and l.at > now() - interval '10 minutes') then
      perform private.account_log(a.id, a.name, p_how);
    end if;
    out := out || jsonb_build_array(private.account_words(a) || jsonb_build_object('id', a.id, 'owner_id', a.owner_id, 'owner_name', a.owner_name, 'backup_id', a.backup_id, 'backup_name', a.backup_name,
      'mfa_id', a.mfa_id, 'mfa_name', a.mfa_name, 'recovery_id', a.recovery_id, 'recovery_name', a.recovery_name,
      'checked_at', a.checked_at, 'checked_by', private.full_name(a.checked_by), 'updated_at', a.updated_at));
  end loop;
  if out = '[]' then raise exception 'You can’t open this account. Ask an admin to let you in' using errcode = '42501'; end if;
  return out;
end $$;

-- One account's history, or everything (admins), newest first
create or replace function public.account_history(p_id uuid default null)
 returns jsonb language plpgsql stable security definer set search_path to ''
as $$
declare me uuid := (select auth.uid()); r text := private.accounts_role();
begin
  if me is null or not coalesce(r = 'admin' or (p_id is not null and (r is not null
      or exists (select 1 from public.shared_accounts a where a.id = p_id and private.account_mine(a, me)))), false) then
    raise exception 'You can’t see this history' using errcode = '42501';
  end if;
  return (select coalesce(jsonb_agg(to_jsonb(l) - 'by_id' order by l.id desc), '[]') from
    (select * from public.shared_account_log x where p_id is null or x.account_id = p_id order by x.id desc limit 300) l);
end $$;

-- ── Changing ─────────────────────────────────────────────────────────────────
-- Adds (no id) or changes an account; only the fields that are sent. `updated_at`: as it was when they opened it
create or replace function public.account_save(b jsonb)
 returns uuid language plpgsql security definer set search_path to ''
as $$
declare a public.shared_accounts; k text; was timestamptz;
begin
  if coalesce(private.accounts_role(), '') not in ('admin', 'edit') then raise exception 'You can’t change the accounts. Ask an admin' using errcode = '42501'; end if;
  if b ? 'id' then
    select * into a from public.shared_accounts where id = (b->>'id')::uuid for update;
    if a.id is null then raise exception 'This account isn’t here any more' using errcode = 'P0001'; end if;
    if b ? 'updated_at' and (b->>'updated_at')::timestamptz <> a.updated_at then raise exception 'Someone changed this account while you had it open. Close it, open it again and redo your change' using errcode = 'P0001'; end if;
  end if;
  was := a.updated_at;
  -- Empty text is nothing
  select coalesce(jsonb_object_agg(e.key, case when jsonb_typeof(e.value) = 'string' and btrim(e.value #>> '{}') = '' then 'null'::jsonb
      when jsonb_typeof(e.value) = 'string' then to_jsonb(btrim(e.value #>> '{}')) else e.value end), '{}') into b
    from jsonb_each(b) e where e.key in ('name', 'category', 'used_for', 'login_url', 'login_name', 'login_with', 'owner_id', 'owner_name', 'backup_id', 'backup_name', 'mfa', 'mfa_kind',
      'mfa_id', 'mfa_name', 'recovery_id', 'recovery_name', 'vault_url', 'password_at', 'cost', 'currency', 'cost_every', 'renews_on', 'note', 'status');
  if a.id is null then
    a.id := gen_random_uuid(); a.created_at := now(); a.category := 'other'; a.login_with := 'unknown'; a.mfa := 'unknown'; a.currency := 'USD'; a.cost_every := 'unknown'; a.status := 'active';
  end if;
  a := jsonb_populate_record(a, b);
  -- Someone in the portal, or a typed name: not both
  if a.owner_id is not null then a.owner_name := null; end if;
  if a.backup_id is not null then a.backup_name := null; end if;
  if a.mfa <> 'on' then a.mfa_kind := null; a.mfa_id := null; a.mfa_name := null; a.recovery_id := null; a.recovery_name := null; end if;
  if a.mfa_id is not null then a.mfa_name := null; end if;
  if a.recovery_id is not null then a.recovery_name := null; end if;
  if a.name is null then raise exception 'Give the account a name' using errcode = 'P0001'; end if;
  foreach k in array array[a.login_url, a.vault_url] loop
    if k is not null and k !~* '^https?://\S+$' then raise exception 'A link starts with https://' using errcode = 'P0001'; end if;
  end loop;
  if private.looks_secret(concat_ws(E'\n', a.name, a.used_for, a.login_url, a.login_name, a.owner_name, a.backup_name, a.mfa_name, a.recovery_name, a.vault_url, a.password_at, a.note)) then
    raise exception 'This looks like it holds a password, a code or a key. Those go in the password manager, not here. Nothing was saved' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.shared_accounts x where x.id <> a.id and x.status <> 'closed' and a.status <> 'closed' and lower(btrim(x.name)) = lower(btrim(a.name))) then
    raise exception 'There is already an account with this name' using errcode = 'P0001';
  end if;
  a.updated_at := clock_timestamp();
  if was is null then insert into public.shared_accounts select a.*;
  else
    update public.shared_accounts set (name, category, used_for, login_url, login_name, login_with, owner_id, owner_name, backup_id, backup_name, mfa, mfa_kind, mfa_id, mfa_name, recovery_id, recovery_name,
        vault_url, password_at, cost, currency, cost_every, renews_on, note, status, updated_at)
      = (a.name, a.category, a.used_for, a.login_url, a.login_name, a.login_with, a.owner_id, a.owner_name, a.backup_id, a.backup_name, a.mfa, a.mfa_kind, a.mfa_id, a.mfa_name, a.recovery_id, a.recovery_name,
        a.vault_url, a.password_at, a.cost, a.currency, a.cost_every, a.renews_on, a.note, a.status, a.updated_at) where id = a.id;
  end if;
  return a.id;
end $$;

-- "I signed in and all of this is right"
create or replace function public.account_checked(p_id uuid)
 returns void language plpgsql security definer set search_path to ''
as $$
declare me uuid := (select auth.uid());
begin
  update public.shared_accounts a set checked_at = now(), checked_by = me where a.id = p_id and me is not null and (private.accounts_role() is not null or private.account_mine(a, me));
  if not found then raise exception 'You can’t open this account' using errcode = '42501'; end if;
end $$;

-- p_how: see, edit, or none to take it away
create or replace function public.account_access(p_person uuid, p_how text)
 returns void language plpgsql security definer set search_path to ''
as $$
declare was text;
begin
  if private.accounts_role() is distinct from 'admin' then raise exception 'Only an admin decides who sees the accounts' using errcode = '42501'; end if;
  if p_how not in ('see', 'edit', 'none') or not exists (select 1 from public.user_profiles where id = p_person) then raise exception 'Choose a person' using errcode = 'P0001'; end if;
  select case when x.can_edit then 'edit' else 'see' end into was from public.shared_account_access x where x.profile_id = p_person;
  was := coalesce(was, 'none');
  if was = p_how then return; end if;
  if p_how = 'none' then delete from public.shared_account_access where profile_id = p_person;
  else insert into public.shared_account_access (profile_id, can_edit, by_id) values (p_person, p_how = 'edit', (select auth.uid()))
    on conflict (profile_id) do update set can_edit = excluded.can_edit, at = now(), by_id = excluded.by_id; end if;
  perform private.account_log(null, null, 'access', jsonb_build_object(private.full_name(p_person), jsonb_build_array(was, p_how)));
end $$;

revoke all on function public.accounts_board(), public.account_read(uuid[], text), public.account_history(uuid), public.account_save(jsonb), public.account_checked(uuid), public.account_access(uuid, text) from public, anon;
grant execute on function public.accounts_board(), public.account_read(uuid[], text), public.account_history(uuid), public.account_save(jsonb), public.account_checked(uuid), public.account_access(uuid, text) to authenticated;

-- ── Leaving ──────────────────────────────────────────────────────────────────
-- Hand over (20270321900000) also shows the accounts someone holds: theirs, or the only one with its codes. To the person
-- and to whoever sees the accounts; the daily measure (nobody signed in) counts them all
create or replace function private.holds(p uuid)
 returns table (kind text, ref_id uuid, title text, href text, act boolean, due date)
 language sql stable security definer set search_path to ''
as $$
  select 'project', i.id, i.title, '/operations?tab=projects', true, i.target_date from public.initiatives i
   where i.lead_user_id = p and i.status in ('planned', 'active')
  union all
  select 'step', b.id, b.title, '/order', true, null from public.brain_steps b where b.lead_id = p and not b.parked
  union all
  select 'date', y.id, y.title, '/calendar/year', true, y.starts_on from public.year_items y
   where y.lead_id = p and y.status <> 'dropped' and coalesce(y.ends_on, private.community_today()) >= private.community_today()
  union all
  select 'big_task', c.id, c.title, '/operations/' || c.id, true, c.deadline::date from public.projects c
   where c.lead_user_id = p and c.status not in ('done', 'paused')
  union all
  select 'task', d.id, d.title, case when d.project_id is null then '/operations?task=' || d.id else '/operations/' || d.project_id || '?task=' || d.id end,
         true, d.due_date from public.deliverables d
   where d.assignee_id = p and d.status in ('backlog', 'in_progress', 'review')
  union all
  select 'role', r.id, r.name || case when x.part = 'lead' then '' else ' (backup)' end, '/circles/core-team', false, null
    from public.core_role_people x join public.core_roles r on r.id = x.role_id where x.profile_id = p
  union all
  select 'circle', null, c.name, '/circles', false, null from public.user_profiles u
    cross join lateral unnest(u.lead_circles) l(slug) join public.circles c on c.slug = l.slug
   where u.id = p and c.archived_at is null
  union all
  select 'account', a.id, a.name || case when a.owner_id = p then '' when a.mfa_id = p then ' (second step)' when a.recovery_id = p then ' (recovery codes)' else ' (backup)' end,
         '/admin/accounts?open=' || a.id, false, a.renews_on
    from public.shared_accounts a
   where private.account_mine(a, p) and a.status <> 'closed'
     and ((select auth.uid()) is null or (select auth.uid()) = p or private.accounts_role() is not null)
$$;
revoke all on function private.holds(uuid) from public, anon, authenticated;

notify pgrst, 'reload schema';
commit;
