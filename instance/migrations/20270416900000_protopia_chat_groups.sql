-- The community chat, third round (Roux, 29 Dec 2026): people start their own groups.
-- Run after 20270412900000_protopia_chat_2.sql. Safe to run again. The code before this change keeps working with it.
--
-- A group is a topic with the audience 'group': only the people in chat_members read and write in it. Admins too see only the
-- groups they're in, and besides those a message someone in a group reported, which they may remove. The portal never reads one.
-- Anyone in the chat starts one; anyone in it adds people, who then see all of it. The one who started it changes the name,
-- takes people out and closes it; when they leave, the one who's been in it longest takes over.

alter table public.chat_topics drop constraint if exists chat_topics_audience_check;
alter table public.chat_topics add constraint chat_topics_audience_check check (audience in ('community', 'arriving', 'here', 'team', 'group'));
alter table public.chat_topics drop constraint if exists chat_topics_group_unread;
alter table public.chat_topics add constraint chat_topics_group_unread check (audience <> 'group' or not portal_reads);

create table if not exists public.chat_members (
  topic_id uuid not null references public.chat_topics(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  owner boolean not null default false,
  added_by uuid references auth.users(id) on delete set null,
  joined_at timestamptz not null default clock_timestamp(),
  primary key (topic_id, user_id)
);
create index if not exists chat_members_user on public.chat_members (user_id);
alter table public.chat_members enable row level security;
revoke all on public.chat_members from anon, authenticated;

-- ---------------------------------------------------------------- Who may be where
-- Is this person in this topic? A group also asks that they're still in the chat at all (joined, or with a stay)
create or replace function private.chat_in(p_topic uuid, p_audience text, p uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select case when p_audience = 'group'
    then exists (select 1 from public.chat_members g where g.topic_id = p_topic and g.user_id = p) and cardinality(private.chat_access(p)) > 0
    else p_audience = any (private.chat_access(p)) end
$$;
-- Who looks after a group: who started it or, when they've left, who's been in it longest
create or replace function private.chat_owner(p_topic uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select user_id from public.chat_members where topic_id = p_topic order by owner desc, joined_at, user_id limit 1
$$;
-- People someone may put in a group: in the chat, and shown to members
create or replace function private.chat_addable(p uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.user_profiles u where u.id = p and u.approved and u.show_to_members) and cardinality(private.chat_access(p)) > 0
$$;
revoke all on function private.chat_in(uuid, text, uuid), private.chat_owner(uuid), private.chat_addable(uuid) from public, anon, authenticated;

create or replace function private.chat_may(p_topic uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.chat_topics t where t.id = p_topic and t.archived_at is null
                   and private.chat_in(t.id, t.audience, (select auth.uid())))
$$;
revoke all on function private.chat_may(uuid) from public, anon, authenticated;

create or replace function public.chat_home() returns jsonb
language sql stable security definer set search_path = '' as $$
  with a as (select private.chat_access((select auth.uid())) as access)
  select jsonb_build_object(
    'me', (select auth.uid()), 'admin', public.is_admin(), 'access', to_jsonb((select access from a)),
    'topics', coalesce((select jsonb_agg(jsonb_build_object(
        'id', t.id, 'slug', t.slug, 'name', t.name, 'about', t.about, 'audience', t.audience, 'portalReads', t.portal_reads, 'sort', t.sort,
        'people', case when t.audience = 'group' then (select count(*) from public.chat_members g where g.topic_id = t.id) end,
        'owner', t.audience = 'group' and private.chat_owner(t.id) = (select auth.uid()),
        'notify', coalesce(s.notify, 'all'), 'seen', coalesce(s.last_id, 0),
        'unread', (select count(*) from (select 1 from public.chat_messages m where m.topic_id = t.id and m.removed_at is null and m.author_id <> (select auth.uid())
                     and m.id > coalesce(s.last_id, 0) and (s.last_id is not null or m.created_at > now() - interval '7 days') limit 100) q),
        'mentions', (select count(*) from public.chat_messages m where m.topic_id = t.id and m.removed_at is null and m.author_id <> (select auth.uid())
                     and m.id > coalesce(s.last_id, 0) and (select auth.uid()) = any (m.mentions)),
        'last', (select jsonb_build_object('id', m.id, 'name', private.chat_name(m.author_id), 'mine', m.author_id = (select auth.uid()), 'body', coalesce(nullif(left(m.body, 120), ''), case when m.gif is not null then 'GIF' end, ''), 'at', m.created_at)
                   from public.chat_messages m where m.topic_id = t.id and m.removed_at is null order by m.id desc limit 1)
      ) order by t.sort, t.name)
      from public.chat_topics t left join public.chat_seen s on s.topic_id = t.id and s.user_id = (select auth.uid())
     where t.archived_at is null and (t.audience = any ((select access from a)::text[])
       or (t.audience = 'group' and cardinality((select access from a)) > 0
           and exists (select 1 from public.chat_members g where g.topic_id = t.id and g.user_id = (select auth.uid()))))), '[]'))
$$;

create or replace function public.chat_people(p_topic uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare a text;
begin
  if not private.chat_may(p_topic) then raise exception 'You''re not in this topic.' using errcode = '42501'; end if;
  select audience into a from public.chat_topics where id = p_topic;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', private.chat_name(p.id), 'avatar', p.avatar_url) order by private.chat_name(p.id)), '[]')
    from public.user_profiles p
   where p.id <> (select auth.uid())
     and (exists (select 1 from public.chat_messages m where m.topic_id = p_topic and m.author_id = p.id) or a = 'group' or (p.approved and p.show_to_members))
     and private.chat_in(p_topic, a, p.id));
end $$;

create or replace function public.chat_post(p_topic uuid, p_body text, p_ref uuid, p_reply bigint default null, p_mentions uuid[] default '{}', p_gif jsonb default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); a text; m public.chat_messages; b text := trim(coalesce(p_body, '')); g jsonb;
begin
  if not private.chat_may(p_topic) then raise exception 'You''re not in this topic.' using errcode = '42501'; end if;
  if p_gif is not null then
    g := private.chat_gif(p_gif);
    if g is null then raise exception 'That GIF can''t be shown here.' using errcode = '22023'; end if;
  end if;
  if b = '' and g is null then raise exception 'Write something first.' using errcode = '22023'; end if;
  if length(b) > 4000 then raise exception 'That''s too long for one message (4,000 characters at most).' using errcode = '22023'; end if;
  select * into m from public.chat_messages where author_id = me and client_ref = p_ref;
  if found then return private.chat_row(m); end if;
  if (select count(*) from public.chat_messages where author_id = me and created_at > now() - interval '1 minute') >= 20 then
    raise exception 'That''s a lot of messages at once. Try again in a minute.' using errcode = '54000';
  end if;
  select audience into a from public.chat_topics where id = p_topic;
  insert into public.chat_messages (topic_id, author_id, body, client_ref, gif, reply_to, mentions)
  values (p_topic, me, b, p_ref, g,
    (select id from public.chat_messages where id = p_reply and topic_id = p_topic),
    -- Only people who can read it
    (select coalesce(array_agg(x), '{}') from (select distinct x from unnest((coalesce(p_mentions, '{}'))[1:20]) x where x <> me and private.chat_in(p_topic, a, x)) q))
  returning * into m;
  insert into public.chat_seen (topic_id, user_id, last_id) values (p_topic, me, m.id)
    on conflict (topic_id, user_id) do update set last_id = greatest(public.chat_seen.last_id, excluded.last_id);
  perform private.chat_ping(p_topic, m.id);
  return private.chat_row(m);
end $$;

-- Your own message; any of them for an admin in the topic, and in a group they're not in only one that was reported
create or replace function public.chat_remove(p_id bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare m public.chat_messages;
begin
  update public.chat_messages set body = '', gif = null, mentions = '{}', removed_at = now(), removed_by = auth.uid()
   where id = p_id and removed_at is null and ((private.chat_may(topic_id) and (author_id = auth.uid() or public.is_admin()))
     or (public.is_admin() and exists (select 1 from public.chat_reports r where r.message_id = p_id))) returning * into m;
  if not found then raise exception 'You can only remove your own messages.' using errcode = '42501'; end if;
  delete from public.chat_reactions where message_id = p_id;
  delete from public.chat_reports where message_id = p_id;
  perform private.chat_ping(m.topic_id, m.id);
  return private.chat_row(m);
end $$;

create or replace function public.chat_reported() returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when public.is_admin() then (
    select coalesce(jsonb_agg(private.chat_row(m) || jsonb_build_object('topicName', (select t.name from public.chat_topics t where t.id = m.topic_id)) order by m.id desc), '[]') from public.chat_messages m
     where m.removed_at is null and exists (select 1 from public.chat_reports r where r.message_id = m.id)) else '[]'::jsonb end
$$;

create or replace function public.chat_push_for(p_id bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare m public.chat_messages; t public.chat_topics;
begin
  update public.chat_messages set pushed_at = now() where id = p_id and pushed_at is null and removed_at is null returning * into m;
  if not found then return null; end if;
  select * into t from public.chat_topics where id = m.topic_id;
  return jsonb_build_object('topic', t.name, 'slug', t.slug, 'name', private.chat_name(m.author_id), 'body', coalesce(nullif(left(m.body, 180), ''), 'Sent a GIF'),
    'devices', (select coalesce(jsonb_agg(jsonb_build_object('endpoint', p.endpoint, 'p256dh', p.p256dh, 'auth', p.auth, 'mentioned', p.user_id = any (m.mentions))), '[]')
      from public.chat_push p left join public.chat_seen s on s.topic_id = t.id and s.user_id = p.user_id
     where p.user_id <> m.author_id
       and (coalesce(s.notify, 'all') = 'all' or (s.notify = 'mentions' and p.user_id = any (m.mentions)))
       and private.chat_in(t.id, t.audience, p.user_id)));
end $$;

create or replace function public.chat_for_portal() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('topic', t.id, 'name', t.name, 'up_to', q.up_to, 'messages', q.messages)), '[]')
    from public.chat_topics t cross join lateral (
      select max(id) up_to, jsonb_agg(body order by id) messages from (
        select m.id, m.body from public.chat_messages m
         where m.topic_id = t.id and m.id > t.read_up_to and m.removed_at is null and m.body <> '' and m.created_at >= t.reads_since
         order by m.id limit 200) x) q
   where t.portal_reads and t.archived_at is null and t.audience not in ('team', 'group') and q.up_to is not null
$$;

create or replace function public.chat_topic_save(p_id uuid, p_name text, p_about text, p_audience text, p_reads boolean, p_archived boolean default false) returns uuid
language plpgsql security definer set search_path = '' as $$
declare s text; base text; n int := 1; r uuid; old public.chat_topics; top bigint;
begin
  if not public.is_admin() then raise exception 'Only admins change topics.' using errcode = '42501'; end if;
  if p_audience = 'group' or exists (select 1 from public.chat_topics where id = p_id and audience = 'group') then
    raise exception 'A group is changed by the people in it.' using errcode = '42501';
  end if;
  if p_id is null then
    base := coalesce(nullif(trim(both '-' from left(regexp_replace(lower(p_name), '[^a-z0-9]+', '-', 'g'), 50)), ''), 'topic');
    s := base;
    while exists (select 1 from public.chat_topics where slug = s) loop n := n + 1; s := base || '-' || n; end loop;
    insert into public.chat_topics (slug, name, about, audience, portal_reads, reads_since, sort, created_by)
    values (s, trim(p_name), trim(coalesce(p_about, '')), p_audience, coalesce(p_reads, false), case when p_reads then now() end,
      (select coalesce(max(sort), 0) + 10 from public.chat_topics where audience <> 'group'), auth.uid()) returning id into r;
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

-- ---------------------------------------------------------------- Groups
-- Who you can put in a group
create or replace function public.chat_findable() returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when cardinality(private.chat_access((select auth.uid()))) = 0 then '[]'::jsonb else (
    select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', private.chat_name(p.id), 'avatar', p.avatar_url) order by private.chat_name(p.id)), '[]')
      from public.user_profiles p where p.id <> (select auth.uid()) and private.chat_addable(p.id)) end
$$;
create or replace function public.chat_group_people(p_topic uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.chat_may(p_topic) then raise exception 'You''re not in this group.' using errcode = '42501'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', g.user_id, 'name', private.chat_name(g.user_id), 'avatar', p.avatar_url, 'owner', g.user_id = private.chat_owner(p_topic))
      order by g.user_id = private.chat_owner(p_topic) desc, private.chat_name(g.user_id)), '[]')
    from public.chat_members g left join public.user_profiles p on p.id = g.user_id where g.topic_id = p_topic);
end $$;
-- Puts people in; those who can't be are left out. Returns how many are new
create or replace function public.chat_group_add(p_topic uuid, p_people uuid[]) returns int
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if not private.chat_may(p_topic) or not exists (select 1 from public.chat_topics where id = p_topic and audience = 'group') then
    raise exception 'You''re not in this group.' using errcode = '42501';
  end if;
  perform 1 from public.chat_topics where id = p_topic for update;
  insert into public.chat_members (topic_id, user_id, added_by)
    select p_topic, x, auth.uid() from (select distinct x from unnest((coalesce(p_people, '{}'))[1:100]) x) q where private.chat_addable(x)
    on conflict do nothing;
  get diagnostics n = row_count;
  if (select count(*) from public.chat_members where topic_id = p_topic) > 100 then
    raise exception 'A group has 100 people at most.' using errcode = '22023';
  end if;
  if n > 0 then perform private.chat_ping(p_topic, null); end if;
  return n;
end $$;
-- A new group with these people or, with p_id, another name for one you look after. Returns its address
create or replace function public.chat_group_save(p_id uuid, p_name text, p_about text default '', p_people uuid[] default '{}') returns text
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); r uuid; s text;
begin
  if cardinality(private.chat_access(me)) = 0 then raise exception 'The chat opens when you join.' using errcode = '42501'; end if;
  if coalesce(trim(p_name), '') = '' or length(trim(p_name)) > 60 then raise exception 'Give the group a name of at most 60 characters.' using errcode = '22023'; end if;
  if length(trim(coalesce(p_about, ''))) > 200 then raise exception 'Keep what it''s for under 200 characters.' using errcode = '22023'; end if;
  if p_id is not null then
    update public.chat_topics set name = trim(p_name), about = trim(coalesce(p_about, ''))
     where id = p_id and audience = 'group' and archived_at is null and private.chat_may(p_id) and private.chat_owner(p_id) = me returning slug into s;
    if s is null then raise exception 'Only the person who looks after this group changes it.' using errcode = '42501'; end if;
    perform private.chat_ping(p_id, null);
    return s;
  end if;
  if (select count(*) from public.chat_topics where created_by = me and audience = 'group' and created_at > now() - interval '1 day') >= 10 then
    raise exception 'That''s a lot of groups for one day. Try again tomorrow.' using errcode = '54000';
  end if;
  -- The address says nothing about the name
  insert into public.chat_topics (slug, name, about, audience, created_by)
  values ('g-' || replace(gen_random_uuid()::text, '-', ''), trim(p_name), trim(coalesce(p_about, '')), 'group', me) returning id, slug into r, s;
  insert into public.chat_members (topic_id, user_id, owner, added_by) values (r, me, true, me);
  perform public.chat_group_add(r, p_people);
  perform private.chat_ping(r, null);
  return s;
