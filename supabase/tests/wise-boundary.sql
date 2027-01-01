-- Payments from Wise (instance/migrations/20270526900000_protopia_wise.sql): one payment counts once however often we hear of it, it is
-- recorded as what it is, every match can be taken back, and money that isn't a guest's is for admins only.
-- Needs the community's migrations. Made-up people and amounts only.
\set ON_ERROR_STOP 1
begin;
create schema tests; create table tests.r (n serial, label text, pass boolean, got text); grant usage, create on schema tests to public; grant all on tests.r to public; grant usage on sequence tests.r_n_seq to public;
create function tests.ok(label text, pass boolean, got text default null) returns void language sql as $$ insert into tests.r (label, pass, got) values (label, coalesce(pass, false), left(got, 600)) $$;
create function tests.try(q text) returns text language plpgsql volatile as $$ declare r text; begin execute q into r; return coalesce(r, 'null'); exception when others then return 'ERROR ' || sqlerrm; end $$;
create function tests.u(x text) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-00000000000' || x)::uuid $$;
create function tests.be(u text) returns void language sql as $$ select set_config('request.jwt.claims', json_build_object('sub', tests.u(u), 'role', 'authenticated')::text, true), set_config('request.jwt.claim.sub', tests.u(u)::text, true) $$;
create function tests.id(n int) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0001-' || lpad(n::text, 12, '0'))::uuid $$;
create function tests.stay(p_n int, p_first text, p_last text, p_stage text, p_total numeric, p_deposit numeric default null) returns void language plpgsql as $$
begin
  insert into public.stays (id, ref, stage, entered_via, check_in, check_out, total_amount, deposit_amount, hold_until) values (tests.id(p_n), '', p_stage, 'hand', current_date + 10, current_date + 30, p_total, p_deposit, case when p_stage = 'confirmed' then now() + interval '1 day' end);
  insert into public.stay_people (stay_id, is_booker, first_name, last_name) values (tests.id(p_n), true, p_first, p_last);
end $$;
create function tests.words(p text) returns text language sql security definer as $$ select private.wise_words(p) $$;
-- What a side of Wise tells us
create function tests.keep(p_source text, p_id text, p_amount numeric, p_sender text default null, p_more jsonb default '{}') returns uuid language sql volatile as $$
  select (public.wise_keep(jsonb_build_object('source', p_source, 'id', p_id, 'amount', p_amount, 'currency', 'USD', 'sender', p_sender, 'sender_words', tests.words(p_sender), 'at', now()) || p_more)).id $$;
create function tests.s(n int) returns public.stays language sql volatile as $$ select * from public.stays where id = tests.id(n) $$;
create function tests.paid(n int) returns text language sql volatile as $$ select coalesce(string_agg(amount::text || ' ' || currency || ' ' || source || case when checked_at is null then ' open' else '' end, ', ' order by created_at, amount), '') from public.stay_payments where stay_id = tests.id(n) $$;
insert into auth.users (id, email, raw_user_meta_data) select tests.u(x), x || '@example.test', json_build_object('first_name', n)::jsonb from (values ('1', 'Apple'), ('2', 'Beet'), ('3', 'Chive')) v(x, n);
update public.user_profiles set role = 'admin', approved = true where id = tests.u('1'); update public.user_profiles set role = 'member', approved = true where id = tests.u('2');
-- Chive leads a circle that hosts guests
update public.user_profiles set role = 'circle_lead', approved = true where id = tests.u('3');
create or replace function private.stays_host() returns boolean language sql stable security definer set search_path = '' as $$ select auth.uid() in ('00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000003') $$;
select tests.stay(1, 'Mango', 'Peel', 'confirmed', 900, 400), tests.stay(2, 'Lime', 'Zest', 'confirmed', 600, 300), tests.stay(3, 'Fig', 'Leaf', 'deposit_paid', 500), tests.stay(4, 'Kiwi', 'Skin', 'confirmed', 700, 350), tests.stay(5, 'Plum', 'Stone', 'confirmed', 800, 400), tests.stay(6, 'Date', 'Palm', 'confirmed', 450, 225);

