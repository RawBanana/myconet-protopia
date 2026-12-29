-- The community chat, second round (Roux, 29 Dec 2026): GIFs, "… is typing", and a private chat with the assistant.
-- Run after 20270221900000_protopia_chat.sql. Safe to run again. The code before this change keeps working with it.

-- ---------------------------------------------------------------- GIFs
-- A message may carry one GIF: where it is, never the picture itself. Only from the GIF libraries the page knows
alter table public.chat_messages add column if not exists gif jsonb;
-- The key for searching GIFs (KLIPY). Browsers send it with each search, as KLIPY asks, so everyone in the chat can read it
create table if not exists private.chat_settings (
  id boolean primary key default true check (id),
  gif_key text check (gif_key ~ '^[A-Za-z0-9_-]{8,200}$')
);
alter table private.chat_settings enable row level security;
revoke all on private.chat_settings from public, anon, authenticated;

-- The GIF as it's kept, or null when it isn't one we show
create or replace function private.chat_gif(g jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(g) = 'object' and length(g->>'url') <= 600
      and g->>'url' ~ '^https://(static[0-9]*\.klipy\.com|media[0-9]*\.giphy\.com)/[^\s"<>]+$'
      and g->>'w' ~ '^[1-9][0-9]{0,3}$' and g->>'h' ~ '^[1-9][0-9]{0,3}$'
    then jsonb_build_object('url', g->>'url', 'w', (g->>'w')::int, 'h', (g->>'h')::int, 'alt', left(coalesce(g->>'alt', ''), 200)) end
$$;
revoke all on function private.chat_gif(jsonb) from public, anon, authenticated;

create or replace function public.chat_gif_key() returns text
language sql stable security definer set search_path = '' as $$
  select gif_key from private.chat_settings where cardinality(private.chat_access((select auth.uid()))) > 0
$$;
create or replace function public.chat_gif_key_save(p_key text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'Only admins do this.' using errcode = '42501'; end if;
  if nullif(trim(p_key), '') is not null and trim(p_key) !~ '^[A-Za-z0-9_-]{8,200}$' then raise exception 'That doesn''t look like a KLIPY key.' using errcode = '22023'; end if;
  insert into private.chat_settings (gif_key) values (nullif(trim(p_key), '')) on conflict (id) do update set gif_key = excluded.gif_key;
end $$;

create or replace function private.chat_row(m public.chat_messages) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', m.id, 'topic', m.topic_id, 'author', m.author_id, 'name', private.chat_name(m.author_id),
    'avatar', (select avatar_url from public.user_profiles where id = m.author_id),
    'body', m.body, 'gif', m.gif, 'at', m.created_at, 'edited', m.edited_at is not null, 'removed', m.removed_at is not null, 'ref', m.client_ref,
    'reply', (select jsonb_build_object('id', r.id, 'name', private.chat_name(r.author_id), 'body', coalesce(nullif(left(r.body, 160), ''), case when r.gif is not null then 'GIF' end, ''), 'removed', r.removed_at is not null)
                from public.chat_messages r where r.id = m.reply_to),
    'mentions', (select coalesce(jsonb_agg(jsonb_build_object('id', x, 'name', private.chat_name(x))), '[]') from unnest(m.mentions) x),
    'reactions', (select coalesce(jsonb_agg(jsonb_build_object('emoji', e.emoji, 'n', e.n, 'mine', e.mine, 'names', e.names) order by e.first), '[]')
                    from (select emoji, count(*) n, bool_or(user_id = (select auth.uid())) mine, min(created_at) first,
                                 (array_agg(private.chat_name(user_id) order by created_at))[1:12] names
                            from public.chat_reactions where message_id = m.id group by emoji) e),
    'reports', case when public.is_admin() then (select count(*) from public.chat_reports where message_id = m.id) else 0 end)
$$;
revoke all on function private.chat_row(public.chat_messages) from public, anon, authenticated;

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
        'last', (select jsonb_build_object('id', m.id, 'name', private.chat_name(m.author_id), 'mine', m.author_id = (select auth.uid()), 'body', coalesce(nullif(left(m.body, 120), ''), case when m.gif is not null then 'GIF' end, ''), 'at', m.created_at)
                   from public.chat_messages m where m.topic_id = t.id and m.removed_at is null order by m.id desc limit 1)
      ) order by t.sort, t.name)
      from public.chat_topics t left join public.chat_seen s on s.topic_id = t.id and s.user_id = (select auth.uid())
     where t.archived_at is null and t.audience = any ((select access from a)::text[])), '[]'))
