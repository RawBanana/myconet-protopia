-- The community chat, fifth round (Roux, 30 Dec 2026): groups of every kind, chats between two people, blocking.
-- Run after 20270423900000_protopia_chat_inbox.sql. Safe to run again. The code before this change keeps working with it.
--
-- chat_topics.group_kind says who gets into a group (the audience stays 'group'; every check still goes through private.chat_in):
--   private   the people someone in it adds; as every group was until now
--   open      everyone in the community finds it and joins by themselves
--   outside   also people who aren't in the community, by the group's own link: they see this group and nothing else in the chat
--   direct    two people; it carries the other one's name
-- A group with messages never opens to more people: that takes a new group. leads_write: only who looks after it writes.
-- Several people may look after a group. Someone taken out can't come back by themselves, and the link changes at once. Anyone can block
-- someone.

alter table public.chat_topics add column if not exists group_kind text;
alter table public.chat_topics add column if not exists leads_write boolean not null default false;
-- The end of the group's link; null when there is none. Whoever has it gets in, so only who looks after the group reads it
alter table public.chat_topics add column if not exists invite text;
-- The two people of a direct chat, so there is only ever one
alter table public.chat_topics add column if not exists direct_key text;
update public.chat_topics set group_kind = 'private' where audience = 'group' and group_kind is null;
alter table public.chat_topics drop constraint if exists chat_topics_group_kind;
alter table public.chat_topics add constraint chat_topics_group_kind check (
  case when audience = 'group' then coalesce(group_kind in ('private', 'open', 'outside', 'direct'), false) else group_kind is null and not leads_write and invite is null end);
create unique index if not exists chat_topics_invite on public.chat_topics (invite) where invite is not null;
create unique index if not exists chat_topics_direct on public.chat_topics (direct_key) where direct_key is not null;