-- The server's first touch, as the server
set local role service_role;
create temp table k (n int, id uuid);
insert into k values (1, tests.keep('webhook', '36454', 400, 'Mango Peel'));
select tests.ok('the server keeps a payment', (select id is not null from k where n = 1));
reset role;

-- One payment, heard four ways
select tests.ok('the same notice again is the same payment', tests.keep('webhook', '36454', 400, 'Mango Peel') = (select id from k where n = 1));
select tests.ok('the statement''s number is the same one', tests.keep('statement', 'TRANSFER-36454', 400, 'PEEL MANGO', '{"reference": "STAY-1"}') = (select id from k where n = 1));
select tests.ok('the balance''s word has no name and is the same money', tests.keep('balance', 'BNK-999999', 400) = (select id from k where n = 1));
select tests.ok('so is the email', tests.keep('email', 'mail-1', 400, 'Mango Peel') = (select id from k where n = 1));
select tests.ok('the message the payer wrote is added', (select reference = 'STAY-1' and seen ?& array['webhook', 'statement', 'balance', 'email'] from public.stay_incoming_payments where id = (select id from k where n = 1)));
select tests.ok('someone else''s same amount is another payment', tests.keep('webhook', '36455', 400, 'Lime Zest') <> (select id from k where n = 1));
select tests.ok('and two without a name stay two', tests.keep('balance', 'BNK-100001', 77) <> tests.keep('balance', 'BNK-100002', 77));
select tests.keep('webhook', '40001', 77, 'Ann One'), tests.keep('webhook', '40002', 77, 'Bob Two');
select tests.ok('each then gets its own name', (select count(*) = 2 and count(sender) = 2 from public.stay_incoming_payments where amount = 77));
select tests.ok('three days apart is not the same', tests.keep('webhook', '50001', 88, 'Ann One') <> tests.keep('activity', '50002', 88, 'Ann One', jsonb_build_object('at', now() - interval '3 days')));
select tests.ok('another currency is not the same', tests.keep('webhook', '50011', 89, 'Ann One') <> tests.keep('activity', '50012', 89, 'Ann One', '{"currency": "EUR"}'));
select tests.ok('what only fills in never makes one', tests.keep('activity', '60001', 55, 'Ann One', '{"only_fill": true}') is null and not exists (select 1 from public.stay_incoming_payments where amount = 55));
select tests.ok('nor does a payment sent back that we never had', tests.keep('webhook', '60002', 56, 'Ann One', '{"returned": true}') is null);

-- A deposit, then the rest
select tests.ok('the deposit counts', (public.wise_settle((select id from k where n = 1), tests.id(1), 'name', true)) @> '{"did": "made", "was": "confirmed", "stage": "deposit_paid"}' and tests.paid(1) = '400.00 USD wise' and (tests.s(1)).hold_until is null, tests.paid(1));
select tests.ok('twice is once', (public.wise_settle((select id from k where n = 1), tests.id(1), 'name', true)) @> '{"did": "nothing"}' and tests.paid(1) = '400.00 USD wise');
select tests.ok('it can''t go to another stay too', tests.try(format('select public.wise_settle(%L, %L, ''hand'', true)', (select id from k where n = 1), tests.id(2))) ~ 'ERROR.*matched already');
insert into k values (2, tests.keep('webhook', '36500', 499, 'Mango Peel'));
select public.wise_settle((select id from k where n = 2), tests.id(1), 'code', true);
select tests.ok('a little less than the rest is not fully paid', (tests.s(1)).stage = 'deposit_paid' and (select owed from private.stay_owed(tests.id(1))) = 1);
insert into k values (3, tests.keep('webhook', '36501', 1, 'Mango Peel'));
select public.wise_settle((select id from k where n = 3), tests.id(1), 'code', true);
select tests.ok('the last dollar makes it fully paid', (tests.s(1)).stage = 'fully_paid');
select public.wise_undo((select id from k where n = 3), tests.u('1'));
select tests.ok('taken back, it isn''t', (tests.s(1)).stage = 'deposit_paid' and (select count(*) from public.stay_payments where stay_id = tests.id(1)) = 2);
select tests.ok('and the portal won''t put it back by itself', tests.try(format('select public.wise_settle(%L, %L, ''code'', true)', (select id from k where n = 3), tests.id(1))) ~ 'ERROR.*person decides');
select tests.ok('a person can', (public.wise_settle((select id from k where n = 3), tests.id(1), 'hand', true, tests.u('1'))) @> '{"stage": "fully_paid"}');

