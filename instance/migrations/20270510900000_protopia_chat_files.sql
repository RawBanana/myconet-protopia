-- The community chat, sixth round (Roux, 31 Dec 2026): photos and voice notes.
-- Run after 20270504900000_protopia_chat_group_kinds.sql. Safe to run again. The code before this change keeps working with it.
--
-- A file lies in the private bucket `chat`, which only the server opens. Who may see one is asked here each time
-- (chat_file_open): who is in the conversation, and admins when someone reported it. chat_messages.file says what it is
-- (a photo's size, a voice note's length), never where it lies; that is in chat_files. The server registers a file first
-- (chat_file_start checks the person may write there), puts it in the bucket, then posts the message.
-- A removed message's file can't be opened from that moment, and the server deletes it (chat_files_sweep), as it does with
-- files whose message never came. Nothing else is ever deleted: admins hear when the files fill up (chat_files_full), and
-- once they're full no new ones are taken, while messages go on.
begin;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('chat', 'chat', false, 4194304, array['image/jpeg', 'audio/mp4', 'audio/webm', 'audio/ogg'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create table if not exists public.chat_files (
  id uuid primary key default gen_random_uuid(),
  topic_id uuid references public.chat_topics(id) on delete set null,
  owner_id uuid references auth.users(id) on delete set null,
  -- Empty until the message is there, and again once it's gone
  message_id bigint references public.chat_messages(id) on delete set null,
  path text not null unique,
  type text not null,
  bytes int not null check (bytes between 1 and 4194304),
  -- What the message says about it
  about jsonb not null,
  created_at timestamptz not null default now(),
  -- Closed to everyone; the server still has to delete it from the bucket
  dropped_at timestamptz
);
create unique index if not exists chat_files_message on public.chat_files (message_id) where message_id is not null;
create index if not exists chat_files_owner on public.chat_files (owner_id, created_at desc);
create index if not exists chat_files_topic on public.chat_files (topic_id);
alter table public.chat_files enable row level security;
revoke all on public.chat_files from anon, authenticated;
alter table public.chat_messages add column if not exists file jsonb;

-- ---------------------------------------------------------------- What a message shows
create or replace function private.chat_file_of(m public.chat_messages) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when m.file is not null then m.file || jsonb_build_object('gone', not exists (select 1 from public.chat_files f where f.message_id = m.id and f.dropped_at is null)) end
$$;
-- A message in one line, for lists and quotes
create or replace function private.chat_words(m public.chat_messages, p_most int) returns text
language sql immutable set search_path = '' as $$
  select coalesce(nullif(left(m.body, p_most), ''), case when m.gif is not null then 'GIF' when m.file->>'kind' = 'photo' then 'Photo' when m.file->>'kind' = 'voice' then 'Voice note' end, '')
$$;
revoke all on function private.chat_file_of(public.chat_messages), private.chat_words(public.chat_messages, int) from public, anon, authenticated;

-- ---------------------------------------------------------------- Room
-- How much all files together may take
create or replace function private.chat_files_most() returns bigint language sql immutable set search_path = '' as $$ select 314572800::bigint $$;
create or replace function private.chat_files_used() returns bigint
language sql stable security definer set search_path = '' as $$
  select coalesce(sum(bytes), 0)::bigint from public.chat_files where dropped_at is null
$$;
revoke all on function private.chat_files_most(), private.chat_files_used() from public, anon, authenticated;
-- For admins, how full it is in percent, from 80 on; null for anyone else and before that
create or replace function public.chat_files_full() returns int
language sql stable security definer set search_path = '' as $$
  select case when p >= 80 then least(p, 100) end from (select case when public.is_admin() then floor(private.chat_files_used() * 100 / private.chat_files_most())::int end as p) q
$$;

create or replace function private.chat_row(m public.chat_messages) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', m.id, 'topic', m.topic_id, 'author', m.author_id, 'name', private.chat_name(m.author_id),
    'avatar', (select avatar_url from public.user_profiles where id = m.author_id),
    'body', case when h.hid then '' else m.body end, 'gif', case when not h.hid then m.gif end, 'file', case when not h.hid then private.chat_file_of(m) end, 'blocked', h.hid, 'at', m.created_at, 'edited', m.edited_at is not null, 'removed', m.removed_at is not null, 'ref', m.client_ref,
    'reply', (select jsonb_build_object('id', r.id, 'name', private.chat_name(r.author_id), 'body', case when private.chat_blocks_it((select auth.uid()), r.author_id) then '' else private.chat_words(r, 160) end, 'removed', r.removed_at is not null)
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
    select coalesce(jsonb_agg(private.chat_row(m) || jsonb_build_object('body', m.body, 'gif', m.gif, 'file', private.chat_file_of(m), 'blocked', false, 'topicName', (select t.name from public.chat_topics t where t.id = m.topic_id)) order by m.id desc), '[]') from public.chat_messages m
     where m.removed_at is null and exists (select 1 from public.chat_reports r where r.message_id = m.id)) else '[]'::jsonb end
$$;
create or replace function public.chat_inbox_around(p_id bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare m public.chat_messages;
begin
  if not public.is_admin() then raise exception 'Only admins do this.' using errcode = '42501'; end if;
  select x.* into m from public.chat_messages x join public.chat_important i on i.message_id = x.id where x.id = p_id;
  if not found or not private.chat_important_may(m) then return '[]'; end if;
  return (select coalesce(jsonb_agg(private.chat_row(c) || jsonb_build_object('body', c.body, 'gif', c.gif, 'file', private.chat_file_of(c), 'blocked', false) order by c.id), '[]') from public.chat_messages c where c.id in (
    (select a.id from public.chat_messages a where a.topic_id = m.topic_id and a.id < m.id and a.removed_at is null order by a.id desc limit 3)
    union (select a.id from public.chat_messages a where a.topic_id = m.topic_id and a.id >= m.id and a.removed_at is null order by a.id limit 12)
    union (select a.id from public.chat_messages a where a.reply_to = m.id and a.removed_at is null order by a.id desc limit 20)));
end $$;

create or replace function public.chat_home() returns jsonb
language sql stable security definer set search_path = '' as $$
  with a as (select private.chat_access((select auth.uid())) as access)
  select jsonb_build_object(
    'me', (select auth.uid()), 'admin', public.is_admin(), 'filesFull', public.chat_files_full(), 'access', to_jsonb((select access from a)),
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
        'last', (select jsonb_build_object('id', m.id, 'name', private.chat_name(m.author_id), 'mine', m.author_id = (select auth.uid()), 'body', case when private.chat_blocks_it((select auth.uid()), m.author_id) then '' else private.chat_words(m, 120) end, 'at', m.created_at)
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
  return jsonb_build_object('topic', t.name, 'direct', coalesce(t.group_kind = 'direct', false), 'slug', t.slug, 'name', private.chat_name(m.author_id), 'body', coalesce(nullif(left(m.body, 180), ''), case m.file->>'kind' when 'photo' then 'Sent a photo' when 'voice' then 'Sent a voice note' else 'Sent a GIF' end),
    'devices', (select coalesce(jsonb_agg(jsonb_build_object('endpoint', p.endpoint, 'p256dh', p.p256dh, 'auth', p.auth, 'mentioned', p.user_id = any (m.mentions), 'unread', private.chat_waiting(p.user_id))), '[]')
      from public.chat_push p left join public.chat_seen s on s.topic_id = t.id and s.user_id = p.user_id
     where p.user_id <> m.author_id and not private.chat_blocks_it(p.user_id, m.author_id)
       and (coalesce(s.notify, 'all') = 'all' or (s.notify = 'mentions' and p.user_id = any (m.mentions)))
       and private.chat_in(t.id, t.audience, p.user_id)));
end $$;

-- ---------------------------------------------------------------- Sending one
-- Before the file is stored: may this person write here, and is there room. Returns where it goes, or the message when an
-- earlier try did arrive. p_wave: how loud a voice note is along the way, a digit for each bar
create or replace function public.chat_file_start(p_topic uuid, p_ref uuid, p_type text, p_bytes int, p_w int default null, p_h int default null, p_secs int default null, p_wave text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); f public.chat_files; m public.chat_messages; i uuid := gen_random_uuid(); a jsonb;
  ending text := case p_type when 'image/jpeg' then 'jpg' when 'audio/mp4' then 'm4a' when 'audio/webm' then 'webm' when 'audio/ogg' then 'ogg' end;
begin
  if not private.chat_may(p_topic) then raise exception 'You''re not in this topic.' using errcode = '42501'; end if;
  select * into m from public.chat_messages where author_id = me and client_ref = p_ref;
  if found then return jsonb_build_object('message', private.chat_row(m)); end if;
  if exists (select 1 from public.chat_topics where id = p_topic and leads_write) and not private.chat_leads(p_topic, me) then
    raise exception 'Only the people who look after this group write here.' using errcode = '42501';
  end if;
  if ending is null then raise exception 'Only photos and voice notes can be sent here.' using errcode = '22023'; end if;
  if p_bytes is null or p_bytes not between 1 and 4194304 then raise exception 'That''s too big to send here.' using errcode = '22023'; end if;
  if ending = 'jpg' then
    if coalesce(p_w, 0) not between 1 and 4000 or coalesce(p_h, 0) not between 1 and 4000 then raise exception 'That photo can''t be shown here.' using errcode = '22023'; end if;
    a := jsonb_build_object('kind', 'photo', 'w', p_w, 'h', p_h);
  else
    if coalesce(p_secs, 0) not between 1 and 330 or coalesce(p_wave, '') !~ '^[0-9]{0,60}$' then raise exception 'A voice note has five minutes at most.' using errcode = '22023'; end if;
    a := jsonb_build_object('kind', 'voice', 'secs', p_secs, 'wave', coalesce(p_wave, ''));
  end if;
  if (select count(*) from public.chat_files where owner_id = me and created_at > now() - interval '1 day') >= 80 then
    raise exception 'That''s a lot of photos and voice notes for one day. Try again tomorrow.' using errcode = '54000';
  end if;
  if private.chat_files_used() + p_bytes > private.chat_files_most() then
    raise exception 'There''s no room for new photos and voice notes right now. You can still write.' using errcode = '53100';
  end if;
  insert into public.chat_files (id, topic_id, owner_id, path, type, bytes, about) values (i, p_topic, me, p_topic || '/' || i || '.' || ending, p_type, p_bytes, a) returning * into f;
  return jsonb_build_object('id', f.id, 'path', f.path);
end $$;

-- One more argument: the old one goes, or a call without it would fit both
drop function if exists public.chat_post(uuid, text, uuid, bigint, uuid[], jsonb);
create or replace function public.chat_post(p_topic uuid, p_body text, p_ref uuid, p_reply bigint default null, p_mentions uuid[] default '{}', p_gif jsonb default null, p_file uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); a text; m public.chat_messages; b text := trim(coalesce(p_body, '')); g jsonb; f public.chat_files;
begin
  if not private.chat_may(p_topic) then raise exception 'You''re not in this topic.' using errcode = '42501'; end if;
  if p_gif is not null then
    g := private.chat_gif(p_gif);
    if g is null then raise exception 'That GIF can''t be shown here.' using errcode = '22023'; end if;
  end if;
  if b = '' and g is null and p_file is null then raise exception 'Write something first.' using errcode = '22023'; end if;
  if length(b) > 4000 then raise exception 'That''s too long for one message (4,000 characters at most).' using errcode = '22023'; end if;
  select * into m from public.chat_messages where author_id = me and client_ref = p_ref;
  if found then return private.chat_row(m); end if;
  if (select count(*) from public.chat_messages where author_id = me and created_at > now() - interval '1 minute') >= 20 then
    raise exception 'That''s a lot of messages at once. Try again in a minute.' using errcode = '54000';
  end if;
  if p_file is not null then
    select * into f from public.chat_files where id = p_file and owner_id = me and topic_id = p_topic and message_id is null and dropped_at is null for update;
    if not found then raise exception 'That file didn''t arrive. Send it again.' using errcode = '22023'; end if;
    g := null;
  end if;
  select audience into a from public.chat_topics where id = p_topic;
  insert into public.chat_messages (topic_id, author_id, body, client_ref, gif, file, reply_to, mentions)
  values (p_topic, me, b, p_ref, g, case when p_file is not null then f.about end,
    (select id from public.chat_messages where id = p_reply and topic_id = p_topic),
    -- Only people who can read it
    (select coalesce(array_agg(x), '{}') from (select distinct x from unnest((coalesce(p_mentions, '{}'))[1:20]) x where x <> me and private.chat_in(p_topic, a, x)) q))
  returning * into m;
  if p_file is not null then update public.chat_files set message_id = m.id where id = f.id; end if;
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
  update public.chat_messages set body = '', gif = null, file = null, mentions = '{}', removed_at = now(), removed_by = auth.uid()
   where id = p_id and removed_at is null and ((private.chat_may(topic_id) and (author_id = auth.uid() or public.is_admin()))
     or (public.is_admin() and exists (select 1 from public.chat_reports r where r.message_id = p_id))) returning * into m;
  if not found then raise exception 'You can only remove your own messages.' using errcode = '42501'; end if;
  update public.chat_files set dropped_at = now(), message_id = null where message_id = p_id;
  delete from public.chat_reactions where message_id = p_id;
  delete from public.chat_reports where message_id = p_id;
  perform private.chat_ping(m.topic_id, m.id);
  return private.chat_row(m);
end $$;

-- ---------------------------------------------------------------- Opening one, and deleting
-- Where a message's file lies, for the server to pass on; null when it isn't this person's to see
create or replace function public.chat_file_open(p_id bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('path', f.path, 'type', f.type)
    from public.chat_messages m join public.chat_files f on f.message_id = m.id
   where m.id = p_id and m.removed_at is null and f.dropped_at is null
     and ((private.chat_may(m.topic_id) and not private.chat_blocks_it((select auth.uid()), m.author_id))
       or (public.is_admin() and exists (select 1 from public.chat_reports r where r.message_id = m.id)))
$$;

-- What the server deletes from the bucket now, at most 100 at a time: removed messages' files, and those whose message never came
create or replace function public.chat_files_sweep() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'path', path)), '[]') from (
    select id, path from public.chat_files where dropped_at is not null or (message_id is null and created_at < now() - interval '1 hour') order by created_at limit 100) q
$$;
create or replace function public.chat_files_swept(p_ids uuid[]) returns void
language sql security definer set search_path = '' as $$
  delete from public.chat_files where id = any (p_ids) and (dropped_at is not null or message_id is null)
$$;

do $$ declare f text; begin
  foreach f in array array['chat_file_start(uuid, uuid, text, int, int, int, int, text)', 'chat_post(uuid, text, uuid, bigint, uuid[], jsonb, uuid)', 'chat_file_open(bigint)', 'chat_files_full()'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
  foreach f in array array['chat_files_sweep()', 'chat_files_swept(uuid[])'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
end $$;

commit;
notify pgrst, 'reload schema';
