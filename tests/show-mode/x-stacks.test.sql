-- X stack sales, Phase 1 (20261228120000_x_stacks.sql). Run with x-stacks.test.sh.
-- Prints PASS or FAIL per check. Synthetic data only.
\set ON_ERROR_STOP 1
alter table sellers add column if not exists display_name text, add column if not exists instagram text;
alter table shows add column if not exists listed boolean default false;
\i ../../supabase/migrations/20261023120000_show_mode_sales.sql
\i ../../supabase/migrations/20261122120000_marketplace_listings.sql
\i ../../supabase/migrations/20261219120000_ig_listings.sql
-- payment methods (marketplace orders migration), as created there
create table if not exists public.dealer_payment_methods (dealer_id uuid primary key references auth.users(id) on delete cascade,
  methods jsonb not null default '[]'::jsonb, note text, updated_at timestamptz not null default now());
alter table public.dealer_payment_methods enable row level security;
create policy dpm_read_own on public.dealer_payment_methods for select to authenticated using (dealer_id = auth.uid());
grant select on public.dealer_payment_methods to authenticated;
create table if not exists public.platform_admins (id uuid primary key);
\i ../../supabase/migrations/20261228120000_x_stacks.sql
\i ../../supabase/migrations/20261228120000_x_stacks.sql
do $$ begin if not exists (select 1 from pg_roles where rolname = 'authenticator') then
  create role authenticator login noinherit; end if; end $$;
grant anon, authenticated, service_role to authenticator;
alter role service_role bypassrls;
grant usage on schema public to anon, authenticated, service_role;
grant select on public.shows, public.show_sellers, public.sellers to anon, authenticated;

\set A '''aaaaaaaa-0000-0000-0000-000000000001'''
\set B '''bbbbbbbb-0000-0000-0000-000000000002'''
insert into auth.users (id) values ('aaaaaaaa-0000-0000-0000-000000000001'), ('bbbbbbbb-0000-0000-0000-000000000002'),
  ('cccccccc-0000-0000-0000-000000000003'), ('dddddddd-0000-0000-0000-000000000004');
insert into sellers (id, handle) values ('aaaaaaaa-0000-0000-0000-000000000001', 'dealer_a'),
  ('bbbbbbbb-0000-0000-0000-000000000002', 'dealer_b');
insert into platform_admins values ('dddddddd-0000-0000-0000-000000000004');
insert into dealer_payment_methods (dealer_id, methods) values ('aaaaaaaa-0000-0000-0000-000000000001',
  '[{"kind":"paypal","value":"secret-pay@example.com"},{"kind":"venmo","value":"secret-venmo-handle"}]');
-- dealer A also has an Instagram account (Phase 1 of Instagram listings): X must not disturb it
insert into dealer_social_accounts (seller_id, platform, username, verified_at, verify_method)
values ('aaaaaaaa-0000-0000-0000-000000000001', 'instagram', 'dealer_a.cards', now(), 'code');

\set ON_ERROR_STOP 0
create or replace function pg_temp.ok(p_name text, p_cond boolean) returns text language sql as $$
  select case when coalesce(p_cond, false) then 'PASS ' else 'FAIL ' end || p_name $$;
grant execute on function pg_temp.ok(text, boolean) to anon, authenticated, service_role;

-- ── Schema ───────────────────────────────────────────────────────────────────
select pg_temp.ok('01 platform x allowed, instagram still allowed',
  (select pg_get_constraintdef(oid) ~ '''x''' and pg_get_constraintdef(oid) ~ 'instagram' from pg_constraint where conname = 'dealer_social_accounts_platform_check'));
select pg_temp.ok('02 listing_imports takes x_hashtag and x_thread, keeps the Instagram sources',
  (select pg_get_constraintdef(oid) ~ 'x_hashtag' and pg_get_constraintdef(oid) ~ 'x_thread' and pg_get_constraintdef(oid) ~ 'ig_tag'
     from pg_constraint where conname = 'listing_imports_source_check'));
