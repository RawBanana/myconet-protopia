-- Roux, 28 Dec 2026: "You need to be able to action the data gaps from the data gaps page."
--   whatsapp_capture_sort   what nobody could place yet is put where it belongs from the page (a task, someone's details, an
--                           answer, the shopping list, a note, feedback). The same for something saved wrongly: it is taken
--                           back and saved as it should be, in one go. Written by private.whatsapp_capture_place, as on WhatsApp
--   data_gap_change         another answer instead of the one that was saved
--   data_gap_answer         also takes a person's id, so two people with one first name can't be mixed up
--   data_gap_questions      the full question of each open price and payment, with its amount and dates, for the page
-- If something can't be saved as asked, nothing changes and the page says why. Needs 20270331900000. Safe to run again.
begin;

-- What it was sorted from: taking it back puts that on the list again
alter table public.whatsapp_captures add column if not exists from_id uuid references public.whatsapp_captures(id) on delete set null;
create index if not exists whatsapp_captures_from on public.whatsapp_captures (from_id) where from_id is not null;

create or replace function private.whatsapp_capture_back()
 returns trigger language plpgsql security definer set search_path to ''
as $$
begin
  update public.whatsapp_captures set status = 'to_sort', decided_at = null, decided_by = null where id = new.from_id and status = 'sorted';
  return null;
end $$;
revoke all on function private.whatsapp_capture_back() from public, anon, authenticated;
drop trigger if exists whatsapp_capture_back on public.whatsapp_captures;
create trigger whatsapp_capture_back after update of status on public.whatsapp_captures
  for each row when (new.status = 'undone' and old.status = 'saved' and new.from_id is not null) execute function private.whatsapp_capture_back();

-- p_item: one part, as whatsapp_anything_apply takes it. Returns the new capture: { id, label }
create or replace function public.whatsapp_capture_sort(p_id uuid, p_item jsonb)
 returns jsonb language plpgsql security definer set search_path to ''
as $$
declare
  me uuid := (select auth.uid());
  c public.whatsapp_captures; n public.whatsapp_captures;
  v_item jsonb; v_from uuid; v_new uuid;
begin
  if not coalesce((select public.is_admin()), false) then raise exception 'Only admins can do this.' using errcode = '42501'; end if;
  if coalesce(p_item->>'kind', '') not in ('answer', 'task', 'brain', 'feedback', 'correction', 'shop_add') then raise exception 'Choose what this is.' using errcode = 'P0001'; end if;
  select * into c from public.whatsapp_captures where id = p_id for update;
  if c.id is null or c.status not in ('to_sort', 'confirm', 'saved') then raise exception 'Someone already dealt with this one.' using errcode = 'P0001'; end if;
  v_item := p_item || jsonb_build_object('text', coalesce(nullif(btrim(p_item->>'text'), ''), c.said));
  v_from := case when c.status = 'saved' then c.from_id else c.id end;
  if c.status = 'saved' then perform private.whatsapp_capture_undo(c.id, me); end if;

  v_new := private.whatsapp_capture_place(me, c.message_id, v_item);
  select * into n from public.whatsapp_captures where id = v_new;
  -- Not clear enough to save: back to how it was, and they can say it another way
  if n.status = 'to_sort' then raise exception 'not clear'; end if;
  update public.whatsapp_captures set from_id = v_from where id = n.id;
  update public.whatsapp_captures set status = 'sorted', decided_at = now(), decided_by = me where id = v_from and status in ('to_sort', 'confirm');
  return jsonb_build_object('id', n.id, 'label', n.label);
end $$;
revoke all on function public.whatsapp_capture_sort(uuid, jsonb) from public, anon;
grant execute on function public.whatsapp_capture_sort(uuid, jsonb) to authenticated;

-- As in 20270227900000, plus: an id is that person
create or replace function private.gap_read_person(p text, p_by uuid)
 returns uuid language plpgsql stable security definer set search_path to ''
as $$
declare ids uuid[];
begin
  if p ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then return (select u.id from public.user_profiles u where u.id = p::uuid); end if;
  select array_agg(u.id) into ids from public.user_profiles u
   where length(btrim(u.first_name)) >= 2 and u.approved
     and coalesce(p, '') ~* ('\m' || regexp_replace(btrim(u.first_name), '([.*+?^${}()|\[\]\\])', '\\\1', 'g') || '\M')
     and not exists (select 1 from public.presence t where t.profile_id = u.id and t.presence = 'test');
  if cardinality(ids) = 1 then return ids[1]; end if;
  if ids is null and coalesce(p, '') ~* '^\W*(i|me|i am|i''m|i will|i''ll|yo|soy yo)\M' then return p_by; end if;
  -- The short form of the answerer's own name: "Roux" for Androux
  if ids is null and exists (select 1 from public.user_profiles u, regexp_split_to_table(lower(coalesce(p, '')), '\W+') w
                              where u.id = p_by and length(w) >= 4 and lower(btrim(u.first_name)) like '%' || w) then return p_by; end if;
  return null;
end $$;
revoke all on function private.gap_read_person(text, uuid) from public, anon, authenticated;

create or replace function public.data_gap_answer(p_id uuid, p_text text)
 returns text language plpgsql security definer set search_path to ''
as $$
declare me uuid := (select auth.uid()); v_status text;
begin
  if me is null or not ((select private.stays_host()) or exists (select 1 from public.data_gaps where id = p_id and profile_id = me)) then
    raise exception 'Only the team can fill this in.' using errcode = '42501'; end if;
  v_status := private.data_gap_fill(p_id, p_text, null, me, 'portal');
  -- Someone chosen from the list: kept by name
  update public.data_gaps g set answer = left(btrim(concat_ws(' ', u.first_name, u.last_name)), 1000)
    from public.user_profiles u where g.id = p_id and g.kind like '%\_lead' and g.answer = u.id::text;
  return v_status;
end $$;

create or replace function public.data_gap_change(p_id uuid, p_text text)
 returns text language plpgsql security definer set search_path to ''
as $$
declare v_status text;
begin
  -- Checks who may
  perform public.data_gap_act(p_id, 'undo');
  v_status := public.data_gap_answer(p_id, p_text);
  if v_status = 'check' then raise exception 'not clear'; end if;
  return v_status;
end $$;

create or replace function public.data_gap_questions()
 returns table (id uuid, question text) language sql stable security definer set search_path to ''
as $$
  select g.id, private.data_gap_question(g, (select auth.uid())) from public.data_gaps g
   where g.stay_id is not null and g.status in ('open', 'asked', 'check') and (select private.stays_host()) limit 500
$$;
revoke all on function public.data_gap_answer(uuid, text), public.data_gap_change(uuid, text), public.data_gap_questions() from public, anon;
grant execute on function public.data_gap_answer(uuid, text), public.data_gap_change(uuid, text), public.data_gap_questions() to authenticated;

commit;
