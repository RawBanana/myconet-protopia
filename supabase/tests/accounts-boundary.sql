-- Accounts (instance/migrations/20270407900000_protopia_accounts.sql): who sees and changes them, no secrets, a history that
-- stays. Needs the community's migrations too, so it isn't part of run.sh's core set. Made-up people and accounts only.
\set ON_ERROR_STOP 1
begin;
create schema tests; create table tests.r (n serial, label text, pass boolean, got text); grant usage on schema tests to public; grant all on tests.r to public; grant usage on sequence tests.r_n_seq to public;
create function tests.ok(label text, pass boolean, got text default null) returns void language sql as $$ insert into tests.r (label, pass, got) values (label, coalesce(pass, false), left(got, 300)) $$;
-- What a call answers, or its error in words
create function tests.try(q text) returns text language plpgsql volatile as $$ declare r text; begin execute q into r; return coalesce(r, 'null'); exception when others then return 'ERROR ' || sqlerrm; end $$;
create function tests.be(u text) returns void language sql as $$ select set_config('request.jwt.claims', case when u = '' then '' else json_build_object('sub', '00000000-0000-0000-0000-00000000000' || u, 'role', 'authenticated')::text end, true), set_config('request.jwt.claim.sub', case when u = '' then '' else '00000000-0000-0000-0000-00000000000' || u end, true) $$;
insert into auth.users (id, email, raw_user_meta_data) select ('00000000-0000-0000-0000-00000000000' || x)::uuid, x || '@example.test', json_build_object('first_name', n)::jsonb
  from (values ('a', 'Ada'), ('b', 'Bo'), ('c', 'Cy'), ('d', 'Di'), ('e', 'Eli')) v(x, n);
update public.user_profiles set role = 'admin', approved = true where id = '00000000-0000-0000-0000-00000000000a';
update public.user_profiles set role = 'member', approved = true where id::text ~ '[bde]$';
update public.user_profiles set role = 'circle_lead', approved = true where id = '00000000-0000-0000-0000-00000000000c';
set local role authenticated;

-- Admin adds; everyone else is kept out
select tests.be('a');
select tests.ok('admin adds', tests.try($q$select public.account_save('{"name":" Camp site ","category":"listing","login_name":"camp@example.test","login_with":"password","owner_id":"00000000-0000-0000-0000-00000000000d","mfa":"on","mfa_kind":"app","mfa_id":"00000000-0000-0000-0000-00000000000e","note":"Answer requests within a day"}')$q$) !~ 'ERROR');
select tests.ok('second account', tests.try($q$select public.account_save('{"name":"Domain","category":"website"}')$q$) !~ 'ERROR');
select tests.ok('same name twice', tests.try($q$select public.account_save('{"name":"camp SITE"}')$q$) ~ 'already an account');
select (x->>'id') as camp from jsonb_array_elements(public.accounts_board()->'accounts') x where x->>'name' = 'Camp site' \gset
select (x->>'id') as dom from jsonb_array_elements(public.accounts_board()->'accounts') x where x->>'name' = 'Domain' \gset
select tests.ok('what is missing', (select x->'missing' from jsonb_array_elements(public.accounts_board()->'accounts') x where x->>'id' = :'camp') = '["backup","password","recovery"]', (public.accounts_board()->'accounts')::text);
select tests.ok('the list has no login', public.accounts_board()::text !~ 'camp@example');
select tests.be('b');
select tests.ok('a member sees nothing', public.accounts_board() is null);
select tests.ok('a member can''t open', tests.try(format('select public.account_read(array[%L]::uuid[])', :'camp')) ~ 'ERROR');
select tests.ok('a member can''t save', tests.try($q$select public.account_save('{"name":"x"}')$q$) ~ 'ERROR');
select tests.ok('a member can''t read the history', tests.try(format('select public.account_history(%L)', :'camp')) ~ 'ERROR' and tests.try('select public.account_history()') ~ 'ERROR');
select tests.ok('a member can''t let anyone in', tests.try($q$select public.account_access('00000000-0000-0000-0000-00000000000b', 'edit')$q$) ~ 'ERROR');
select tests.ok('a member can''t check', tests.try(format('select public.account_checked(%L)', :'camp')) ~ 'ERROR');
select tests.ok('no table directly', tests.try('select count(*) from public.' || t) ~ 'ERROR', t) from unnest(array['shared_accounts', 'shared_account_access', 'shared_account_log']) t;
select tests.ok('no helper directly', tests.try('select private.account_log(null, null, ''opened'')') ~ 'ERROR');
select tests.be('c');
select tests.ok('a circle lead sees nothing', public.accounts_board() is null);
select tests.be('');
select tests.ok('signed out sees nothing', public.accounts_board() is null and tests.try(format('select public.account_read(array[%L]::uuid[])', :'camp')) ~ 'ERROR' and tests.try('select public.account_history()') ~ 'ERROR');
reset role; set local role anon;
select tests.ok('visitors can''t call it', tests.try('select public.accounts_board()') ~ 'ERROR');
reset role; set local role authenticated;

