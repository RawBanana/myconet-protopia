-- Calendar invites (Roux, 23 Dec 2026: "send calendar invites to everyone on site if we have their email address").
-- The portal emails each adult on site an invite for the calendar's events, and keeps it true: a change sends an
-- update, a cancelled event or someone leaving early sends a cancellation, someone arriving gets what's coming up.
-- What to send is worked out by the portal's server (web/src/modules/m14-events/lib/invite-plan.ts); the database
-- holds the settings, who is on site with which email, and what each person was last sent.
-- Off until an admin turns it on in the calendar (Calendar invites). Safe to run again.

create table if not exists public.calendar_invite_settings (
  id           boolean primary key default true check (id),
  enabled      boolean not null default false,
  -- Which kinds of event send invites; one event (or one repeating event) can say otherwise: calendar_invite_choices
  kinds        text[] not null default '{core,community}' check (kinds <@ array['daily', 'core', 'community', 'task']),
  -- An event's invite goes out when it is this many days away, or nearer
  days_ahead   int not null default 3 check (days_ahead between 1 and 60),
  locked_until timestamptz,
  last_run_at  timestamptz,
  last_error   text,
  updated_by   uuid references public.user_profiles(id) on delete set null,
  updated_at   timestamptz not null default now()
);
insert into public.calendar_invite_settings (id) values (true) on conflict do nothing;

-- One row per event (or repeating event) and address: what that person's calendar holds. No foreign key to events:
-- when an event is deleted, this is what's left to cancel it with
create table if not exists public.calendar_invites (
  id           uuid primary key,
  invite_key   text not null,
  email        text not null,
  profile_id   uuid references public.user_profiles(id) on delete set null,
  uid          text not null,
  sequence     int not null default 0,
  state        text not null check (state in ('sent', 'cancelled', 'failed')),
  snapshot     jsonb,
  last_sent_at timestamptz,
  tries        int not null default 0,
  next_try_at  timestamptz,
  error        text,
  created_at   timestamptz not null default now(),
  unique (invite_key, email)
);

-- An admin's word on one event: always send, or never
create table if not exists public.calendar_invite_choices (
  invite_key text primary key,
  send       boolean not null,
  set_by     uuid references public.user_profiles(id) on delete set null,
  set_at     timestamptz not null default now()
);

-- "Stop calendar invites", the link in every invite
create table if not exists public.calendar_invite_optouts (
  email text primary key,
  at    timestamptz not null default now()
);

-- Only the portal's own server reads and writes these: they hold people's email addresses
alter table public.calendar_invite_settings enable row level security;
alter table public.calendar_invites enable row level security;
alter table public.calendar_invite_choices enable row level security;
alter table public.calendar_invite_optouts enable row level security;
revoke all on public.calendar_invite_settings, public.calendar_invites, public.calendar_invite_choices, public.calendar_invite_optouts from anon, authenticated;
grant all on public.calendar_invite_settings, public.calendar_invites, public.calendar_invite_choices, public.calendar_invite_optouts to service_role;

-- An address someone reads, or null: stand-ins (people from the old sheets, accounts made for people on site) are none
create or replace function private.readable_email(p text)
 returns text language sql immutable set search_path to ''
as $$
  select case when e ~ '^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$' and e !~ '\.invalid$' and e !~ '@unclaimed\.'
               and e !~ '\.(portal|whatsapp)@protopia\.community$' then e end
    from (select lower(trim(p)) as e) t
$$;
revoke all on function private.readable_email(text) from public, anon, authenticated;

-- The address someone gave the team (profile_contacts, "Clear data gaps": 20270225900000), once that table is there
create or replace function private.given_email(p uuid)
 returns text language plpgsql stable security definer set search_path to ''
as $$
declare v text;
begin
  if p is null or to_regclass('public.profile_contacts') is null then return null; end if;
  execute 'select email from public.profile_contacts where profile_id = $1' into v using p;
  return private.readable_email(v);
end $$;
revoke all on function private.given_email(uuid) from public, anon, authenticated;

-- Every adult on site today and the address to write to; email null = missing, a data gap (/data-gaps asks for it). What
-- they gave the team first, then the account's address, then what they typed for this stay, then for an earlier one
create or replace function private.on_site_emails()
 returns table (profile_id uuid, person_id uuid, name text, email text, until date, joined boolean)
 language sql stable security definer set search_path to ''
as $$
  select o.profile_id, o.person_id,
         coalesce(nullif(trim(up.first_name), ''), nullif(trim(o.first_name), ''), nullif(trim(up.username), ''), 'Someone'),
         coalesce(
           private.given_email(o.profile_id),
           case when coalesce(u.raw_app_meta_data->>'ghost', '') <> 'true' then private.readable_email(u.email) end,
           (select private.readable_email(sp.email) from public.stay_people sp where sp.id = o.person_id),
           (select private.readable_email(sp.email) from public.stay_people sp
             where sp.profile_id = o.profile_id and private.readable_email(sp.email) is not null
             order by sp.created_at desc limit 1)),
         o.until,
         coalesce(up.approved and up.role in ('joining', 'member', 'circle_lead', 'project_lead', 'advisor', 'admin'), false)
    from private.on_site_now() o
    left join public.user_profiles up on up.id = o.profile_id
    left join auth.users u on u.id = o.profile_id
   where not coalesce(o.is_child, false)
