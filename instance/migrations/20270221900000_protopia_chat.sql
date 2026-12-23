-- Protopia: the community chat (/chat). Roux and Alban, 22 Dec 2026: a live chat where everyone in the community can always
-- talk, with topics, one for when you arrive, notifications, and the portal reading it to find improvements.
--
--   - chat_topics: `audience` says who reads and writes in it:
--       community  everyone who has joined the portal, and anyone with a stay
--       arriving   people with a confirmed stay, coming or here, and the team
--       here       people on site now, and the team
--       team       circle leads, task leads and admins
--     `portal_reads`: the portal may read it to find ideas. Off unless an admin turns it on, and the page says so to
--     everyone in the topic. Only messages written while it's on are read (`reads_since`).
--   - chat_messages: a removed message loses its text at once. `chat_seen`: what each person has read, and how loud a topic is
--   - chat_push / private.chat_keys: phones and browsers that asked for notifications, and the keys that sign them
-- Nobody reads or writes these tables directly (no policies, no grants): only through the functions below, which check who's
-- asking each time. A message shows its author's name and photo to the people in that topic.
-- Live: the database says on the private Realtime channel "chat" that a message changed: its number and topic, never its
-- words or who wrote it; each open page then asks for it with its own session. Safe to run again.

create schema if not exists private;

create table if not exists public.chat_topics (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(slug) <= 60),
  name text not null check (length(trim(name)) between 1 and 60),
  about text not null default '' check (length(about) <= 200),
  audience text not null default 'community' check (audience in ('community', 'arriving', 'here', 'team')),
  portal_reads boolean not null default false,
  reads_since timestamptz,
  read_up_to bigint not null default 0,
  sort int not null default 1000,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users(id) on delete set null
);

create table if not exists public.chat_messages (
  id bigint generated always as identity primary key,
  topic_id uuid not null references public.chat_topics(id) on delete cascade,
  -- An account that is deleted takes its messages with it
  author_id uuid not null references auth.users(id) on delete cascade,
  body text not null check (length(body) <= 4000),
  reply_to bigint references public.chat_messages(id) on delete set null,
  mentions uuid[] not null default '{}' check (cardinality(mentions) <= 20),
  -- Made by the sender's browser, so a retry never posts twice
  client_ref uuid not null,
  created_at timestamptz not null default now(),
  edited_at timestamptz,
  removed_at timestamptz,
  removed_by uuid references auth.users(id) on delete set null,
  pushed_at timestamptz,
  unique (author_id, client_ref)
);
create index if not exists chat_messages_topic on public.chat_messages (topic_id, id desc);
create index if not exists chat_messages_author on public.chat_messages (author_id, created_at desc);