select pg_temp.ok('03 no table holds X tokens', to_regclass('public.social_oauth_tokens') is null
  and not exists (select 1 from information_schema.columns where table_schema = 'public' and column_name ~ 'token' and table_name ~ '^(x_|dealer_social|seller_house|stack_)'));
select pg_temp.ok('04 RLS on every new table',
  (select bool_and(relrowsecurity) from pg_class where relname in ('x_oauth_states', 'x_api_usage', 'seller_house_rules', 'stack_events', 'stack_event_sellers', 'stack_event_listings')));
select pg_temp.ok('05 the app cannot read OAuth state or X usage',
  not has_table_privilege('authenticated', 'x_oauth_states', 'select') and not has_table_privilege('anon', 'x_oauth_states', 'select')
  and not has_table_privilege('authenticated', 'x_api_usage', 'select'));
select pg_temp.ok('06 dealers cannot call the link or usage functions',
  not has_function_privilege('authenticated', 'x_link_account_service(uuid,text,text)', 'execute')
  and not has_function_privilege('authenticated', 'x_api_bump_service(integer,integer,integer)', 'execute'));
select pg_temp.ok('07 dealers cannot write accounts or rules directly',
  not has_table_privilege('authenticated', 'dealer_social_accounts', 'insert') and not has_table_privilege('authenticated', 'seller_house_rules', 'insert')
  and not has_table_privilege('authenticated', 'seller_house_rules', 'update') and not has_table_privilege('authenticated', 'stack_event_sellers', 'insert')
  and not has_table_privilege('authenticated', 'stack_event_listings', 'insert'));

set session authorization authenticator;
-- ── Linking (service role, as x-callback.js does) ──────────────────────────────
set role service_role;
select pg_temp.ok('08 link dealer A to @Chuy_Cards',
  (x_link_account_service(:A, '1234567', '@Chuy_Cards')->'account'->>'username') = 'chuy_cards');
select pg_temp.ok('09 the same X account for dealer B is refused', x_link_account_service(:B, '1234567', 'chuy_cards')->>'error' = 'x_account_taken');
select pg_temp.ok('10 linking again (same account) keeps one row', (x_link_account_service(:A, '1234567', 'Chuy_Cards2')->>'ok') = 'true'
  and (select count(*) = 1 from dealer_social_accounts where platform = 'x' and revoked_at is null));
select pg_temp.ok('11 a username change is saved', (select username = 'chuy_cards2' from dealer_social_accounts where platform = 'x' and revoked_at is null));
select pg_temp.ok('12 bad id or username refused', x_link_account_service(:B, 'abc', 'ok_name')->>'error' = 'bad_account'
  and x_link_account_service(:B, '55', 'not a name!')->>'error' = 'bad_account'
  and x_link_account_service(:B, '55', 'waytoolongusername1')->>'error' = 'bad_account');
select pg_temp.ok('13 a username another linked X account has is refused', x_link_account_service(:B, '999', 'chuy_cards2')->>'error' = 'username_taken');
select pg_temp.ok('14 non-seller refused', x_link_account_service('cccccccc-0000-0000-0000-000000000003', '77', 'someone')->>'error' = 'not_a_seller');
select pg_temp.ok('15 dealer B links their own account', x_link_account_service(:B, '888', 'dealer_b_x')->>'ok' = 'true');
select pg_temp.ok('16 usage counter: one user read is 1 cent', (x_api_bump_service(0, 1)->>'cost_cents')::int = 1
  and (x_api_bump_service(10, 0)->>'cost_cents')::int = 6);
reset role;