$$;
revoke all on function private.on_site_emails() from public, anon, authenticated;

-- Everything the server needs to work out what to send, in one trip. p_lock: this is a real run; one at a time (the
-- lock lets go by itself after 5 minutes). {"busy": true} when another run has it
create or replace function public.calendar_invites_state(p_lock boolean default false)
 returns jsonb language plpgsql security definer set search_path to ''
as $$
begin
  if p_lock then
    update public.calendar_invite_settings set locked_until = now() + interval '5 minutes', last_run_at = now()
     where id and enabled and (locked_until is null or locked_until < now());
    if not found then return jsonb_build_object('busy', true); end if;
  end if;
  return jsonb_build_object(
    'now', now(),
    'today', private.community_today(),
    'settings', (select to_jsonb(s) - 'locked_until' - 'updated_by' from public.calendar_invite_settings s where id),
    'people', coalesce((select jsonb_agg(to_jsonb(p) order by p.name) from private.on_site_emails() p), '[]'),
    'optouts', coalesce((select jsonb_agg(email) from public.calendar_invite_optouts), '[]'),
    'choices', coalesce((select jsonb_object_agg(invite_key, send) from public.calendar_invite_choices), '{}'),
    'sent_24h', (select count(*) from public.calendar_invites where last_sent_at > now() - interval '24 hours'),
    -- What may still need a word: something in it is ahead, it never went out, or it was cancelled (its number counts on)
    'invites', coalesce((select jsonb_agg(to_jsonb(i) - 'created_at' - 'profile_id') from public.calendar_invites i
                          where i.state <> 'sent' or (i.snapshot->>'last')::timestamptz > now()), '[]'),
    'events', coalesce((select jsonb_agg(jsonb_build_object(
                 'id', e.id, 'title', e.title, 'description', coalesce(e.notes, e.description), 'location', e.location,
                 'online_url', e.online_url, 'starts_at', e.starts_at, 'ends_at', e.ends_at, 'all_day', e.all_day,
                 'kind', e.kind, 'is_public', e.is_public, 'feed_id', e.feed_id, 'external_uid', e.external_uid) order by e.starts_at)
               from public.events e where e.starts_at > now() - interval '1 day' and e.starts_at < now() + interval '100 days'), '[]'));
end $$;

-- What was sent, kept as it goes; p_done lets the next run start
create or replace function public.calendar_invites_save(p_rows jsonb, p_done boolean default false, p_error text default null)
 returns void language plpgsql security definer set search_path to ''
as $$
begin
  insert into public.calendar_invites as c (id, invite_key, email, profile_id, uid, sequence, state, snapshot, last_sent_at, tries, next_try_at, error)
  select r.id, r.invite_key, lower(r.email), r.profile_id, r.uid, r.sequence, r.state, r.snapshot, r.last_sent_at, coalesce(r.tries, 0), r.next_try_at, left(r.error, 500)
    from jsonb_populate_recordset(null::public.calendar_invites, coalesce(p_rows, '[]')) r
  on conflict (invite_key, email) do update set sequence = excluded.sequence, state = excluded.state, snapshot = excluded.snapshot,
    last_sent_at = coalesce(excluded.last_sent_at, c.last_sent_at), tries = excluded.tries, next_try_at = excluded.next_try_at,
    error = excluded.error, profile_id = coalesce(excluded.profile_id, c.profile_id);
  if p_done then
    update public.calendar_invite_settings set locked_until = null, last_error = left(p_error, 500) where id;
  end if;
end $$;

revoke all on function public.calendar_invites_state(boolean), public.calendar_invites_save(jsonb, boolean, text) from public, anon, authenticated;
grant execute on function public.calendar_invites_state(boolean), public.calendar_invites_save(jsonb, boolean, text) to service_role;

-- "Coherence Session w. Circle Leads" isn't for everyone on site: left out from the start (an admin can tick it again on
-- the event). The key is inviteKey() in lib/invite-plan.ts: series:<feed>:<series>:<hour of the series, community time>
insert into public.calendar_invite_choices (invite_key, send)
select distinct 'series:' || e.feed_id || ':' || regexp_replace(e.external_uid, '#[^#]*$', '') || ':' ||
       to_char((substring(e.external_uid from '#([^#]*)$'))::timestamptz at time zone
               coalesce((select time_zone from public.community_settings where id), 'UTC'), 'HH24:MI'), false
  from public.events e
 where e.title ~* 'circle leads' and e.feed_id is not null and e.external_uid ~ '#\d{4}-\d\d-\d\dT[0-9:.]+Z$' and e.starts_at > now()
on conflict do nothing;