-- The first payment taken back
insert into k values (4, tests.keep('webhook', '36600', 300, 'Lime Zest'));
select public.wise_settle((select id from k where n = 4), tests.id(2), 'name', true), public.wise_undo((select id from k where n = 4), tests.u('1'));
select tests.ok('back to waiting for the deposit, and the room is held two more days', (tests.s(2)).stage = 'confirmed' and (tests.s(2)).hold_until > now() + interval '47 hours' and tests.paid(2) = '');

-- Written down by hand before
insert into public.stay_payments (id, stay_id, source, method, amount, currency, checked_at) values (tests.id(301), tests.id(3), 'manual', 'wise', 200, 'USD', now() - interval '3 days');
insert into k values (5, tests.keep('webhook', '36700', 200, 'Fig Leaf'));
select tests.ok('money someone wrote down already is tied to it', (public.wise_settle((select id from k where n = 5), tests.id(3), 'name', true)) @> '{"did": "tied"}' and tests.paid(3) = '200.00 USD manual', tests.paid(3));
insert into k values (6, tests.keep('webhook', '36701', 200, 'Fig Leaf'));
select tests.ok('a second payment of the same amount does count', (public.wise_settle((select id from k where n = 6), tests.id(3), 'hand', true, tests.u('1'))) @> '{"did": "made"}' and tests.paid(3) ~ '200.00 USD manual' and tests.paid(3) ~ '200.00 USD wise', tests.paid(3));
select public.wise_undo((select id from k where n = 5), tests.u('1'));
select tests.ok('untied, what they wrote down stays', (select wise_seen is null and checked_at is not null and paid_on is null from public.stay_payments where id = tests.id(301)));
insert into public.stay_payments (stay_id, source, method, amount, currency, checked_at) values (tests.id(6), 'manual', 'cash', 100, 'USD', now());
insert into k values (7, tests.keep('webhook', '36702', 100, 'Date Palm'));
select tests.ok('cash is other money', (public.wise_settle((select id from k where n = 7), tests.id(6), 'hand', true, tests.u('1'))) @> '{"did": "made"}');

-- "I paid"
insert into public.stay_payments (id, stay_id, source, amount, currency, claimed_at) values (tests.id(401), tests.id(4), 'guest', 350, 'USD', now());
insert into k values (8, tests.keep('email', 'mail-8', 350, 'Kiwi Skin'));
select tests.ok('an email alone never counts as paid', (public.wise_settle((select id from k where n = 8), tests.id(4), 'name', false)) @> '{"did": "claimed"}' and tests.paid(4) = '350.00 USD guest open' and (tests.s(4)).stage = 'confirmed');
select tests.keep('webhook', '36800', 350, 'Kiwi Skin');
select tests.ok('once Wise itself says so, the same one counts', (public.wise_settle((select id from k where n = 8), tests.id(4), 'name', true)) @> '{"stage": "deposit_paid"}' and tests.paid(4) = '350.00 USD guest' and (select seen ?& array['email', 'webhook'] from public.stay_incoming_payments where id = (select id from k where n = 8)));
select public.wise_undo((select id from k where n = 8), tests.u('1'));
select tests.ok('taken back, they still say they paid', tests.paid(4) = '350.00 USD guest open' and (tests.s(4)).stage = 'confirmed' and (select claimed_at is not null and wise_seen is null from public.stay_payments where id = tests.id(401)));

-- Another currency
insert into k values (9, tests.keep('webhook', '36900', 370, 'Plum Stone', '{"currency": "EUR"}'));
select tests.ok('euros don''t count as dollars', tests.try(format('select public.wise_settle(%L, %L, ''hand'', true, %L)', (select id from k where n = 9), tests.id(5), tests.u('1'))) ~ 'ERROR.*how much it counts');
select public.wise_settle((select id from k where n = 9), tests.id(5), 'hand', true, tests.u('1'), 400);
select tests.ok('someone says what they count for, and what came in is kept', tests.paid(5) = '400.00 USD wise' and (select wise_seen @> '{"amount": 370, "currency": "EUR"}' from public.stay_payments where stay_id = tests.id(5)));