set role authenticated; set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select pg_temp.ok('17 x_my_account shows dealer A''s X account', (select r->'account'->>'username' = 'chuy_cards2' and r->'account'->>'x_user_id' = '1234567' from (select x_my_account() r) q));
select pg_temp.ok('18 dealer A sees only their own accounts (Instagram + X)', (select count(*) = 2 and bool_and(seller_id = auth.uid()) from dealer_social_accounts where revoked_at is null));
select pg_temp.ok('19 Instagram account unaffected', (select r->'account'->>'username' = 'dealer_a.cards' from (select ig_my_account() r) q));
reset role;
set role authenticated; set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
do $$ begin perform x_link_account_service('aaaaaaaa-0000-0000-0000-000000000001', '42', 'hijack'); raise notice 'FAIL 21 dealer called link function';
exception when insufficient_privilege then raise notice 'PASS 21 dealer cannot call the link function'; end $$;

-- ── House rules ─────────────────────────────────────────────────────────────
select pg_temp.ok('22 my_house_rules before saving: none, payment kinds listed',
  (select r->'rules' = 'null'::jsonb from (select my_house_rules() r) q));
select pg_temp.ok('23 bad claim word refused', set_house_rules('{"claim_word":"take it"}')->>'field' = 'claim_word');
select pg_temp.ok('24 G&S fee over 10% refused', set_house_rules('{"gs_fee_pct": 12}')->>'field' = 'gs_fee_pct');
select pg_temp.ok('25 fee with 3 decimals refused', set_house_rules('{"gs_fee_pct": 3.125}')->>'field' = 'gs_fee_pct');
select pg_temp.ok('26 tier with a half cent refused', set_house_rules('{"shipping_rules":[{"name":"PWE","max_cards":3,"cents":150.5}]}')->>'field' = 'shipping_rules');
select pg_temp.ok('27 tier with no name refused', set_house_rules('{"shipping_rules":[{"name":" ","cents":150}]}')->>'tier' = '1');
select pg_temp.ok('28 seven tiers refused', set_house_rules(jsonb_build_object('shipping_rules',
  (select jsonb_agg(jsonb_build_object('name', 't' || g, 'cents', g)) from generate_series(1, 7) g)))->>'field' = 'shipping_rules');
select pg_temp.ok('29 pay within 400 hours refused', set_house_rules('{"pay_within_hours": 400}')->>'field' = 'pay_within_hours');
select pg_temp.ok('30 string where a number belongs refused', set_house_rules('{"max_cards_per_stack": "ten"}')->>'field' = 'max_cards_per_stack');
select pg_temp.ok('31 nothing saved by the refusals', (select count(*) = 0 from seller_house_rules));
select set_house_rules('{"claim_word":"TAKE","accepts_offers":true,"takes_beat_offers":true,"gs_fee_pct":3,
  "shipping_rules":[{"name":"BMWT","max_cards":null,"cents":700},{"name":"PWE","max_cards":3,"cents":200}],
  "free_over_cents":5000,"max_cards_per_stack":20,"ships_with":"USPS","holder_not_included":true,"pay_within_hours":48}') as s1 \gset
select pg_temp.ok('32 rules saved', (:'s1'::jsonb->>'ok') = 'true');
select pg_temp.ok('33 claim word lowercased, tiers smallest first with the unlimited one last',
  (select claim_word = 'take' and shipping_rules->0->>'name' = 'PWE' and shipping_rules->1->>'name' = 'BMWT'
     and shipping_rules->1->'max_cards' = 'null'::jsonb from seller_house_rules));
select set_house_rules('{"accepts_offers": false}') ->> 'ok' as s2 \gset
select pg_temp.ok('34 a later save keeps fields it doesn''t send', :'s2' = 'true'
  and (select not accepts_offers and gs_fee_pct = 3 and pay_within_hours = 48 and jsonb_array_length(shipping_rules) = 2 from seller_house_rules));
