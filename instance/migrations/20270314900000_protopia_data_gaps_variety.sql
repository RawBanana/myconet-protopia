-- Roux, 25 Dec 23:32 UTC, on WhatsApp: "you asked me the same question, please ask me a different one", and 23:47:
-- "he does not have one" (an email) must close the question, not bring it back tomorrow.
-- Both functions are changed where they stand (the live copies have no comments). Live since 25 Dec 2026. Safe to run again.
do $p$ declare f text; a text; b text; c text; begin
  -- The subject of the last question goes behind the others for an hour
  a := 'order by d.priority, case d.kind when'; b := 'v_in_hours := v_local::time between'; c := 'v_sent int := 0;';
  f := pg_get_functiondef('private.data_gaps_sweep()'::regprocedure);
  if position('v_last' in f) = 0 then
    if position(a in f) = 0 or position(b in f) = 0 or position(c in f) = 0 then raise exception 'data_gaps_sweep differs'; end if;
    f := replace(f, a, 'order by coalesce(case when d.kind = ''other'' then split_part(d.key, '':'', 1) else d.kind end = v_last, false), d.priority, case d.kind when');
    f := replace(f, c, c || ' v_last text;');
    f := replace(f, b, 'select case when l.kind = ''other'' then split_part(l.key, '':'', 1) else l.kind end into v_last from public.data_gaps l where l.asked_at > now() - interval ''1 hour'' order by l.asked_at desc limit 1; ' || b);
    execute f;
  end if;
  -- Someone without an email or phone: the question is closed
  a := 'if p_via = ''whatsapp'' and exists (select 1 from public.whatsapp_team_people where user_id = p_by and only_gaps)';
  f := pg_get_functiondef('private.data_gap_fill(uuid,text,text,uuid,text)'::regprocedure);
  if position('have (one|an|any|email' in f) = 0 then
    if position(a in f) = 0 then raise exception 'data_gap_fill differs'; end if;
    f := replace(f, a, 'if g.kind in (''email'', ''phone'') and private.gap_read_email(t || '' '' || raw) is null and private.gap_read_phone(t || '' '' || raw) is null and (t || '' '' || raw) ~* ''(does|do)(n.?t| not) have (one|an|any|email|phone|whatsapp|a )|\mhas (no|none)\M|\mno tiene\M'' then
    update public.data_gaps set status = ''skipped'', answer = t, ask_id = null, asked_to = null, answered_at = now(), answered_by = p_by where id = g.id;
    return ''skipped'';
  end if;
  ' || a);
    execute f;
  end if;
end $p$;
