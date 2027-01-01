-- Protopia: each person is asked for their own birthday, on Today; nobody is asked for someone else's on WhatsApp. One
-- person can't know everyone's. Telling the portal one on WhatsApp still works, and so does the data gaps page.
-- Takes back what 20270521900000 added to data_gaps_sweep and data_gap_group. It also turns the questions on: they were
-- paused on the live database until the pages that word them were there, so run it after the portal release.
-- Safe to run again.
begin;

create or replace function pg_temp.edit(p_fn text, p_done text, variadic p text[]) returns void language plpgsql as $$
declare f text := pg_get_functiondef(p_fn::regprocedure); i int;
begin
  if (left(p_done, 1) = '!') = (position(ltrim(p_done, '!') in f) = 0) then return; end if;
  for i in 1 .. array_length(p, 1) by 2 loop
    if position(p[i] in f) = 0 then raise exception '% differs: %', p_fn, p[i]; end if;
    f := replace(f, p[i], p[i + 1]);
  end loop;
  execute f;
end $$;

-- '!x': done once x is no longer there
select pg_temp.edit('private.data_gap_askers(public.data_gaps)', 'birthday', 'where not x.id = any (g.unknown_by)', 'where g.kind <> ''birthday'' and not x.id = any (g.unknown_by)');
select pg_temp.edit('private.data_gap_group(public.data_gaps,uuid)', '!birthday', ', ''birthday'')', ')', ' when ''birthday'' then 5', '');
select pg_temp.edit('private.data_gaps_sweep()', '!birthday',
  'd.kind = ''birthday'', coalesce(', 'coalesce(',
  '
       and not (d.kind = ''birthday'' and d.priority > 2)', '',
  'if v_in_hours then
    update public.whatsapp_team_asks q set status = ''closed''
      from public.data_gaps d where d.ask_id = q.id and d.kind = ''birthday'' and d.status = ''asked'' and d.asked_at < now() - interval ''20 hours'' and q.status = ''sent''
       and not exists (select 1 from public.data_gaps o where o.ask_id = q.id and o.kind <> ''birthday'' and o.status = ''asked'');
    update public.data_gaps d set status = ''open'', ask_id = null, asked_to = null, ask_after = now() + interval ''20 hours''
      from public.whatsapp_team_asks q where q.id = d.ask_id and q.status = ''closed'' and d.kind = ''birthday'' and d.status = ''asked'';
  end if;
  for g in', 'for g in');
select pg_temp.edit('private.birthday_gaps()', '!where false and (private.birthday_of(', 'where false and (private.birthday_of(', 'where (private.birthday_of(');

select private.data_gaps_refresh();
commit;