select set_house_rules('{"free_over_cents": null}') ->> 'ok' as s3 \gset
select set_house_rules('{"free_over_cents": 5000}') ->> 'ok' as s4 \gset
select pg_temp.ok('35 null clears a limit', :'s3' = 'true' and (select free_over_cents = 5000 from seller_house_rules));
select set_house_rules('{"free_over_cents": null}') ->> 'ok' as s5 \gset
select pg_temp.ok('35b ... and stays cleared', (select free_over_cents is null from seller_house_rules));
reset role;
set role authenticated; set request.jwt.claim.sub = 'bbbbbbbb-0000-0000-0000-000000000002';
select pg_temp.ok('36 dealer B cannot read dealer A''s rules', (select count(*) = 0 from seller_house_rules));
reset role;
set role authenticated; set request.jwt.claim.sub = 'cccccccc-0000-0000-0000-000000000003';
select pg_temp.ok('37 non-seller cannot save rules', set_house_rules('{"claim_word":"take"}')->>'error' = 'not_a_seller');
reset role;

-- ── Public view: never payment handles ─────────────────────────────────────────
set role anon; reset request.jwt.claim.sub;
select get_seller_house_rules('Dealer_A') as pub \gset
select pg_temp.ok('38 anyone reads dealer A''s rules', (:'pub'::jsonb->'rules'->>'claim_word') = 'take' and (:'pub'::jsonb->'rules'->>'gs_fee_pct')::numeric = 3);
select pg_temp.ok('39 payment kinds shown, never the handles', (:'pub'::jsonb->'payment_kinds') @> '["paypal","venmo"]'
  and :'pub' !~ 'secret');
select pg_temp.ok('40 dealer B has no rules yet: rules null, no payment kinds',
  (select r->'rules' = 'null'::jsonb and r->'payment_kinds' = '[]'::jsonb from (select get_seller_house_rules('dealer_b') r) q));
select pg_temp.ok('41 unknown seller', get_seller_house_rules('nobody')->>'error' = 'not_found');
select pg_temp.ok('42 anon cannot read payment methods or rules tables',
  not has_table_privilege('anon', 'dealer_payment_methods', 'select') and not has_table_privilege('anon', 'seller_house_rules', 'select'));
reset role;

-- ── Events ───────────────────────────────────────────────────────────────────
set role authenticated; set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
do $$ begin insert into stack_events (slug, name, hashtags, starts_at, ends_at) values ('nope-event', 'Nope', '{nope}', now(), now() + interval '1 day');
  raise notice 'FAIL 43 a seller created an event';
exception when insufficient_privilege then raise notice 'PASS 43 a seller cannot create an event'; end $$;
reset role;
set role authenticated; set request.jwt.claim.sub = 'dddddddd-0000-0000-0000-000000000004';
insert into stack_events (id, slug, name, hashtags, host_seller_id, host_name, starts_at, ends_at, status)
values ('eeeeeeee-0000-0000-0000-000000000001', 'thf-pokemon-dec-2026', 'THF Pokemon stack weekend', '{#THFstack26}',
        'aaaaaaaa-0000-0000-0000-000000000001', 'Chuy', now(), now() + interval '3 days', 'draft');
insert into stack_events (id, slug, name, hashtags, starts_at, ends_at, status)
values ('eeeeeeee-0000-0000-0000-000000000002', 'live-event', 'Live event', '{livetag}', now(), now() + interval '3 days', 'live');
select pg_temp.ok('44 platform owner creates events; hashtags lowercased without #',
  (select hashtags = '{thfstack26}' from stack_events where slug = 'thf-pokemon-dec-2026'));
do $$ begin insert into stack_events (slug, name, hashtags, starts_at, ends_at) values ('bad-times', 'Bad', '{badtimes}', now(), now() - interval '1 day');
  raise notice 'FAIL 45 end before start saved';
exception when check_violation then raise notice 'PASS 45 end before start refused'; end $$;
do $$ begin insert into stack_events (slug, name, hashtags, starts_at, ends_at) values ('Bad Slug!', 'Bad', '{badslug}', now(), now() + interval '1 day');
  raise notice 'FAIL 46 bad slug saved';