-- Taken out by someone else, or left a direct chat: not back in without them
create table if not exists public.chat_barred (
  topic_id uuid not null references public.chat_topics(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (topic_id, user_id)
);
create index if not exists chat_barred_user on public.chat_barred (user_id);
alter table public.chat_barred enable row level security;
revoke all on public.chat_barred from anon, authenticated;

-- ---------------------------------------------------------------- Who may be where
create or replace function private.chat_in(p_topic uuid, p_audience text, p uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select case when p_audience = 'group'
    then exists (select 1 from public.chat_members g join public.chat_topics t on t.id = g.topic_id
                  where g.topic_id = p_topic and g.user_id = p and (t.group_kind = 'outside' or cardinality(private.chat_access(p)) > 0))
    else p_audience = any (private.chat_access(p)) end
$$;
-- Does this person look after the group? When nobody does any more, whoever has been in it longest, community first
create or replace function private.chat_leads(p_topic uuid, p uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select case when exists (select 1 from public.chat_members where topic_id = p_topic and owner)
    then exists (select 1 from public.chat_members where topic_id = p_topic and user_id = p and owner)
    else p = (select user_id from public.chat_members where topic_id = p_topic order by cardinality(private.chat_access(user_id)) > 0 desc, joined_at, user_id limit 1) end
$$;
create or replace function private.chat_other(p_topic uuid, p uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select case when split_part(direct_key, ' ', 1) = p::text then split_part(direct_key, ' ', 2) else split_part(direct_key, ' ', 1) end::uuid
    from public.chat_topics where id = p_topic and direct_key is not null
$$;
-- The open groups this person could join
create or replace function private.chat_open_for(p uuid) returns setof public.chat_topics
language sql stable security definer set search_path = '' as $$
  select t.* from public.chat_topics t
   where t.audience = 'group' and t.group_kind = 'open' and t.archived_at is null
     and not exists (select 1 from public.chat_members g where g.topic_id = t.id and g.user_id = p)
     and not exists (select 1 from public.chat_barred b where b.topic_id = t.id and b.user_id = p)
     and cardinality(private.chat_access(p)) > 0
$$;
revoke all on function private.chat_in(uuid, text, uuid), private.chat_leads(uuid, uuid), private.chat_other(uuid, uuid), private.chat_open_for(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------- Blocking someone
-- They can't write to you alone or put you in a group, and what they write anywhere else is hidden from you. They aren't told
create table if not exists public.chat_blocks (
  user_id uuid not null references auth.users(id) on delete cascade,
  blocked_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, blocked_id),
  check (user_id <> blocked_id)
);
create index if not exists chat_blocks_blocked on public.chat_blocks (blocked_id);
alter table public.chat_blocks enable row level security;
revoke all on public.chat_blocks from anon, authenticated;
create or replace function private.chat_blocks_it(p uuid, p_other uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.chat_blocks where user_id = p and blocked_id = p_other)
$$;
-- What waits for someone over all their chats, counted as the menu does: everything where they hear every message, else mentions
create or replace function private.chat_waiting(p uuid) returns int
language sql stable security definer set search_path = '' as $$
  select coalesce(sum((select count(*) from (select 1 from public.chat_messages m where m.topic_id = t.id and m.removed_at is null and m.author_id <> p
      and m.id > coalesce(s.last_id, 0) and (s.last_id is not null or coalesce(s.notify, 'all') <> 'all' or m.created_at > now() - interval '7 days')
      and (coalesce(s.notify, 'all') = 'all' or p = any (m.mentions)) and not private.chat_blocks_it(p, m.author_id) limit 100) q)), 0)::int
    from public.chat_topics t left join public.chat_seen s on s.topic_id = t.id and s.user_id = p
   where t.archived_at is null and private.chat_in(t.id, t.audience, p)
$$;
revoke all on function private.chat_blocks_it(uuid, uuid), private.chat_waiting(uuid) from public, anon, authenticated;
create or replace function public.chat_block(p_person uuid, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if me is null or p_person is null or p_person = me then raise exception 'Choose someone.' using errcode = '22023'; end if;
  if p_on then insert into public.chat_blocks (user_id, blocked_id) select me, id from auth.users where id = p_person on conflict do nothing;
  else delete from public.chat_blocks where user_id = me and blocked_id = p_person; end if;
end $$;
create or replace function public.chat_blocked() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', b.blocked_id, 'name', private.chat_name(b.blocked_id), 'avatar', p.avatar_url) order by private.chat_name(b.blocked_id)), '[]')
    from public.chat_blocks b left join public.user_profiles p on p.id = b.blocked_id where b.user_id = (select auth.uid())
$$;

create or replace function private.chat_row(m public.chat_messages) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', m.id, 'topic', m.topic_id, 'author', m.author_id, 'name', private.chat_name(m.author_id),
    'avatar', (select avatar_url from public.user_profiles where id = m.author_id),
    'body', case when h.hid then '' else m.body end, 'gif', case when not h.hid then m.gif end, 'blocked', h.hid, 'at', m.created_at, 'edited', m.edited_at is not null, 'removed', m.removed_at is not null, 'ref', m.client_ref,
    'reply', (select jsonb_build_object('id', r.id, 'name', private.chat_name(r.author_id), 'body', case when private.chat_blocks_it((select auth.uid()), r.author_id) then '' else coalesce(nullif(left(r.body, 160), ''), case when r.gif is not null then 'GIF' end, '') end, 'removed', r.removed_at is not null)
                from public.chat_messages r where r.id = m.reply_to),
    'mentions', (select coalesce(jsonb_agg(jsonb_build_object('id', x, 'name', private.chat_name(x))), '[]') from unnest(m.mentions) x),
    'reactions', (select coalesce(jsonb_agg(jsonb_build_object('emoji', e.emoji, 'n', e.n, 'mine', e.mine, 'names', e.names) order by e.first), '[]')
                    from (select emoji, count(*) n, bool_or(user_id = (select auth.uid())) mine, min(created_at) first,
                                 (array_agg(private.chat_name(user_id) order by created_at))[1:12] names
                            from public.chat_reactions where message_id = m.id group by emoji) e),
    'reports', case when public.is_admin() then (select count(*) from public.chat_reports where message_id = m.id) else 0 end)
  from (select private.chat_blocks_it((select auth.uid()), m.author_id) as hid) h
$$;

create or replace function public.chat_reported() returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when public.is_admin() then (
    select coalesce(jsonb_agg(private.chat_row(m) || jsonb_build_object('body', m.body, 'gif', m.gif, 'blocked', false, 'topicName', (select t.name from public.chat_topics t where t.id = m.topic_id)) order by m.id desc), '[]') from public.chat_messages m
     where m.removed_at is null and exists (select 1 from public.chat_reports r where r.message_id = m.id)) else '[]'::jsonb end
$$;
create or replace function public.chat_inbox_around(p_id bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare m public.chat_messages;
begin
  if not public.is_admin() then raise exception 'Only admins do this.' using errcode = '42501'; end if;
  select x.* into m from public.chat_messages x join public.chat_important i on i.message_id = x.id where x.id = p_id;
  if not found or not private.chat_important_may(m) then return '[]'; end if;
  return (select coalesce(jsonb_agg(private.chat_row(c) || jsonb_build_object('body', c.body, 'gif', c.gif, 'blocked', false) order by c.id), '[]') from public.chat_messages c where c.id in (
    (select a.id from public.chat_messages a where a.topic_id = m.topic_id and a.id < m.id and a.removed_at is null order by a.id desc limit 3)
    union (select a.id from public.chat_messages a where a.topic_id = m.topic_id and a.id >= m.id and a.removed_at is null order by a.id limit 12)
    union (select a.id from public.chat_messages a where a.reply_to = m.id and a.removed_at is null order by a.id desc limit 20)));
end $$;

-- Where only some write, the rest read. Checked at the table, so every way of writing meets it
create or replace function private.chat_write_check() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.chat_topics t where t.id = new.topic_id and t.leads_write) and not private.chat_leads(new.topic_id, new.author_id) then
    raise exception 'Only the people who look after this group write here.' using errcode = '42501';
  end if;
  if exists (select 1 from public.chat_topics t join public.chat_blocks b on t.direct_key = least(b.user_id::text, b.blocked_id::text) || ' ' || greatest(b.user_id::text, b.blocked_id::text)
              where t.id = new.topic_id and new.author_id in (b.user_id, b.blocked_id)) then
    raise exception 'You can''t write to this person here.' using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function private.chat_write_check() from public, anon, authenticated;
drop trigger if exists chat_write_check on public.chat_messages;
create trigger chat_write_check before insert on public.chat_messages for each row execute function private.chat_write_check();

create or replace function public.chat_home() returns jsonb
language sql stable security definer set search_path = '' as $$
  with a as (select private.chat_access((select auth.uid())) as access)
  select jsonb_build_object(
    'me', (select auth.uid()), 'admin', public.is_admin(), 'access', to_jsonb((select access from a)),
    'blocked', (select coalesce(jsonb_agg(blocked_id), '[]') from public.chat_blocks where user_id = (select auth.uid())),
    'openGroups', (select count(*) from private.chat_open_for((select auth.uid()))),
    'topics', coalesce((select jsonb_agg(jsonb_build_object(
        'id', t.id, 'slug', t.slug, 'name', case when t.group_kind = 'direct' then private.chat_name(private.chat_other(t.id, (select auth.uid()))) else t.name end, 'about', t.about, 'audience', t.audience, 'portalReads', t.portal_reads, 'sort', t.sort,
        'people', case when t.audience = 'group' then (select count(*) from public.chat_members g where g.topic_id = t.id) end,
        'owner', t.audience = 'group' and private.chat_leads(t.id, (select auth.uid())),
        'kind', t.group_kind, 'leadsWrite', t.leads_write,
        'face', case when t.group_kind = 'direct' then (select jsonb_build_object('id', p.id, 'avatar', p.avatar_url) from public.user_profiles p where p.id = private.chat_other(t.id, (select auth.uid()))) end,
        'notify', coalesce(s.notify, 'all'), 'seen', coalesce(s.last_id, 0),
        'unread', (select count(*) from (select 1 from public.chat_messages m where m.topic_id = t.id and m.removed_at is null and m.author_id <> (select auth.uid()) and not private.chat_blocks_it((select auth.uid()), m.author_id)
                     and m.id > coalesce(s.last_id, 0) and (s.last_id is not null or m.created_at > now() - interval '7 days') limit 100) q),
        'mentions', (select count(*) from public.chat_messages m where m.topic_id = t.id and m.removed_at is null and m.author_id <> (select auth.uid()) and not private.chat_blocks_it((select auth.uid()), m.author_id)
                     and m.id > coalesce(s.last_id, 0) and (select auth.uid()) = any (m.mentions)),
        'last', (select jsonb_build_object('id', m.id, 'name', private.chat_name(m.author_id), 'mine', m.author_id = (select auth.uid()), 'body', case when private.chat_blocks_it((select auth.uid()), m.author_id) then '' else coalesce(nullif(left(m.body, 120), ''), case when m.gif is not null then 'GIF' end, '') end, 'at', m.created_at)
                   from public.chat_messages m where m.topic_id = t.id and m.removed_at is null order by m.id desc limit 1)
      ) order by t.sort, t.name)
      from public.chat_topics t left join public.chat_seen s on s.topic_id = t.id and s.user_id = (select auth.uid())
     where t.archived_at is null and (t.audience = any ((select access from a)::text[])
       or (t.audience = 'group' and (t.group_kind = 'outside' or cardinality((select access from a)) > 0)
           and exists (select 1 from public.chat_members g where g.topic_id = t.id and g.user_id = (select auth.uid()))))), '[]'))
$$;

create or replace function public.chat_push_for(p_id bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare m public.chat_messages; t public.chat_topics;
begin
  update public.chat_messages set pushed_at = now() where id = p_id and pushed_at is null and removed_at is null returning * into m;
  if not found then return null; end if;
  select * into t from public.chat_topics where id = m.topic_id;
  return jsonb_build_object('topic', t.name, 'direct', coalesce(t.group_kind = 'direct', false), 'slug', t.slug, 'name', private.chat_name(m.author_id), 'body', coalesce(nullif(left(m.body, 180), ''), 'Sent a GIF'),
    'devices', (select coalesce(jsonb_agg(jsonb_build_object('endpoint', p.endpoint, 'p256dh', p.p256dh, 'auth', p.auth, 'mentioned', p.user_id = any (m.mentions), 'unread', private.chat_waiting(p.user_id))), '[]')
      from public.chat_push p left join public.chat_seen s on s.topic_id = t.id and s.user_id = p.user_id
     where p.user_id <> m.author_id and not private.chat_blocks_it(p.user_id, m.author_id)
       and (coalesce(s.notify, 'all') = 'all' or (s.notify = 'mentions' and p.user_id = any (m.mentions)))
       and private.chat_in(t.id, t.audience, p.user_id)));
end $$;

-- Searching GIFs: everyone in the chat, also someone who is only in a group
create or replace function public.chat_gif_key() returns text
language sql stable security definer set search_path = '' as $$
  select gif_key from private.chat_settings where cardinality(private.chat_access((select auth.uid()))) > 0
    or exists (select 1 from public.chat_members where user_id = (select auth.uid()))
$$;

-- ---------------------------------------------------------------- Groups
create or replace function public.chat_group_people(p_topic uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.chat_may(p_topic) then raise exception 'You''re not in this group.' using errcode = '42501'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', q.user_id, 'name', q.name, 'avatar', q.avatar_url, 'owner', q.leads, 'outside', q.outside) order by q.leads desc, q.name), '[]')
    from (select g.user_id, private.chat_name(g.user_id) as name, p.avatar_url, private.chat_leads(p_topic, g.user_id) as leads, cardinality(private.chat_access(g.user_id)) = 0 as outside
            from public.chat_members g left join public.user_profiles p on p.id = g.user_id where g.topic_id = p_topic) q);
end $$;

create or replace function private.chat_group_room(p_topic uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if (select count(*) from public.chat_members where topic_id = p_topic) > 300 then
    raise exception 'A group has 300 people at most.' using errcode = '22023';
  end if;
end $$;
revoke all on function private.chat_group_room(uuid) from public, anon, authenticated;

create or replace function public.chat_group_add(p_topic uuid, p_people uuid[]) returns int
language plpgsql security definer set search_path = '' as $$
declare n int; me uuid := auth.uid();
begin
  if not private.chat_may(p_topic) or not exists (select 1 from public.chat_topics where id = p_topic and audience = 'group' and group_kind <> 'direct') then
    raise exception 'You''re not in this group.' using errcode = '42501';
  end if;
  if cardinality(private.chat_access(me)) = 0 then raise exception 'Someone from the community adds people here.' using errcode = '42501'; end if;
  perform 1 from public.chat_topics where id = p_topic for update;
  -- Someone who was taken out comes back only through who looks after the group
  if private.chat_leads(p_topic, me) then delete from public.chat_barred where topic_id = p_topic and user_id = any (p_people); end if;
  insert into public.chat_members (topic_id, user_id, added_by)
    select p_topic, x, me from (select distinct x from unnest((coalesce(p_people, '{}'))[1:100]) x) q
     where private.chat_addable(x) and not private.chat_blocks_it(x, me) and not exists (select 1 from public.chat_barred b where b.topic_id = p_topic and b.user_id = x)
    on conflict do nothing;
  get diagnostics n = row_count;
  perform private.chat_group_room(p_topic);
  if n > 0 then perform private.chat_ping(p_topic, null); end if;
  return n;
end $$;

-- Two more arguments: the old one goes, or a call without them would fit both
drop function if exists public.chat_group_save(uuid, text, text, uuid[]);
create or replace function public.chat_group_save(p_id uuid, p_name text, p_about text default '', p_people uuid[] default '{}', p_kind text default null, p_leads_write boolean default null) returns text
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); r uuid; s text; old public.chat_topics; k text; wide constant text[] := array['private', 'open', 'outside'];
begin
  if coalesce(trim(p_name), '') = '' or length(trim(p_name)) > 60 then raise exception 'Give the group a name of at most 60 characters.' using errcode = '22023'; end if;
  if length(trim(coalesce(p_about, ''))) > 200 then raise exception 'Keep what it''s for under 200 characters.' using errcode = '22023'; end if;
  if p_kind is not null and not p_kind = any (wide) then raise exception 'That isn''t a kind of group.' using errcode = '22023'; end if;
  if p_id is not null then
    select * into old from public.chat_topics where id = p_id and audience = 'group' and group_kind <> 'direct' and archived_at is null for update;
    if not found or not private.chat_may(p_id) or not private.chat_leads(p_id, me) then
      raise exception 'Only the person who looks after this group changes it.' using errcode = '42501';
    end if;
    k := coalesce(p_kind, old.group_kind);
    -- What people wrote for a few never opens to more
    if array_position(wide, k) > array_position(wide, old.group_kind) and exists (select 1 from public.chat_messages where topic_id = p_id and removed_at is null) then
      raise exception 'People already wrote here for a smaller group. Start a new group for more people instead.' using errcode = '22023';
    end if;
    if old.group_kind = 'outside' and k <> 'outside' and exists (select 1 from public.chat_members where topic_id = p_id and cardinality(private.chat_access(user_id)) = 0) then
      raise exception 'People from outside are in this group. Take them out first.' using errcode = '22023';
    end if;
    update public.chat_topics set name = trim(p_name), about = trim(coalesce(p_about, '')), group_kind = k, leads_write = coalesce(p_leads_write, leads_write),
      invite = case when k = old.group_kind then invite end where id = p_id returning slug into s;
    perform private.chat_ping(p_id, null);
    return s;
  end if;
  if cardinality(private.chat_access(me)) = 0 then raise exception 'The chat opens when you join.' using errcode = '42501'; end if;
  if (select count(*) from public.chat_topics where created_by = me and audience = 'group' and group_kind <> 'direct' and created_at > now() - interval '1 day') >= 10 then
    raise exception 'That''s a lot of groups for one day. Try again tomorrow.' using errcode = '54000';
  end if;
  -- The address says nothing about the name
  insert into public.chat_topics (slug, name, about, audience, group_kind, leads_write, created_by)
  values ('g-' || replace(gen_random_uuid()::text, '-', ''), trim(p_name), trim(coalesce(p_about, '')), 'group', coalesce(p_kind, 'private'), coalesce(p_leads_write, false), me) returning id, slug into r, s;
  insert into public.chat_members (topic_id, user_id, owner, added_by) values (r, me, true, me);
  perform public.chat_group_add(r, p_people);
  perform private.chat_ping(r, null);
  return s;
end $$;

-- Someone else looks after the group too, or no longer. Always at least one, and always from the community
create or replace function public.chat_group_lead(p_topic uuid, p_person uuid, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  perform 1 from public.chat_topics where id = p_topic and audience = 'group' and group_kind <> 'direct' for update;
  if not found or not private.chat_may(p_topic) or not private.chat_leads(p_topic, me) then
    raise exception 'Only the person who looks after this group changes it.' using errcode = '42501';
  end if;
  if p_on and cardinality(private.chat_access(p_person)) = 0 then raise exception 'Only someone from the community looks after a group.' using errcode = '22023'; end if;
  -- Whoever looked after it only because nobody else did now does so in name
  update public.chat_members set owner = true where topic_id = p_topic and user_id = me;
  update public.chat_members set owner = p_on where topic_id = p_topic and user_id = p_person;
  if not exists (select 1 from public.chat_members where topic_id = p_topic and owner) then raise exception 'Someone has to look after the group.' using errcode = '22023'; end if;
  perform private.chat_ping(p_topic, null);
end $$;

create or replace function public.chat_group_remove(p_topic uuid, p_person uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); t public.chat_topics;
begin
  select * into t from public.chat_topics where id = p_topic and audience = 'group' for update;
  if not found or not private.chat_may(p_topic) or not (p_person = me or (t.group_kind <> 'direct' and private.chat_leads(p_topic, me))) then
    raise exception 'Only the person who looks after this group takes people out.' using errcode = '42501';
  end if;
  delete from public.chat_members where topic_id = p_topic and user_id = p_person;
  if found and (p_person <> me or t.group_kind = 'direct') then
    insert into public.chat_barred (topic_id, user_id) values (p_topic, p_person) on conflict do nothing;
    update public.chat_topics set invite = replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '') where id = p_topic and invite is not null;
  end if;
  delete from public.chat_seen where topic_id = p_topic and user_id = p_person;
  update public.chat_topics set archived_at = now() where id = p_topic and not exists (select 1 from public.chat_members where topic_id = p_topic);
  perform private.chat_ping(p_topic, null);
end $$;
create or replace function public.chat_group_close(p_topic uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.chat_topics set archived_at = now(), invite = null
   where id = p_topic and audience = 'group' and group_kind <> 'direct' and archived_at is null and private.chat_may(p_topic) and private.chat_leads(p_topic, auth.uid());
  if not found then raise exception 'Only the person who looks after this group closes it.' using errcode = '42501'; end if;
  perform private.chat_ping(p_topic, null);
end $$;

-- ---------------------------------------------------------------- Open groups
create or replace function public.chat_open_groups() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'about', t.about,
      'people', (select count(*) from public.chat_members g where g.topic_id = t.id)) order by t.name), '[]') from private.chat_open_for((select auth.uid())) t
$$;
create or replace function public.chat_group_enter(p_topic uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare s text;
begin
  select slug into s from private.chat_open_for(auth.uid()) where id = p_topic;
  if s is null then raise exception 'This group isn''t open to you.' using errcode = '42501'; end if;
  perform 1 from public.chat_topics where id = p_topic for update;
  insert into public.chat_members (topic_id, user_id, added_by) values (p_topic, auth.uid(), auth.uid()) on conflict do nothing;
  perform private.chat_group_room(p_topic);
  perform private.chat_ping(p_topic, null);
  return s;
end $$;

-- ---------------------------------------------------------------- A group's link
-- For who looks after an open group or one with people from outside. p_do: 'look', 'new' (the one before stops working) or 'off'
create or replace function public.chat_invite(p_topic uuid, p_do text default 'look') returns text
language plpgsql security definer set search_path = '' as $$
declare r text;
begin
  if not private.chat_may(p_topic) or not private.chat_leads(p_topic, auth.uid())
     or not exists (select 1 from public.chat_topics where id = p_topic and group_kind in ('open', 'outside')) then
    raise exception 'Only the person who looks after this group has its link.' using errcode = '42501';
  end if;
  if p_do in ('new', 'off') then
    update public.chat_topics set invite = case when p_do = 'new' then replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '') end where id = p_topic;
  end if;
  select invite into r from public.chat_topics where id = p_topic;
  return r;
end $$;
-- What the link's page says before someone goes in, also to a visitor: the group's name and what it's for, never who is in it
create or replace function public.chat_invite_look(p_invite text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('name', t.name, 'about', t.about, 'outside', t.group_kind = 'outside',
      'slug', case when private.chat_in(t.id, 'group', (select auth.uid())) then t.slug end,
      'may', t.group_kind = 'outside' or cardinality(private.chat_access((select auth.uid()))) > 0)
    from public.chat_topics t where t.invite = p_invite and length(p_invite) = 64 and t.group_kind in ('open', 'outside') and t.archived_at is null
$$;
create or replace function public.chat_invite_enter(p_invite text) returns text
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); t public.chat_topics;
begin
  if me is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  select * into t from public.chat_topics where invite = p_invite and length(p_invite) = 64 and group_kind in ('open', 'outside') and archived_at is null for update;
  if not found or exists (select 1 from public.chat_barred where topic_id = t.id and user_id = me) then
    raise exception 'This link doesn''t work any more. Ask for a new one.' using errcode = '42501';
  end if;
  if t.group_kind = 'open' and cardinality(private.chat_access(me)) = 0 then raise exception 'This group is for the community. Join first.' using errcode = '42501'; end if;
  insert into public.chat_members (topic_id, user_id, added_by) values (t.id, me, me) on conflict do nothing;
  if found then
    perform private.chat_group_room(t.id);
    perform private.chat_ping(t.id, null);
  end if;
  return t.slug;
end $$;

-- ---------------------------------------------------------------- Two people
-- The chat with one other person, made the first time. Someone who left it isn't brought back by the other
create or replace function public.chat_direct(p_person uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); k text; t public.chat_topics;
begin
  if cardinality(private.chat_access(me)) = 0 then raise exception 'The chat opens when you join.' using errcode = '42501'; end if;
  if p_person is null or p_person = me then raise exception 'Choose someone.' using errcode = '22023'; end if;
  k := least(me::text, p_person::text) || ' ' || greatest(me::text, p_person::text);
  select * into t from public.chat_topics where direct_key = k for update;
  if found and (select count(*) from public.chat_members where topic_id = t.id) = 2 then return t.slug; end if;
  if not private.chat_addable(p_person) or private.chat_blocks_it(me, p_person) or private.chat_blocks_it(p_person, me) then raise exception 'You can''t write to this person here.' using errcode = '42501'; end if;
  if t.id is null then
    if (select count(*) from public.chat_topics where created_by = me and group_kind = 'direct' and created_at > now() - interval '1 day') >= 30 then
      raise exception 'That''s a lot of new chats for one day. Try again tomorrow.' using errcode = '54000';
    end if;
    insert into public.chat_topics (slug, name, audience, group_kind, direct_key, created_by)
    values ('g-' || replace(gen_random_uuid()::text, '-', ''), 'Between two people', 'group', 'direct', k, me) on conflict do nothing returning * into t;
    if t.id is null then select * into t from public.chat_topics where direct_key = k; end if;
  end if;
  if exists (select 1 from public.chat_barred where topic_id = t.id and user_id = p_person) then
    raise exception 'They left this chat.' using errcode = '42501';
  end if;
  delete from public.chat_barred where topic_id = t.id and user_id = me;
  update public.chat_topics set archived_at = null where id = t.id;
  insert into public.chat_members (topic_id, user_id, owner, added_by) values (t.id, me, false, me), (t.id, p_person, false, me) on conflict do nothing;
  perform private.chat_ping(t.id, null);
  return t.slug;
end $$;

-- WhatsApp's list of someone's topics: a chat between two people stays in the portal
do $$ begin
  if to_regprocedure('private.hub_chat_topics()') is not null then
    execute $f$create or replace function private.hub_chat_topics() returns table(id uuid, name text, about text, own_group boolean, people bigint) language sql stable security definer set search_path = '' as $q$
      select t.id, t.name, t.about, t.audience = 'group', case when t.audience = 'group' then (select count(*) from public.chat_members g where g.topic_id = t.id) end
        from public.chat_topics t where t.archived_at is null and t.group_kind is distinct from 'direct' and private.chat_may(t.id) order by t.audience = 'group', t.sort, t.name
    $q$ $f$;
  end if;
end $$;

do $$ declare f text; begin
  foreach f in array array['chat_home()', 'chat_gif_key()', 'chat_group_people(uuid)', 'chat_group_add(uuid, uuid[])', 'chat_group_save(uuid, text, text, uuid[], text, boolean)',
    'chat_group_lead(uuid, uuid, boolean)', 'chat_group_remove(uuid, uuid)', 'chat_group_close(uuid)', 'chat_open_groups()', 'chat_group_enter(uuid)',
    'chat_invite(uuid, text)', 'chat_invite_enter(text)', 'chat_direct(uuid)', 'chat_block(uuid, boolean)', 'chat_blocked()', 'chat_reported()', 'chat_inbox_around(bigint)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
  revoke all on function public.chat_invite_look(text) from public;
  grant execute on function public.chat_invite_look(text) to anon, authenticated;
  revoke all on function public.chat_push_for(bigint) from public, anon, authenticated;
  grant execute on function public.chat_push_for(bigint) to service_role;
end $$;
notify pgrst, 'reload schema';