-- Sent back by Wise
select public.wise_undo((select id from k where n = 9), null, true);
select tests.ok('sent back, it no longer counts, and can''t be matched', tests.paid(5) = '' and (tests.s(5)).stage = 'confirmed' and tests.try(format('select public.wise_settle(%L, %L, ''hand'', true, %L, 400)', (select id from k where n = 9), tests.id(5), tests.u('1'))) ~ 'ERROR.*sent this money back');

-- Who sent it before
insert into k values (10, tests.keep('webhook', '37000', 20, 'Grandma Orchard')), (11, tests.keep('webhook', '37001', 21, 'Lotto Shop'));
select public.wise_settle((select id from k where n = 10), tests.id(5), 'hand', true, tests.u('1'), null, true), public.wise_aside((select id from k where n = 11), tests.u('1'), true);
select tests.ok('a sender someone matched is remembered', (select x->'senders' = '["grandma orchard"]' from jsonb_array_elements(public.wise_match_data()->'stays') x where x->>'id' = tests.id(5)::text) and public.wise_match_data()->'not_guests' = '["lotto shop"]');
select public.wise_undo((select id from k where n = 10), tests.u('1')), public.wise_undo((select id from k where n = 11), tests.u('1'));
select tests.ok('and forgotten when that is taken back', not exists (select 1 from public.wise_senders));

-- Who sees what
select public.wise_settle((select id from k where n = 7), tests.id(6), 'hand', true, tests.u('1'));
grant select on k to public;
set local role authenticated;
select tests.be('2');
select tests.ok('a member sees nothing', tests.try('select public.wise_board()') ~ 'ERROR.*Only admins' and (select count(*) = 0 from public.stay_incoming_payments));
select tests.be('3');
select tests.ok('who hosts guests sees guests'' payments, not the others', (select count(*) > 0 and bool_and(stay_id is not null) from public.stay_incoming_payments) and tests.try('select public.wise_board()') ~ 'ERROR.*Only admins');
select tests.be('1');
select tests.ok('an admin sees the list, the latest matches and the stays to pick from', (select jsonb_array_length(b->'waiting') > 3 and jsonb_array_length(b->'lately') >= 3 and jsonb_array_length(b->'stays') = 6 from public.wise_board() b), (public.wise_board())::text);
select tests.ok('not the senders or the reading, and not the server''s functions, even for an admin', tests.try('select count(*) from public.wise_senders') ~ 'ERROR.*denied' and tests.try('select count(*) from public.wise_reading') ~ 'ERROR.*denied'
  and tests.try('select public.wise_keep(''{}'')') ~ 'ERROR.*denied' and tests.try(format('select public.wise_settle(%L, %L, ''hand'', true)', tests.id(1), tests.id(1))) ~ 'ERROR.*denied' and tests.try(format('select public.wise_undo(%L)', tests.id(1))) ~ 'ERROR.*denied' and tests.try('select public.wise_match_data()') ~ 'ERROR.*denied');
select tests.ok('what Wise said can''t be changed from a browser', tests.try('update public.stay_incoming_payments set amount = 1 returning 1') ~ 'ERROR.*Only the server' and tests.try('update public.stay_incoming_payments set how = ''hand'' returning 1') ~ 'ERROR.*Only the server');
reset role; grant usage on schema tests to anon; set local role anon;
select tests.ok('nobody from outside', tests.try('select public.wise_board()') ~ 'ERROR.*denied' and tests.try('select count(*) from public.stay_incoming_payments') ~ 'ERROR.*denied');
reset role;

select case when pass then 'ok   ' else 'FAIL ' end || label || case when pass then '' else '  → ' || coalesce(got, '') end from tests.r order by n;
select count(*) filter (where pass) || ' of ' || count(*) || ' passed' from tests.r;
do $$ begin if exists (select 1 from tests.r where not pass) then raise exception 'wise: something is wrong'; end if; end $$;
rollback;