end $$;
-- Leave (yourself), or take someone out of a group you look after. The last one out closes it
create or replace function public.chat_group_remove(p_topic uuid, p_person uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if not private.chat_may(p_topic) or not exists (select 1 from public.chat_topics where id = p_topic and audience = 'group')
     or not (p_person = me or private.chat_owner(p_topic) = me) then
    raise exception 'Only the person who looks after this group takes people out.' using errcode = '42501';
  end if;
  perform 1 from public.chat_topics where id = p_topic for update;
  delete from public.chat_members where topic_id = p_topic and user_id = p_person;
  delete from public.chat_seen where topic_id = p_topic and user_id = p_person;
  update public.chat_topics set archived_at = now() where id = p_topic and not exists (select 1 from public.chat_members where topic_id = p_topic);
  perform private.chat_ping(p_topic, null);
end $$;
create or replace function public.chat_group_close(p_topic uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.chat_topics set archived_at = now()
   where id = p_topic and audience = 'group' and archived_at is null and private.chat_may(p_topic) and private.chat_owner(p_topic) = auth.uid();
  if not found then raise exception 'Only the person who looks after this group closes it.' using errcode = '42501'; end if;
  perform private.chat_ping(p_topic, null);
end $$;

do $$ declare f text; begin
  foreach f in array array['chat_home()', 'chat_people(uuid)', 'chat_post(uuid, text, uuid, bigint, uuid[], jsonb)', 'chat_remove(bigint)', 'chat_reported()',
    'chat_topic_save(uuid, text, text, text, boolean, boolean)', 'chat_findable()', 'chat_group_people(uuid)', 'chat_group_add(uuid, uuid[])',
    'chat_group_save(uuid, text, text, uuid[])', 'chat_group_remove(uuid, uuid)', 'chat_group_close(uuid)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
  foreach f in array array['chat_push_for(bigint)', 'chat_for_portal()'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
end $$;
notify pgrst, 'reload schema';