create table if not exists public.chat_reactions (
  message_id bigint not null references public.chat_messages(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  emoji text not null,
  created_at timestamptz not null default now(),
  primary key (message_id, user_id, emoji)
);

create table if not exists public.chat_seen (
  topic_id uuid not null references public.chat_topics(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  last_id bigint not null default 0,
  notify text not null default 'all' check (notify in ('all', 'mentions', 'off')),
  primary key (topic_id, user_id)
);

create table if not exists public.chat_reports (
  message_id bigint not null references public.chat_messages(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (message_id, user_id)
);

create table if not exists public.chat_push (
  endpoint text primary key check (length(endpoint) between 20 and 1000),
  user_id uuid not null references auth.users(id) on delete cascade,
  p256dh text not null check (length(p256dh) between 80 and 100),
  auth text not null check (length(auth) between 16 and 40),
  created_at timestamptz not null default now()
);
create index if not exists chat_push_user on public.chat_push (user_id);

create table if not exists private.chat_keys (
  id boolean primary key default true check (id),
  public_key text not null,
  private_key text not null,
  created_at timestamptz not null default now()
);

alter table public.chat_topics enable row level security;
alter table public.chat_messages enable row level security;
alter table public.chat_reactions enable row level security;
alter table public.chat_seen enable row level security;
alter table public.chat_reports enable row level security;
alter table public.chat_push enable row level security;
alter table private.chat_keys enable row level security;
revoke all on public.chat_topics, public.chat_messages, public.chat_reactions, public.chat_seen, public.chat_reports, public.chat_push from anon, authenticated;
revoke all on private.chat_keys from public, anon, authenticated;

-- ── Who may be where ──────────────────────────────────────────────────────────
-- The audiences a person belongs to; none for a visitor or someone who has only made an account
create or replace function private.chat_access(p uuid) returns text[]
language sql stable security definer set search_path = '' as $$
  with me as (select role from public.user_profiles where id = p),
  f as (
    select coalesce((select role in ('circle_lead', 'project_lead', 'admin') from me), false) as team,
           coalesce((select role <> 'explorer' from me), false) as joined,
           exists (select 1 from private.on_site_now() o where o.profile_id = p) as here,
           exists (
             select 1 from public.stays s
              where s.stage in ('confirmed', 'deposit_paid', 'fully_paid', 'arriving', 'on_site')
                and (s.check_out is null or s.check_out >= private.community_today())
                and (s.booker_id = p or exists (select 1 from public.stay_people sp where sp.stay_id = s.id and sp.profile_id = p))) as coming
  )
  select case when p is null then '{}'::text[] else
    array_remove(array[
      case when joined or here or coming or team then 'community' end,
      case when here or coming or team then 'arriving' end,
      case when here or team then 'here' end,
      case when team then 'team' end], null) end
  from f
$$;

create or replace function private.chat_may(p_topic uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.chat_topics t where t.id = p_topic and t.archived_at is null
                   and t.audience = any (private.chat_access((select auth.uid()))))
$$;

create or replace function private.chat_name(p uuid) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce((select coalesce(nullif(trim(concat_ws(' ', first_name, last_name)), ''), username) from public.user_profiles where id = p), 'Someone')
$$;

-- One message as the page shows it, for the person asking
create or replace function private.chat_row(m public.chat_messages) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', m.id, 'topic', m.topic_id, 'author', m.author_id, 'name', private.chat_name(m.author_id),
    'avatar', (select avatar_url from public.user_profiles where id = m.author_id),
    'body', m.body, 'at', m.created_at, 'edited', m.edited_at is not null, 'removed', m.removed_at is not null, 'ref', m.client_ref,
    'reply', (select jsonb_build_object('id', r.id, 'name', private.chat_name(r.author_id), 'body', left(r.body, 160), 'removed', r.removed_at is not null)
                from public.chat_messages r where r.id = m.reply_to),
    'mentions', (select coalesce(jsonb_agg(jsonb_build_object('id', x, 'name', private.chat_name(x))), '[]') from unnest(m.mentions) x),
    'reactions', (select coalesce(jsonb_agg(jsonb_build_object('emoji', e.emoji, 'n', e.n, 'mine', e.mine, 'names', e.names) order by e.first), '[]')
                    from (select emoji, count(*) n, bool_or(user_id = (select auth.uid())) mine, min(created_at) first,
                                 (array_agg(private.chat_name(user_id) order by created_at))[1:12] names
                            from public.chat_reactions where message_id = m.id group by emoji) e),
    'reports', case when public.is_admin() then (select count(*) from public.chat_reports where message_id = m.id) else 0 end)
$$;

revoke all on function private.chat_access(uuid), private.chat_may(uuid), private.chat_name(uuid), private.chat_row(public.chat_messages) from public, anon, authenticated;

-- ── Live ──────────────────────────────────────────────────────────────────────
create or replace function private.chat_ping(p_topic uuid, p_message bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform realtime.send(jsonb_build_object('topic', p_topic, 'message', p_message), 'changed', 'chat', true);
exception when others then null; -- a failed ping never stops a message
end $$;
revoke all on function private.chat_ping(uuid, bigint) from public, anon, authenticated;

do $$ begin
  if to_regclass('realtime.messages') is not null then
    execute 'drop policy if exists "chat: signed in people hear pings" on realtime.messages';
    execute $p$create policy "chat: signed in people hear pings" on realtime.messages for select to authenticated
      using (realtime.messages.extension = 'broadcast' and (select realtime.topic()) = 'chat')$p$;
  end if;
end $$;

-- ── Reading ───────────────────────────────────────────────────────────────────
-- The topics this person is in, with what's new in each. Someone who never opened a topic counts the last week as new
create or replace function public.chat_home() returns jsonb
language sql stable security definer set search_path = '' as $$
  with a as (select private.chat_access((select auth.uid())) as access)
  select jsonb_build_object(
    'me', (select auth.uid()), 'admin', public.is_admin(), 'access', to_jsonb((select access from a)),
    'topics', coalesce((select jsonb_agg(jsonb_build_object(
        'id', t.id, 'slug', t.slug, 'name', t.name, 'about', t.about, 'audience', t.audience, 'portalReads', t.portal_reads, 'sort', t.sort,
        'notify', coalesce(s.notify, 'all'), 'seen', coalesce(s.last_id, 0),
        'unread', (select count(*) from (select 1 from public.chat_messages m where m.topic_id = t.id and m.removed_at is null and m.author_id <> (select auth.uid())
                     and m.id > coalesce(s.last_id, 0) and (s.last_id is not null or m.created_at > now() - interval '7 days') limit 100) q),
        'mentions', (select count(*) from public.chat_messages m where m.topic_id = t.id and m.removed_at is null and m.author_id <> (select auth.uid())
                     and m.id > coalesce(s.last_id, 0) and (select auth.uid()) = any (m.mentions)),
        'last', (select jsonb_build_object('id', m.id, 'name', private.chat_name(m.author_id), 'mine', m.author_id = (select auth.uid()), 'body', left(m.body, 120), 'at', m.created_at)
                   from public.chat_messages m where m.topic_id = t.id and m.removed_at is null order by m.id desc limit 1)
      ) order by t.sort, t.name)
      from public.chat_topics t left join public.chat_seen s on s.topic_id = t.id and s.user_id = (select auth.uid())
     where t.archived_at is null and t.audience = any ((select access from a)::text[])), '[]'))
$$;

-- A page of a topic, oldest first: the newest, or those before p_before. With p_only: that one message
create or replace function public.chat_history(p_topic uuid, p_before bigint default null, p_only bigint default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.chat_may(p_topic) then raise exception 'You''re not in this topic.' using errcode = '42501'; end if;
  return (select coalesce(jsonb_agg(private.chat_row(x) order by (x).id), '[]') from (
    select m as x from public.chat_messages m
     where m.topic_id = p_topic and (p_before is null or m.id < p_before) and (p_only is null or m.id = p_only)
     order by m.id desc limit 50) q);
end $$;

-- Who can be mentioned: people who wrote here, and people in the topic who show themselves to members
create or replace function public.chat_people(p_topic uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare a text;
begin
  if not private.chat_may(p_topic) then raise exception 'You''re not in this topic.' using errcode = '42501'; end if;
  select audience into a from public.chat_topics where id = p_topic;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', private.chat_name(p.id), 'avatar', p.avatar_url) order by private.chat_name(p.id)), '[]')
    from public.user_profiles p
   where p.id <> (select auth.uid())
     and (exists (select 1 from public.chat_messages m where m.topic_id = p_topic and m.author_id = p.id) or (p.approved and p.show_to_members))
     and a = any (private.chat_access(p.id)));
end $$;

-- ── Writing ───────────────────────────────────────────────────────────────────
create or replace function public.chat_post(p_topic uuid, p_body text, p_ref uuid, p_reply bigint default null, p_mentions uuid[] default '{}') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); a text; m public.chat_messages; b text := trim(p_body);
begin
  if not private.chat_may(p_topic) then raise exception 'You''re not in this topic.' using errcode = '42501'; end if;
  if coalesce(b, '') = '' then raise exception 'Write something first.' using errcode = '22023'; end if;
  if length(b) > 4000 then raise exception 'That''s too long for one message (4,000 characters at most).' using errcode = '22023'; end if;
  select * into m from public.chat_messages where author_id = me and client_ref = p_ref;
  if found then return private.chat_row(m); end if;
  if (select count(*) from public.chat_messages where author_id = me and created_at > now() - interval '1 minute') >= 20 then
    raise exception 'That''s a lot of messages at once. Try again in a minute.' using errcode = '54000';
  end if;
  select audience into a from public.chat_topics where id = p_topic;
  insert into public.chat_messages (topic_id, author_id, body, client_ref, reply_to, mentions)
  values (p_topic, me, b, p_ref,
    (select id from public.chat_messages where id = p_reply and topic_id = p_topic),
    -- Only people who can read it
    (select coalesce(array_agg(x), '{}') from (select distinct x from unnest((coalesce(p_mentions, '{}'))[1:20]) x where x <> me and a = any (private.chat_access(x))) q))
  returning * into m;
  insert into public.chat_seen (topic_id, user_id, last_id) values (p_topic, me, m.id)
    on conflict (topic_id, user_id) do update set last_id = greatest(public.chat_seen.last_id, excluded.last_id);
  perform private.chat_ping(p_topic, m.id);
  return private.chat_row(m);
end $$;

create or replace function public.chat_edit(p_id bigint, p_body text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare m public.chat_messages; b text := trim(p_body);
begin
  if coalesce(b, '') = '' or length(b) > 4000 then raise exception 'A message has between 1 and 4,000 characters.' using errcode = '22023'; end if;
  update public.chat_messages set body = b, edited_at = now()
   where id = p_id and author_id = auth.uid() and removed_at is null and private.chat_may(topic_id) returning * into m;
  if not found then raise exception 'You can only change your own messages.' using errcode = '42501'; end if;
  perform private.chat_ping(m.topic_id, m.id);
  return private.chat_row(m);
end $$;

-- Your own message, or any of them for an admin. The words go at once; "Message removed" stays
create or replace function public.chat_remove(p_id bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare m public.chat_messages;
begin
  update public.chat_messages set body = '', mentions = '{}', removed_at = now(), removed_by = auth.uid()
   where id = p_id and removed_at is null and private.chat_may(topic_id) and (author_id = auth.uid() or public.is_admin()) returning * into m;
  if not found then raise exception 'You can only remove your own messages.' using errcode = '42501'; end if;
  delete from public.chat_reactions where message_id = p_id;
  delete from public.chat_reports where message_id = p_id;
  perform private.chat_ping(m.topic_id, m.id);
  return private.chat_row(m);
end $$;

create or replace function public.chat_react(p_id bigint, p_emoji text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare m public.chat_messages;
begin
  select * into m from public.chat_messages where id = p_id and removed_at is null;
  if not found or not private.chat_may(m.topic_id) then raise exception 'You''re not in this topic.' using errcode = '42501'; end if;
  if p_emoji is null or p_emoji not in ('👍', '❤️', '😂', '🔥', '🙏', '🎉') then raise exception 'That reaction isn''t one of ours.' using errcode = '22023'; end if;
  delete from public.chat_reactions where message_id = p_id and user_id = auth.uid() and emoji = p_emoji;
  if not found then insert into public.chat_reactions (message_id, user_id, emoji) values (p_id, auth.uid(), p_emoji); end if;
  perform private.chat_ping(m.topic_id, m.id);
  return private.chat_row(m);
end $$;

-- Tells the admins about a message (each person once)
create or replace function public.chat_report(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare t uuid;
begin
  select topic_id into t from public.chat_messages where id = p_id and removed_at is null;
  if t is null or not private.chat_may(t) then raise exception 'You''re not in this topic.' using errcode = '42501'; end if;
  insert into public.chat_reports (message_id, user_id) values (p_id, auth.uid()) on conflict do nothing;
end $$;

-- Admins: the messages people reported, and "it's fine" (clears the reports)
create or replace function public.chat_reported() returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when public.is_admin() then (
    select coalesce(jsonb_agg(private.chat_row(m) order by m.id desc), '[]') from public.chat_messages m
     where m.removed_at is null and exists (select 1 from public.chat_reports r where r.message_id = m.id)) else '[]'::jsonb end
$$;
create or replace function public.chat_report_clear(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'Only admins do this.' using errcode = '42501'; end if;
  delete from public.chat_reports where message_id = p_id;
end $$;

create or replace function public.chat_mark_seen(p_topic uuid, p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare top bigint;
begin
  if not private.chat_may(p_topic) then return; end if;
  select coalesce(max(id), 0) into top from public.chat_messages where topic_id = p_topic;
  insert into public.chat_seen (topic_id, user_id, last_id) values (p_topic, auth.uid(), least(p_id, top))
    on conflict (topic_id, user_id) do update set last_id = greatest(public.chat_seen.last_id, excluded.last_id);
end $$;

create or replace function public.chat_notify(p_topic uuid, p_level text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.chat_may(p_topic) then raise exception 'You''re not in this topic.' using errcode = '42501'; end if;
  insert into public.chat_seen (topic_id, user_id, last_id, notify)
  values (p_topic, auth.uid(), (select coalesce(max(id), 0) from public.chat_messages where topic_id = p_topic), p_level)
    on conflict (topic_id, user_id) do update set notify = excluded.notify;
end $$;

-- Admins add, change and archive topics. Turning "the portal reads it" on starts from now: nothing written before is read
create or replace function public.chat_topic_save(p_id uuid, p_name text, p_about text, p_audience text, p_reads boolean, p_archived boolean default false) returns uuid
language plpgsql security definer set search_path = '' as $$
declare s text; base text; n int := 1; r uuid; old public.chat_topics; top bigint;
begin
  if not public.is_admin() then raise exception 'Only admins change topics.' using errcode = '42501'; end if;
  if p_id is null then
    base := coalesce(nullif(trim(both '-' from left(regexp_replace(lower(p_name), '[^a-z0-9]+', '-', 'g'), 50)), ''), 'topic');
    s := base;
    while exists (select 1 from public.chat_topics where slug = s) loop n := n + 1; s := base || '-' || n; end loop;
    insert into public.chat_topics (slug, name, about, audience, portal_reads, reads_since, sort, created_by)
    values (s, trim(p_name), trim(coalesce(p_about, '')), p_audience, coalesce(p_reads, false), case when p_reads then now() end,
      (select coalesce(max(sort), 0) + 10 from public.chat_topics), auth.uid()) returning id into r;
  else
    select * into old from public.chat_topics where id = p_id;
    if not found then raise exception 'That topic is gone.' using errcode = 'P0002'; end if;
    -- What people wrote for a small circle never opens to a bigger one
    if array_position(array['team', 'here', 'arriving', 'community'], p_audience) > array_position(array['team', 'here', 'arriving', 'community'], old.audience)
       and exists (select 1 from public.chat_messages where topic_id = p_id and removed_at is null) then
      raise exception 'People already wrote here for a smaller group. Make a new topic for more people instead.' using errcode = '22023';
    end if;
    select coalesce(max(id), 0) into top from public.chat_messages where topic_id = p_id;
    update public.chat_topics set name = trim(p_name), about = trim(coalesce(p_about, '')), audience = p_audience, portal_reads = coalesce(p_reads, false),
      reads_since = case when p_reads and not old.portal_reads then now() when p_reads then old.reads_since end,
      read_up_to = case when p_reads and not old.portal_reads then top else old.read_up_to end,
      archived_at = case when p_archived then coalesce(old.archived_at, now()) end
    where id = p_id returning id into r;
  end if;
  perform private.chat_ping(r, null);
  return r;
end $$;

-- ── Notifications ─────────────────────────────────────────────────────────────
create or replace function public.chat_push_on(p_endpoint text, p_p256dh text, p_auth text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  -- Only the browsers' own push services, so the portal never calls an address someone made up
  if p_endpoint !~ '^https://(fcm\.googleapis\.com|[a-z0-9-]+\.push\.services\.mozilla\.com|updates\.push\.services\.mozilla\.com|[a-z0-9.-]+\.notify\.windows\.com|[a-z0-9.-]*push\.apple\.com)/' then
    raise exception 'This browser''s notifications aren''t supported.' using errcode = '22023';
  end if;
  insert into public.chat_push (endpoint, user_id, p256dh, auth) values (p_endpoint, auth.uid(), p_p256dh, p_auth)
    on conflict (endpoint) do update set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth;
  delete from public.chat_push where user_id = auth.uid() and endpoint not in
    (select endpoint from public.chat_push where user_id = auth.uid() order by created_at desc limit 10);
end $$;
create or replace function public.chat_push_off(p_endpoint text) returns void
language sql security definer set search_path = '' as $$
  delete from public.chat_push where endpoint = p_endpoint and user_id = (select auth.uid())
$$;

-- Server only. The devices to tell about a message, once per message
create or replace function public.chat_push_for(p_id bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare m public.chat_messages; t public.chat_topics;
begin
  update public.chat_messages set pushed_at = now() where id = p_id and pushed_at is null and removed_at is null returning * into m;
  if not found then return null; end if;
  select * into t from public.chat_topics where id = m.topic_id;
  return jsonb_build_object('topic', t.name, 'slug', t.slug, 'name', private.chat_name(m.author_id), 'body', left(m.body, 180),
    'devices', (select coalesce(jsonb_agg(jsonb_build_object('endpoint', p.endpoint, 'p256dh', p.p256dh, 'auth', p.auth, 'mentioned', p.user_id = any (m.mentions))), '[]')
      from public.chat_push p left join public.chat_seen s on s.topic_id = t.id and s.user_id = p.user_id
     where p.user_id <> m.author_id
       and (coalesce(s.notify, 'all') = 'all' or (s.notify = 'mentions' and p.user_id = any (m.mentions)))
       and t.audience = any (private.chat_access(p.user_id))));
end $$;
create or replace function public.chat_push_gone(p_endpoints text[]) returns void
language sql security definer set search_path = '' as $$ delete from public.chat_push where endpoint = any (p_endpoints) $$;

-- The keys that sign notifications: made by the portal's server the first time it needs them, then always the same
create or replace function public.chat_push_keys(p_public text default null, p_private text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if p_public is not null and p_private is not null then
    insert into private.chat_keys (public_key, private_key) values (p_public, p_private) on conflict do nothing;
  end if;
  return (select jsonb_build_object('public', public_key, 'private', private_key) from private.chat_keys);
end $$;

-- ── The portal reads ──────────────────────────────────────────────────────────
-- Server only: what's new in the topics the portal may read, with no names. chat_read_done moves the bookmark
create or replace function public.chat_for_portal() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('topic', t.id, 'name', t.name, 'up_to', q.up_to, 'messages', q.messages)), '[]')
    from public.chat_topics t cross join lateral (
      select max(id) up_to, jsonb_agg(body order by id) messages from (
        select m.id, m.body from public.chat_messages m
         where m.topic_id = t.id and m.id > t.read_up_to and m.removed_at is null and m.created_at >= t.reads_since
         order by m.id limit 200) x) q
   where t.portal_reads and t.archived_at is null and t.audience <> 'team' and q.up_to is not null
$$;
create or replace function public.chat_read_done(p_topic uuid, p_up_to bigint) returns void
language sql security definer set search_path = '' as $$
  update public.chat_topics set read_up_to = greatest(read_up_to, p_up_to) where id = p_topic
$$;

do $$ declare f text; begin
  foreach f in array array['chat_home()', 'chat_history(uuid, bigint, bigint)', 'chat_people(uuid)', 'chat_post(uuid, text, uuid, bigint, uuid[])',
    'chat_edit(bigint, text)', 'chat_remove(bigint)', 'chat_react(bigint, text)', 'chat_report(bigint)', 'chat_reported()', 'chat_report_clear(bigint)',
    'chat_mark_seen(uuid, bigint)', 'chat_notify(uuid, text)', 'chat_topic_save(uuid, text, text, text, boolean, boolean)', 'chat_push_on(text, text, text)', 'chat_push_off(text)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
  foreach f in array array['chat_push_for(bigint)', 'chat_push_gone(text[])', 'chat_push_keys(text, text)', 'chat_for_portal()', 'chat_read_done(uuid, bigint)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
end $$;

-- ── The first topics ──────────────────────────────────────────────────────────
insert into public.chat_topics (slug, name, about, audience, portal_reads, reads_since, sort) values
  ('general', 'General', 'Everyone, about anything.', 'community', true, now(), 10),
  ('arriving', 'Arriving soon', 'On your way? Ask anything, share a ride, say hello. People here answer.', 'arriving', false, null, 20),
  ('house', 'Around the house', 'Today on the land: dinner, rides to town, who has the drill.', 'here', false, null, 30),
  ('ideas', 'Ideas', 'What would make Protopia or this portal better.', 'community', true, now(), 40),
  ('team', 'Team', 'Leads and admins.', 'team', false, null, 50)
on conflict (slug) do nothing;

notify pgrst, 'reload schema';
