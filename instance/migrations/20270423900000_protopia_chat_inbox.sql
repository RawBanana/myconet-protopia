-- The community chat, fourth round (Roux, 29 Dec 2026): what matters in the chat also reaches the team's inbox.
-- Run after 20270416900000_protopia_chat_groups.sql. Safe to run again. The code before this change keeps working with it.
--
-- In the topics the portal may read (chat_topics.portal_reads; never the team's topic, never a group) the portal marks a
-- message that needs someone: a question nobody answered, a problem, or a request. Admins see those in Admin › Inbox with who
-- wrote them; the topic says so to everyone in it. Only the mark is kept here, never a copy of the words: a removed message is
-- gone from the inbox too, and so is a topic the portal may no longer read.

create table if not exists public.chat_important (
  message_id bigint primary key references public.chat_messages(id) on delete cascade,
  why text not null check (why in ('question', 'problem', 'request')),
  found_at timestamptz not null default now(),
  -- The portal read an answer further down that doesn't quote it
  answered_at timestamptz,
  done_at timestamptz,
  done_by uuid references auth.users(id) on delete set null,
  -- Put back by an admin: answers from before this no longer count
  reopened_at timestamptz
);
alter table public.chat_important enable row level security;
revoke all on public.chat_important from anon, authenticated;
create index if not exists chat_messages_reply on public.chat_messages (reply_to) where reply_to is not null;
-- Only messages after this one are marked: what was written before the topic said so stays out
alter table private.chat_settings add column if not exists important_after bigint;

-- 'open', 'answered' (someone else quoted it, or the portal saw the answer) or 'done' (an admin said so)
create or replace function private.chat_important_state(i public.chat_important) returns text
language sql stable security definer set search_path = '' as $$
  select case when i.done_at is not null then 'done'
    when i.answered_at is not null or exists (
      select 1 from public.chat_messages r join public.chat_messages m on m.id = r.reply_to
       where r.reply_to = i.message_id and r.author_id <> m.author_id and r.removed_at is null and r.created_at > coalesce(i.reopened_at, '-infinity')) then 'answered'
    else 'open' end
$$;
-- A message that may be in the inbox: its topic is one the portal reads
create or replace function private.chat_important_may(m public.chat_messages) returns boolean
language sql stable security definer set search_path = '' as $$
  select m.removed_at is null and exists (select 1 from public.chat_topics t where t.id = m.topic_id and t.portal_reads and t.archived_at is null
    and t.audience not in ('team', 'group') and m.created_at >= t.reads_since)
$$;
revoke all on function private.chat_important_state(public.chat_important), private.chat_important_may(public.chat_messages) from public, anon, authenticated;

-- ---------------------------------------------------------------- The portal reads (server only)
-- As before, and with each message its number, a number for who wrote it (never a name), what it answers, and the last few
-- messages from before, so a question and its answer are read together. `open`: what is already marked and still waits
create or replace function public.chat_for_portal() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('topic', t.id, 'name', t.name, 'up_to', q.up_to, 'messages', q.messages, 'rows', w.rows,
      'open', (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'body', left(m.body, 600)) order by m.id), '[]')
        from public.chat_important i join public.chat_messages m on m.id = i.message_id
       where m.topic_id = t.id and private.chat_important_may(m) and m.created_at > now() - interval '30 days' and private.chat_important_state(i) = 'open'))), '[]')
    from public.chat_topics t cross join lateral (
      select max(id) up_to, jsonb_agg(body order by id) messages from (
        select m.id, m.body from public.chat_messages m
         where m.topic_id = t.id and m.id > t.read_up_to and m.removed_at is null and m.body <> '' and m.created_at >= t.reads_since
         order by m.id limit 200) x) q
    cross join lateral (
      select jsonb_agg(jsonb_build_object('id', x.id, 'who', x.who, 'at', x.created_at, 'answers', x.reply_to, 'body', x.body, 'new', x.id > t.read_up_to) order by x.id) as rows from (
        select m.*, dense_rank() over (order by m.author_id) as who from public.chat_messages m
         where m.topic_id = t.id and m.removed_at is null and m.body <> '' and m.created_at >= t.reads_since and m.id <= q.up_to
           and (m.id > t.read_up_to or m.id in (select b.id from public.chat_messages b
             where b.topic_id = t.id and b.id <= t.read_up_to and b.removed_at is null and b.body <> '' and b.created_at >= t.reads_since order by b.id desc limit 12))) x) w
   where t.portal_reads and t.archived_at is null and t.audience not in ('team', 'group') and q.up_to is not null