-- Named on one account
select tests.be('d');
select tests.ok('the owner sees theirs only', public.accounts_board()->>'role' = 'named' and jsonb_array_length(public.accounts_board()->'accounts') = 1 and public.accounts_board()->'people' = 'null');
select tests.ok('the owner opens it, not another', tests.try(format('select public.account_read(array[%L, %L]::uuid[])', :'camp', :'dom')) ~ 'camp@example.*' and tests.try(format('select public.account_read(array[%L]::uuid[])', :'dom')) ~ 'ERROR');
select tests.ok('the owner can''t change it', tests.try(format('select public.account_save(%L)', json_build_object('id', :'camp', 'note', 'x'))) ~ 'ERROR');

-- Let in
select tests.be('a');
select public.account_access('00000000-0000-0000-0000-00000000000b', 'see');
select tests.be('b');
select tests.ok('someone let in sees all', jsonb_array_length(public.accounts_board()->'accounts') = 2 and public.accounts_board()->'access' = 'null');
select tests.ok('but doesn''t change', tests.try(format('select public.account_save(%L)', json_build_object('id', :'camp', 'note', 'x'))) ~ 'ERROR');
select tests.ok('nor see who was let in', tests.try('select public.account_history()') ~ 'ERROR' and tests.try(format('select public.account_history(%L)', :'camp')) !~ 'ERROR');
select public.account_read(array[:'camp']::uuid[]), public.account_read(array[:'camp']::uuid[]), public.account_read(array[:'camp']::uuid[], 'password');
select tests.be('a'); select public.account_access('00000000-0000-0000-0000-00000000000b', 'edit'); select tests.be('b');
select tests.ok('an editor changes', tests.try(format('select public.account_save(%L)', json_build_object('id', :'camp', 'owner_name', 'Someone outside', 'owner_id', null, 'cost', 12.5, 'cost_every', 'month'))) !~ 'ERROR');
select tests.ok('only what was sent', (select x->>'login_name' = 'camp@example.test' and x->>'owner' = 'Someone outside' and (x->>'cost')::numeric = 12.5 and x->>'mfa_holder' = 'Eli' from jsonb_array_elements(public.account_read(array[:'camp']::uuid[])) x));
select tests.ok('an older copy is refused', tests.try(format('select public.account_save(%L)', json_build_object('id', :'camp', 'note', 'x', 'updated_at', '2026-01-01T00:00:00Z'))) ~ 'Someone changed');
select tests.ok('an editor can''t let anyone in', tests.try($q$select public.account_access('00000000-0000-0000-0000-00000000000c', 'see')$q$) ~ 'ERROR');

