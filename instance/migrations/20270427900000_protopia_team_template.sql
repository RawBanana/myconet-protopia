-- Protopia: messages to the team go out with a template Meta has approved.
-- Outside WhatsApp's 24 hours a message needs one. The one for check-ins (whatsapp_team_settings.template_name) isn't
-- approved, so morning lists and questions to the team failed. Now: that template in the person's language, else in a
-- language it is approved in, else protopia_team_alert with the message itself. Once Meta approves the check-in template
-- it is used by itself. Messages to guests keep their own templates. Safe to run again.
begin;
set local lock_timeout = '4s';

create or replace function private.whatsapp_team_queue(p_ask uuid, p_phone text, p_text text, p_template text, p_lang text, p_params text[])
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_template text := p_template; v_lang text := p_lang; v_params text[] := p_params; v_other text;
begin
  if p_template is null or private.whatsapp_team_window_open(p_phone) then
    insert into public.whatsapp_messages (direction, status, source, contact_phone, client_ref, message_type, body)
    values ('outbound', 'queued', 'automation', p_phone, p_ask, 'text', p_text) returning id into v_id;
    return v_id;
  end if;
  if p_template = (select s.template_name from public.whatsapp_team_settings s where s.id) and pg_catalog.to_regclass('public.whatsapp_templates') is not null then
    select t.language into v_other from public.whatsapp_templates t where t.name = p_template and t.status = 'APPROVED'
     order by t.language = p_lang desc, t.language like p_lang || '%' desc, t.language like 'en%' desc limit 1;
    if v_other is not null then v_lang := v_other;
    elsif exists (select 1 from public.whatsapp_templates t where t.name = 'protopia_team_alert' and t.language = 'en' and t.status = 'APPROVED') then
      v_template := 'protopia_team_alert'; v_lang := 'en';
      -- Meta takes one line here; the last value is the message, the ones before it the name
      v_params := array[left(regexp_replace(p_params[array_upper(p_params, 1)], '\s+', ' ', 'g'), 900)];
    end if;
  end if;
  insert into public.whatsapp_messages (direction, status, source, contact_phone, client_ref, message_type, template_name, template_language, template_components, body)
  values ('outbound', 'queued', 'automation', p_phone, p_ask, 'template', v_template, v_lang,
    jsonb_build_array(jsonb_build_object('type', 'body', 'parameters', (select coalesce(jsonb_agg(jsonb_build_object('type', 'text', 'text', x)), '[]'::jsonb) from unnest(v_params) x))), p_text)
  returning id into v_id;
  return v_id;
end $$;
revoke all on function private.whatsapp_team_queue(uuid, text, text, text, text, text[]) from public, anon, authenticated;
commit;