$$;

-- One more argument: the old one goes, or a call without it would fit both
drop function if exists public.chat_post(uuid, text, uuid, bigint, uuid[]);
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
    (select coalesce(array_agg(x), '{}') from (select distinct x from unnest((coalesce(p_mentions, '{}'))[1:20]) x where x <> me and a = any (private.chat_access(x))) q))
  returning * into m;
  insert into public.chat_seen (topic_id, user_id, last_id) values (p_topic, me, m.id)
    on conflict (topic_id, user_id) do update set last_id = greatest(public.chat_seen.last_id, excluded.last_id);
  perform private.chat_ping(p_topic, m.id);
  return private.chat_row(m);
end $$;

create or replace function public.chat_remove(p_id bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare m public.chat_messages;
begin
  update public.chat_messages set body = '', gif = null, mentions = '{}', removed_at = now(), removed_by = auth.uid()
   where id = p_id and removed_at is null and private.chat_may(topic_id) and (author_id = auth.uid() or public.is_admin()) returning * into m;
  if not found then raise exception 'You can only remove your own messages.' using errcode = '42501'; end if;
  delete from public.chat_reactions where message_id = p_id;
  delete from public.chat_reports where message_id = p_id;
  perform private.chat_ping(m.topic_id, m.id);
  return private.chat_row(m);
end $$;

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
       and t.audience = any (private.chat_access(p.user_id))));
end $$;

create or replace function public.chat_for_portal() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('topic', t.id, 'name', t.name, 'up_to', q.up_to, 'messages', q.messages)), '[]')
    from public.chat_topics t cross join lateral (
      select max(id) up_to, jsonb_agg(body order by id) messages from (
        select m.id, m.body from public.chat_messages m
         where m.topic_id = t.id and m.id > t.read_up_to and m.removed_at is null and m.body <> '' and m.created_at >= t.reads_since
         order by m.id limit 200) x) q
   where t.portal_reads and t.archived_at is null and t.audience <> 'team' and q.up_to is not null
$$;

-- ---------------------------------------------------------------- "… is typing"
-- Each topic has its own live channel, chat:<topic id>, open only to the people in the topic. Browsers send on it who is
-- typing; nothing is kept. What changed still comes on the channel "chat", from the database alone
create or replace function private.chat_may_hear(p_channel text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_channel !~ '^chat:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then return false; end if;
  return private.chat_may(substr(p_channel, 6)::uuid);
end $$;
revoke all on function private.chat_may_hear(text) from public, anon;
grant execute on function private.chat_may_hear(text) to authenticated;
do $$ begin
  if to_regclass('realtime.messages') is not null then
    execute 'drop policy if exists "chat: hear who is typing" on realtime.messages';
    execute 'drop policy if exists "chat: say you are typing" on realtime.messages';
    execute $p$create policy "chat: hear who is typing" on realtime.messages for select to authenticated
      using (realtime.messages.extension = 'broadcast' and (select private.chat_may_hear((select realtime.topic()))))$p$;
    execute $p$create policy "chat: say you are typing" on realtime.messages for insert to authenticated
      with check (realtime.messages.extension = 'broadcast' and (select private.chat_may_hear((select realtime.topic()))))$p$;
  end if;
end $$;

-- ---------------------------------------------------------------- A private chat with the assistant
-- Each conversation belongs to one person. No table grants: only these functions, and only their own
create table if not exists public.chat_ai (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (length(title) between 1 and 80),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists chat_ai_user on public.chat_ai (user_id, updated_at desc);
create table if not exists public.chat_ai_messages (
  id bigint generated always as identity primary key,
  chat_id uuid not null references public.chat_ai(id) on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  body text not null check (length(body) between 1 and 12000),
  created_at timestamptz not null default now()
);
create index if not exists chat_ai_messages_chat on public.chat_ai_messages (chat_id, id);
alter table public.chat_ai enable row level security;
alter table public.chat_ai_messages enable row level security;
revoke all on public.chat_ai, public.chat_ai_messages from anon, authenticated;

create or replace function public.chat_ai_list() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'title', c.title, 'at', c.updated_at) order by c.updated_at desc), '[]')
  from (select * from public.chat_ai where user_id = (select auth.uid()) order by updated_at desc limit 60) c