-- No secrets
select tests.ok('refused: ' || t, tests.try(format('select public.account_save(%L)', json_build_object('id', :'dom', 'note', t))) ~ 'looks like it holds')
  from unnest(array['password: hunter2!', 'The password is Sunshine', 'contraseña: gatoazul', 'pin = 4821', 'recovery code: ab12-cd34', 'otpauth://totp/x?secret=ABC', 'sk_live_abcdefghijklmnop1234', 'JBSW Y3DP EHPK 3PXP', '1234 5678, 2345 6789, 3456 7890', 'https://ada:pw@example.test', 'https://send.bitwarden.com/#abc']) t;
select tests.ok('fine: ' || t, tests.try(format('select public.account_save(%L)', json_build_object('id', :'dom', 'note', t))) !~ 'ERROR', tests.try(format('select public.account_save(%L)', json_build_object('id', :'dom', 'note', t))))
  from unnest(array['The password is in the password manager, under Websites', 'Ada has the recovery codes', 'Codes come by text to the phone in the office, +506 8000 0000', 'Renewed every year in March 2027', 'Second step: the code is on Ada''s phone', 'Password reset goes to camp@example.test']) t;
select tests.ok('a link without https', tests.try(format('select public.account_save(%L)', json_build_object('id', :'dom', 'vault_url', 'javascript:alert(1)'))) ~ 'https');
select tests.ok('a vault link is fine', tests.try(format('select public.account_save(%L)', json_build_object('id', :'dom', 'vault_url', 'https://vault.bitwarden.com/#/vault?itemId=6735c6d8-44d1-4ebc-b1d0-fe6c6981bbe6'))) !~ 'ERROR');
select public.account_checked(:'dom');

-- The history
select tests.ok('opened once, password on top', (select count(*) filter (where x->>'kind' = 'opened') = 1 and count(*) filter (where x->>'kind' = 'password') = 1 from jsonb_array_elements(public.account_history(:'camp')) x where x->>'by_name' = 'Bo'), public.account_history(:'camp')::text);
select tests.ok('before and after', (select bool_or(x->'detail'->'owner' = '["Di", "Someone outside"]') from jsonb_array_elements(public.account_history(:'camp')) x));
select tests.be('a');
select tests.ok('letting in is written down', (select count(*) = 2 from jsonb_array_elements(public.account_history()) x where x->>'kind' = 'access'));
select public.account_save(jsonb_build_object('id', :'dom', 'status', 'closed'));
select tests.ok('closing says so', public.account_history(:'dom')->0->>'kind' = 'closed');
reset role;
select tests.ok('nobody edits the history', tests.try('update public.shared_account_log set by_name = ''x''') ~ 'ERROR' and tests.try('delete from public.shared_account_log') ~ 'ERROR' and tests.try('truncate public.shared_account_log') ~ 'ERROR');
select tests.ok('the table itself refuses a secret', tests.try($q$insert into public.shared_accounts (name, note) values ('Bank', 'password: hunter2') returning id::text$q$) ~ 'no_secrets');
select tests.ok('leaving: the holder of the codes', (select bool_or(kind = 'account' and title = 'Camp site (second step)') from private.holds('00000000-0000-0000-0000-00000000000e')));
select tests.be('c');
select tests.ok('leaving: not shown to who can''t see accounts', not exists (select 1 from private.holds('00000000-0000-0000-0000-00000000000e') where kind = 'account'));
select tests.be('');
delete from public.user_profiles where id = '00000000-0000-0000-0000-00000000000e';
select tests.ok('a person can go, the history stays', (select mfa_id is null from public.shared_accounts where id = :'camp') and exists (select 1 from public.shared_account_log where by_name = 'Bo'));

select case when pass then 'pass  ' else 'FAIL  ' end || label || case when pass then '' else '  ' || coalesce(got, '') end from tests.r order by n;
select count(*) filter (where pass) || '|' || count(*) filter (where not pass) from tests.r;
rollback;