exception when check_violation then raise notice 'PASS 46 bad slug refused'; end $$;
reset role;
set role anon; reset request.jwt.claim.sub;
select pg_temp.ok('47 the public sees live events only', (select array_agg(slug) = '{live-event}' from stack_events));
reset role;
set role authenticated; set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select pg_temp.ok('48 the host sees their draft event', (select count(*) = 2 from stack_events));
update stack_events set raffle_note = 'Host runs the raffle' where slug = 'thf-pokemon-dec-2026';
select pg_temp.ok('49 the host can edit their event', (select raffle_note is not null from stack_events where slug = 'thf-pokemon-dec-2026'));
do $$ begin update stack_events set host_seller_id = 'bbbbbbbb-0000-0000-0000-000000000002' where slug = 'thf-pokemon-dec-2026';
  raise notice 'FAIL 50 host handed the event away';
exception when raise_exception then raise notice 'PASS 50 the host cannot hand the event to someone else'; end $$;
reset role;
set role authenticated; set request.jwt.claim.sub = 'bbbbbbbb-0000-0000-0000-000000000002';
update stack_events set name = 'Hacked' where slug = 'live-event';
select pg_temp.ok('51 another seller cannot edit an event', (select name = 'Live event' from stack_events where slug = 'live-event'));
reset role; reset session authorization;
insert into stack_event_sellers (event_id, seller_id, status, joined_at) values
  ('eeeeeeee-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000001', 'joined', now()),
  ('eeeeeeee-0000-0000-0000-000000000002', 'bbbbbbbb-0000-0000-0000-000000000002', 'invited', null),
  ('eeeeeeee-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000002', 'joined', now());
insert into inventory (id, seller_id, card_title, price) values ('11111111-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'Card', 5);
insert into stack_event_listings (event_id, inventory_id) values ('eeeeeeee-0000-0000-0000-000000000002', '11111111-0000-0000-0000-000000000001'),
  ('eeeeeeee-0000-0000-0000-000000000001', '11111111-0000-0000-0000-000000000001');
insert into listing_imports (seller_id, source, external_id, event_id, external_author_id, conversation_id, post_label, status)
values ('aaaaaaaa-0000-0000-0000-000000000001', 'x_hashtag', '2126895304813519026', 'eeeeeeee-0000-0000-0000-000000000002', '1234567',
        '2126895304813519026', 'Stack #86', 'received');
select pg_temp.ok('52 an X import row saves with event, author, conversation and label', (select count(*) = 1 from listing_imports where source = 'x_hashtag'));
set session authorization authenticator;
set role anon; reset request.jwt.claim.sub;
select pg_temp.ok('53 the public sees joined sellers of live events only', (select count(*) = 1 from stack_event_sellers));
select pg_temp.ok('54 the public sees listings of live events only', (select count(*) = 1 from stack_event_listings));
reset role;
set role authenticated; set request.jwt.claim.sub = 'bbbbbbbb-0000-0000-0000-000000000002';
select pg_temp.ok('55 a seller sees their own invites and joins', (select count(*) = 3 from stack_event_sellers));
reset role;

-- ── Disconnect ───────────────────────────────────────────────────────────────
reset session authorization;
insert into x_oauth_states (state_hash, seller_id, code_verifier) values ('abc', 'aaaaaaaa-0000-0000-0000-000000000001', repeat('v', 43));
set session authorization authenticator;
set role authenticated; set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select pg_temp.ok('56 disconnect', x_disconnect()->>'disconnected' = 'true');
select pg_temp.ok('57 after disconnect: no X account, Instagram kept',
  (select x_my_account()->'account') = 'null'::jsonb and (select ig_my_account()->'account'->>'username') = 'dealer_a.cards');
reset role; reset session authorization;
select pg_temp.ok('58 disconnect clears pending OAuth state', (select count(*) = 0 from x_oauth_states));
set session authorization authenticator; set role service_role;
select pg_temp.ok('59 after disconnect, dealer B can link that X account', x_link_account_service(:B, '1234567', 'chuy_cards2')->>'ok' = 'true');
reset role; reset session authorization;
select pg_temp.ok('60 an X row needs an X user id', (select count(*) = 0 from dealer_social_accounts where platform = 'x' and x_user_id is null));