$$;
-- From which message on the portal marks: set the first time this is asked, when the page already says so
create or replace function public.chat_important_start() returns bigint
language plpgsql security definer set search_path = '' as $$
declare r bigint;
begin
  insert into private.chat_settings (important_after) values ((select coalesce(max(id), 0) from public.chat_messages))
    on conflict (id) do update set important_after = coalesce(private.chat_settings.important_after, excluded.important_after) returning important_after into r;
  return r;
end $$;
-- Marks messages of one topic ([{id, why}]), and what has been answered since. Returns how many are new
create or replace function public.chat_important_save(p_topic uuid, p_found jsonb, p_answered bigint[] default '{}') returns int
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  insert into public.chat_important (message_id, why)
    select distinct on (m.id) m.id, f->>'why' from jsonb_array_elements(case when jsonb_typeof(p_found) = 'array' then p_found else '[]' end) f
      join public.chat_messages m on m.id::text = f->>'id'
     where m.topic_id = p_topic and f->>'why' in ('question', 'problem', 'request') and private.chat_important_may(m)
       and m.id > (select important_after from private.chat_settings)
    on conflict do nothing;
  get diagnostics n = row_count;
  update public.chat_important i set answered_at = now() from public.chat_messages m
   where i.message_id = any (coalesce(p_answered, '{}')) and m.id = i.message_id and m.topic_id = p_topic and i.answered_at is null and i.done_at is null;
  return n;
end $$;

-- ---------------------------------------------------------------- Admin › Inbox
-- What waits, and the last 30 days of what was handled, newest first
create or replace function public.chat_inbox() returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when public.is_admin() then (
    select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'topic', q.topic_id, 'topicName', q.topic_name, 'slug', q.slug, 'why', q.why, 'state', q.state,
        'author', q.author_id, 'name', private.chat_name(q.author_id), 'body', q.body, 'at', q.created_at,
        'by', case q.state when 'done' then private.chat_name(q.done_by) when 'answered' then (select private.chat_name(r.author_id) from public.chat_messages r
          where r.reply_to = q.id and r.author_id <> q.author_id and r.removed_at is null and r.created_at > coalesce(q.reopened_at, '-infinity') order by r.id limit 1) end)
        order by q.id desc), '[]')
      from (select m.id, m.topic_id, m.author_id, m.body, m.created_at, t.name as topic_name, t.slug, i.why, i.done_by, i.reopened_at, private.chat_important_state(i) as state
              from public.chat_important i join public.chat_messages m on m.id = i.message_id join public.chat_topics t on t.id = m.topic_id
             where private.chat_important_may(m) and m.created_at > now() - interval '30 days' order by m.id desc limit 100) q) else '[]'::jsonb end
$$;
-- One of them with what was said around it: a few messages before, those after, and every answer that quotes it
create or replace function public.chat_inbox_around(p_id bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare m public.chat_messages;
begin
  if not public.is_admin() then raise exception 'Only admins do this.' using errcode = '42501'; end if;
  select x.* into m from public.chat_messages x join public.chat_important i on i.message_id = x.id where x.id = p_id;
  if not found or not private.chat_important_may(m) then return '[]'; end if;
  return (select coalesce(jsonb_agg(private.chat_row(c) order by c.id), '[]') from public.chat_messages c where c.id in (
    (select a.id from public.chat_messages a where a.topic_id = m.topic_id and a.id < m.id and a.removed_at is null order by a.id desc limit 3)
    union (select a.id from public.chat_messages a where a.topic_id = m.topic_id and a.id >= m.id and a.removed_at is null order by a.id limit 12)
    union (select a.id from public.chat_messages a where a.reply_to = m.id and a.removed_at is null order by a.id desc limit 20)));
end $$;
-- Handled, or back to waiting
create or replace function public.chat_inbox_done(p_id bigint, p_done boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'Only admins do this.' using errcode = '42501'; end if;
  if p_done then update public.chat_important set done_at = now(), done_by = auth.uid() where message_id = p_id and done_at is null;
  else update public.chat_important set done_at = null, done_by = null, answered_at = null, reopened_at = now() where message_id = p_id; end if;
end $$;

do $$ declare f text; begin
  foreach f in array array['chat_inbox()', 'chat_inbox_around(bigint)', 'chat_inbox_done(bigint, boolean)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
  foreach f in array array['chat_for_portal()', 'chat_important_start()', 'chat_important_save(uuid, jsonb, bigint[])'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
end $$;
notify pgrst, 'reload schema';
