-- The shopping list to whoever shops, on WhatsApp: one switch, off (Roux, 26 Dec: "build the infrastructure ... but
-- don't turn it on"). Turning it on sets the shopper on the runs too. While it's off nothing goes out, not even by hand.
-- This changes no setting and sends nothing. Needs 20270304900000. Safe to run again.
begin;
set local lock_timeout = '5s';

alter table public.supply_trips add column if not exists message_id uuid;

-- What a date's list says: "text" inside WhatsApp's 24 hours, "line" for the approved template (one line, no breaks,
-- under 1,024 characters with the template's own words). The first message ever says who is writing.
create or replace function private.supply_message(p_trip uuid, p_buyer uuid, p_sample boolean default false)
 returns jsonb language plpgsql stable security definer set search_path to ''
as $$
declare t public.supply_trips; b public.supply_buyers; es boolean; v_head text; v_foot text; v_lines text[]; v_line text; v_sample boolean := false;
begin
  select * into t from public.supply_trips where id = p_trip;
  select * into b from public.supply_buyers where id = p_buyer and active;
  if t.id is null or b.id is null then return null; end if;
  es := b.language = 'es';
  select array_agg(x.k || '. ' || case when x.urgent then case when es then 'URGENTE: ' else 'URGENT: ' end else '' end || x.line order by x.k) into v_lines
    from (select row_number() over (order by o.n) as k, i.urgent, regexp_replace(private.supply_line(i), '\s+', ' ', 'g') as line
            from private.supply_order() o join public.supply_items i on i.id = o.id where o.trip_id = t.id) x;
  if v_lines is null then
    if not p_sample then return null; end if;
    v_sample := true;
    v_lines := case when es then array['1. Arroz (10 kg)', '2. Jabón'] else array['1. Rice (10 kg)', '2. Soap'] end;
  end if;
  v_head := case when es then 'Hola ' else 'Hi ' end || b.name || '. '
    || case when exists (select 1 from public.whatsapp_messages m where regexp_replace(coalesce(m.contact_phone, ''), '\D', '', 'g') = b.phone) then ''
            when es then 'Este es el WhatsApp de Protopia. Por aquí te mandamos la lista antes de cada compra. '
            else 'This is Protopia''s WhatsApp. We''ll send you the list here before each shopping run. ' end
    || case when es then 'Compras para el ' else 'Shopping for ' end || private.supply_date_text(t.on_date, b.language)
    || ', ' || to_char(t.from_time, 'HH24:MI') || '–' || to_char(t.to_time, 'HH24:MI') || ':';
  v_foot := case when es then 'Responde con lo que compraste y cuánto costó, por ejemplo "1, 2 y 4, 12500". Si algo no había, dilo también.'
                         else 'Reply with what you bought and what it cost, for example "1, 2 and 4, 12500". Say so if something wasn''t there.' end;
  v_line := array_to_string(v_lines, '; ');
  return jsonb_build_object('sample', v_sample,
    'text', left(v_head || chr(10) || array_to_string(v_lines, chr(10)) || chr(10) || v_foot, 4000),
    'line', v_head || ' ' || case when length(v_line) > 550
      then left(v_line, 540) || case when es then '… (responde "lista" y te mandamos todo)' else '… (reply "list" for all of it)' end
      else v_line || '. ' || v_foot end);
end $$;
revoke all on function private.supply_message(uuid, uuid, boolean) from public, anon, authenticated;

create or replace function private.supply_send(p_trip uuid)
 returns void language plpgsql security definer set search_path to ''
as $$
declare t public.supply_trips; b public.supply_buyers; m jsonb; v_id uuid;
begin
  if not coalesce((select send_lists from public.supply_settings where id), false) then
    raise exception 'Lists aren''t sent on WhatsApp yet. An admin turns that on under Who shops.' using errcode = 'P0001';
  end if;
  select * into t from public.supply_trips where id = p_trip and status = 'planned' for update;
  select * into b from public.supply_buyers where id = t.buyer_id and active;
  if b.phone is null then raise exception 'Nobody with a WhatsApp number shops on that date yet.' using errcode = 'P0001'; end if;
  m := private.supply_message(t.id, b.id);
  if m is null then raise exception 'There''s nothing on the list for that date.' using errcode = 'P0001'; end if;
  v_id := private.whatsapp_team_queue(gen_random_uuid(), b.phone, m->>'text', 'protopia_team_alert', 'en', array[m->>'line']);
  update public.supply_trips set sent_at = now(), message_id = v_id where id = t.id;
end $$;
revoke all on function private.supply_send(uuid) from public, anon, authenticated;

-- For the switch: is it on, who gets the next list, when, what it says, and which lists didn't arrive. Admins only
create or replace function public.supply_sending(p_buyer uuid default null)
 returns jsonb language plpgsql stable security definer set search_path to ''
as $$
declare b public.supply_buyers; t public.supply_trips; tz text := private.supply_tz(); v_at timestamp; n int;
begin
  if not coalesce((select public.is_admin()), false) then raise exception 'Only admins change this.' using errcode = '42501'; end if;
  select count(*) into n from public.supply_buyers where active and phone is not null;
  select * into b from public.supply_buyers where active and phone is not null and (id = p_buyer or (p_buyer is null and n = 1));
  if b.id is not null then
    select * into t from public.supply_trips x where x.status = 'planned' and x.sent_at is null and (x.buyer_id = b.id or (x.buyer_id is null and x.kind = 'run'))
       and (x.on_date + x.from_time) at time zone tz > now() order by x.on_date, x.from_time limit 1;
    -- Lists go between 7:00 and 20:00, checked every 10 minutes
    v_at := greatest(t.closes_at, now()) at time zone tz;
    v_at := case when v_at::time < '07:00' then v_at::date + time '07:00' when v_at::time > '20:00' then v_at::date + 1 + time '07:00' else v_at end;
  end if;
  return jsonb_build_object('on', (select send_lists from public.supply_settings where id), 'buyers', n, 'buyer', b.name, 'buyer_id', b.id,
    'trip', t.name, 'on_date', t.on_date, 'at', v_at at time zone tz, 'things', (select count(*) from public.supply_items i where i.trip_id = t.id and i.status = 'needed'),
    'message', private.supply_message(t.id, b.id, true),
    'failed', coalesce((select jsonb_agg(jsonb_build_object('name', x.name, 'on_date', x.on_date) order by x.on_date) from public.supply_trips x join public.whatsapp_messages m on m.id = x.message_id
                         where m.status = 'failed' and x.on_date >= private.community_today() - 7), '[]'));
end $$;
revoke all on function public.supply_sending(uuid) from public, anon;
grant execute on function public.supply_sending(uuid) to authenticated;

-- The switch. On: whoever shops is set on every weekly run and planned run that has nobody, then lists start going out
create or replace function public.supply_switch(p_on boolean, p_buyer uuid default null)
 returns void language plpgsql security definer set search_path to ''
as $$
declare v_buyer uuid; n int;
begin
  if not coalesce((select public.is_admin()), false) then raise exception 'Only admins change this.' using errcode = '42501'; end if;
  if p_on then
    select count(*), (array_agg(id))[1] into n, v_buyer from public.supply_buyers where active and phone is not null and (p_buyer is null or id = p_buyer);
    if n = 0 then raise exception 'Add who shops, with a WhatsApp number, first.' using errcode = 'P0001'; end if;
    if n > 1 then raise exception 'Choose who shops first.' using errcode = 'P0001'; end if;
    update public.supply_days set buyer_id = v_buyer where active and kind = 'run' and buyer_id is null;
    update public.supply_trips set buyer_id = v_buyer where status = 'planned' and kind = 'run' and buyer_id is null and on_date >= private.community_today();
    perform private.supply_daily();
  end if;
  update public.supply_settings set send_lists = coalesce(p_on, false), updated_at = now() where id;
end $$;
revoke all on function public.supply_switch(boolean, uuid) from public, anon;
grant execute on function public.supply_switch(boolean, uuid) to authenticated;
commit;