$$;
-- The newest 60 messages of one of your own; null when it isn't yours
create or replace function public.chat_ai_open(p_chat uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'role', m.role, 'body', m.body, 'at', m.created_at) order by m.id), '[]')
          from (select * from public.chat_ai_messages where chat_id = c.id order by id desc limit 60) m)
  from public.chat_ai c where c.id = p_chat and c.user_id = (select auth.uid())
$$;
-- Your question, in a conversation of yours or, with p_chat null, a new one. Asking the same thing again after no answer
-- came doesn't write it twice. Returns the conversation
create or replace function public.chat_ai_ask(p_chat uuid, p_body text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); c uuid; b text := left(trim(coalesce(p_body, '')), 2000); last public.chat_ai_messages;
begin
  if cardinality(private.chat_access(me)) = 0 then raise exception 'The chat opens when you join.' using errcode = '42501'; end if;
  if b = '' then raise exception 'Write something first.' using errcode = '22023'; end if;
  if p_chat is null then
    insert into public.chat_ai (user_id, title) values (me, left(regexp_replace(b, '\s+', ' ', 'g'), 80)) returning id into c;
  else
    update public.chat_ai set updated_at = now() where id = p_chat and user_id = me returning id into c;
    if c is null then raise exception 'That conversation is gone.' using errcode = 'P0002'; end if;
    select * into last from public.chat_ai_messages where chat_id = c order by id desc limit 1;
    if last.role = 'user' and last.body = b then return c; end if;
  end if;
  insert into public.chat_ai_messages (chat_id, role, body) values (c, 'user', b);
  return c;
end $$;
-- The assistant's answer, written by the server once it's complete
create or replace function public.chat_ai_answer(p_chat uuid, p_body text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if nullif(trim(p_body), '') is null or not exists (select 1 from public.chat_ai where id = p_chat) then return; end if;
  insert into public.chat_ai_messages (chat_id, role, body) values (p_chat, 'assistant', left(trim(p_body), 12000));
  update public.chat_ai set updated_at = now() where id = p_chat;
end $$;
create or replace function public.chat_ai_delete(p_chat uuid) returns void
language sql security definer set search_path = '' as $$
  delete from public.chat_ai where id = p_chat and user_id = (select auth.uid())
$$;

do $$ declare f text; begin
  foreach f in array array['chat_home()', 'chat_post(uuid, text, uuid, bigint, uuid[], jsonb)', 'chat_remove(bigint)', 'chat_gif_key()', 'chat_gif_key_save(text)',
    'chat_ai_list()', 'chat_ai_open(uuid)', 'chat_ai_ask(uuid, text)', 'chat_ai_delete(uuid)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
  foreach f in array array['chat_push_for(bigint)', 'chat_for_portal()', 'chat_ai_answer(uuid, text)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
end $$;
notify pgrst, 'reload schema';
