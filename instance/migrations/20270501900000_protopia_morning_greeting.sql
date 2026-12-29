-- The morning WhatsApp can greet someone by the name they go by, when it isn't the first name on their profile.
-- Empty = the profile's first name, as before. Safe to run again. Needs 20270409900000_protopia_my_day_on_whatsapp.sql.
begin;
alter table public.whatsapp_day_people add column if not exists call_me text check (length(btrim(call_me)) between 1 and 40);
do $$
declare
  f text := pg_get_functiondef('private.whatsapp_day_text(uuid[], text, boolean)'::regprocedure);
  a text := '(select coalesce(nullif(btrim(u.first_name), ''''), '''') from public.user_profiles u where u.id = p_ids[1])';
  b text := 'coalesce((select nullif(btrim(q.call_me), '''') from public.whatsapp_day_people q where q.profile_id = p_ids[1]), ' || a || ')';
begin
  if position('q.call_me' in f) > 0 then return; end if;
  if position(a in f) = 0 then raise exception 'whatsapp_day_text is not the version this change expects'; end if;
  execute replace(f, a, b);
end $$;
commit;
