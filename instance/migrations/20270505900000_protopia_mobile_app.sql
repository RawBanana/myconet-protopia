-- The iPhone and Android app (mobile/). Safe to run again. Needs 20270221900000_protopia_chat.sql.
--   - chat_push also keeps the app's phones: endpoint 'fcm:<token>', without the two keys only a browser has
--   - people can ask for their account to be deleted (/account/delete), which both app stores require
begin;

alter table public.chat_push alter column p256dh drop not null, alter column auth drop not null;
alter table public.chat_push drop constraint if exists chat_push_kind;
alter table public.chat_push add constraint chat_push_kind check (
  case when endpoint like 'fcm:%' then p256dh is null and auth is null else p256dh is not null and auth is not null end);

-- This phone is the asker's from now on. At most ten devices a person, as with browsers (chat_push_on)
create or replace function public.chat_push_app_on(p_token text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  if p_token is null or length(p_token) not between 60 and 900 or p_token !~ '^[A-Za-z0-9_:-]+$' then
    raise exception 'This phone''s notifications aren''t supported.' using errcode = '22023';
  end if;
  insert into public.chat_push (endpoint, user_id) values ('fcm:' || p_token, auth.uid())
    on conflict (endpoint) do update set user_id = excluded.user_id, created_at = now();
  delete from public.chat_push where user_id = auth.uid() and endpoint not in
    (select endpoint from public.chat_push where user_id = auth.uid() order by created_at desc limit 10);
end $$;

-- Asked, not done: the team deletes an account by hand, and the request goes with it
create table if not exists public.account_delete_requests (
  user_id uuid primary key references auth.users(id) on delete cascade,
  asked_at timestamptz not null default now()
);
alter table public.account_delete_requests enable row level security;
revoke all on public.account_delete_requests from anon, authenticated;
grant select on public.account_delete_requests to authenticated;
drop policy if exists "Admins see who asked" on public.account_delete_requests;
create policy "Admins see who asked" on public.account_delete_requests for select to authenticated using ((select public.is_admin()));

create or replace function public.account_delete_asked() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.account_delete_requests where user_id = (select auth.uid()))
$$;
-- True the first time, so the team hears once
create or replace function public.account_delete_ask() returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  insert into public.account_delete_requests (user_id) values (auth.uid()) on conflict do nothing;
  return found;
end $$;
create or replace function public.account_delete_keep() returns void
language sql security definer set search_path = '' as $$
  delete from public.account_delete_requests where user_id = (select auth.uid())
$$;

do $$ declare f text; begin
  foreach f in array array['chat_push_app_on(text)', 'account_delete_asked()', 'account_delete_ask()', 'account_delete_keep()'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

commit;
notify pgrst, 'reload schema';
