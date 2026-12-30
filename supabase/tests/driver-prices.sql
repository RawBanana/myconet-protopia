-- What the driver charges (instance/migrations/20270506900000_protopia_driver_prices.sql): everyone here reads and asks, the team
-- sets prices, a stranger sees nothing. Needs the community's migrations too, so it isn't part of run.sh's core set.
\set ON_ERROR_STOP 1
begin;
create schema tests; create table tests.r (n serial, label text, pass boolean, got text); grant usage on schema tests to public; grant all on tests.r to public; grant usage on sequence tests.r_n_seq to public;
create function tests.ok(label text, pass boolean, got text default null) returns void language sql as $$ insert into tests.r (label, pass, got) values (label, coalesce(pass, false), left(got, 300)) $$;
create function tests.as_(u text) returns void language plpgsql as $$ begin perform set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-00000000000' || u, 'role', 'authenticated')::text, true), set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000' || u, true); end $$;
create function tests.try(q text) returns text language plpgsql as $$ declare r text; begin execute q into r; return r; exception when others then return 'ERR ' || sqlerrm; end $$;
insert into auth.users (id, email, raw_user_meta_data) values ('00000000-0000-0000-0000-00000000000a', 'a@example.test', '{"first_name":"Ada"}'), ('00000000-0000-0000-0000-00000000000d', 'd@example.test', '{"first_name":"Dot"}'), ('00000000-0000-0000-0000-00000000000e', 'e@example.test', '{"first_name":"Ned"}');
update public.user_profiles set role = 'admin', approved = true where id = '00000000-0000-0000-0000-00000000000a';
update public.user_profiles set role = 'member', approved = true where id = '00000000-0000-0000-0000-00000000000d';
update public.user_profiles set role = 'explorer', approved = false where id = '00000000-0000-0000-0000-00000000000e';
set local role authenticated;
select tests.as_('e');
select tests.ok('a stranger reads nothing', public.driver_prices_list() is null);
select tests.ok('a stranger can''t ask', x like 'ERR%', x) from tests.try($q$select public.driver_prices_act('{"action":"ask","what":"Airport"}')$q$) x;
select tests.as_('d');
select tests.ok('the table itself is closed', x like 'ERR%', x) from tests.try('select count(*) from public.driver_prices') x;
select tests.ok('a member asks', x like '%"ok": true%', x) from tests.try($q$select public.driver_prices_act('{"action":"ask","what":"  Bus   station ","kind":"trip"}')$q$) x;
select tests.ok('asking twice is one row', jsonb_array_length(public.driver_prices_list()) = 1) from tests.try($q$select public.driver_prices_act('{"action":"ask","what":"bus STATION"}')$q$) x;
select tests.ok('a member can''t set a price', x like 'ERR Only the team%', x) from tests.try($q$select public.driver_prices_act('{"action":"save","what":"Bus station","amount":1,"currency":"USD"}')$q$) x;
select tests.ok('nor on WhatsApp', x like 'ERR Only the team%', x) from tests.try($q$select private.hub_driver_set('bus station', 1, 'USD')$q$) x;
select tests.ok('asking on WhatsApp', x like 'on the list%', x) from tests.try($q$select private.hub_driver_ask('Fetch a parcel', 'fetch')$q$) x;
select tests.as_('a');
select tests.ok('the team sets it from WhatsApp, on the same row', x = 'saved' , x) from tests.try($q$select private.hub_driver_set('bus station', 20, 'USD', 'one_way', null, null, 'Sam')$q$) x;
select tests.ok('one row, with who asked', jsonb_array_length(l) = 2 and l->0->>'amount' = '20.00' and l->0->>'driver' = 'Sam' and l->0->>'asked_name' = 'Dot' and l->0->>'priced_on' is not null, l::text) from public.driver_prices_list() l;
select tests.ok('a later change keeps the rest', x = 'saved', x) from tests.try($q$select private.hub_driver_set('Bus station', 25, 'USD')$q$) x;
select tests.ok('kept', l->0->>'per' = 'one_way' and l->0->>'driver' = 'Sam' and l->0->>'amount' = '25.00', l::text) from public.driver_prices_list() l;
select tests.ok('no currency', x like 'ERR Colones or dollars?%', x) from tests.try($q$select public.driver_prices_act('{"action":"save","what":"Beach","amount":5}')$q$) x;
select tests.ok('no minus', x like 'ERR That price%', x) from tests.try($q$select public.driver_prices_act('{"action":"save","what":"Beach","amount":-5,"currency":"USD"}')$q$) x;
select tests.ok('no doubles', x like 'ERR %already on the list%', x) from tests.try($q$select public.driver_prices_act('{"action":"save","what":"bus station","driver":"sam","amount":5,"currency":"USD"}')$q$) x;
select tests.as_('d');
select tests.ok('asking for a known one', x like 'ERR There is already%', x) from tests.try($q$select public.driver_prices_act('{"action":"ask","what":"Bus station"}')$q$) x;
select tests.ok('a member can''t remove a price', x like 'ERR Only the team%', x) from tests.try(format($q$select public.driver_prices_act('{"action":"remove","id":"%s"}')$q$, public.driver_prices_list()->0->>'id')) x;
select tests.ok('but takes back their question', x like '%"ok": true%', x) from tests.try(format($q$select public.driver_prices_act('{"action":"remove","id":"%s"}')$q$, public.driver_prices_list()->1->>'id')) x;
reset role;
select tests.ok('members have all three on WhatsApp', count(*) = 3) from private.hub_actions where name like 'driver_price%' and who = 'member';
select case when pass then 'ok    ' else 'FAIL  ' end || label || case when pass then '' else '  -> ' || coalesce(got, '') end from tests.r order by n;
rollback;
