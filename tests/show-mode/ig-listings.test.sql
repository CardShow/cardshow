-- Instagram listings, Phase 1 (20261219120000_ig_listings.sql). Run with ig-listings.test.sh.
-- Prints PASS or FAIL per check. Synthetic data only.
\set ON_ERROR_STOP 1
alter table sellers add column if not exists display_name text, add column if not exists instagram text;
alter table shows add column if not exists listed boolean default false;
\i ../../supabase/migrations/20261023120000_show_mode_sales.sql
\i ../../supabase/migrations/20261122120000_marketplace_listings.sql
\i ../../supabase/migrations/20261219120000_ig_listings.sql
\i ../../supabase/migrations/20261219120000_ig_listings.sql
do $$ begin if not exists (select 1 from pg_roles where rolname = 'authenticator') then
  create role authenticator login noinherit; end if; end $$;
grant anon, authenticated, service_role to authenticator;
alter role service_role bypassrls;
grant usage on schema public to anon, authenticated, service_role;
grant select on public.shows, public.show_sellers, public.sellers to anon, authenticated;
grant all on public.marketplace_settings to service_role;

insert into auth.users (id) values ('aaaaaaaa-0000-0000-0000-000000000001'), ('bbbbbbbb-0000-0000-0000-000000000002'),
  ('cccccccc-0000-0000-0000-000000000003');
insert into sellers (id, handle) values ('aaaaaaaa-0000-0000-0000-000000000001', 'dealer_a'),
  ('bbbbbbbb-0000-0000-0000-000000000002', 'dealer_b');
-- cccc… is an organizer / buyer with no sellers row
insert into shows (id, name, start_date, end_date) values ('show_a', 'Show A', current_date + 3, current_date + 4),
  ('show_b', 'Show B', current_date + 3, current_date + 4);
insert into show_sellers values ('show_a', 'aaaaaaaa-0000-0000-0000-000000000001', '12');
-- a listing import of dealer A's, written by the service role (Phase 2 does this)
insert into listing_imports (id, seller_id, source, external_id, caption, status)
values ('11111111-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'upload', null, 'Wemby PSA 10 $400 OBO', 'received');
insert into listing_import_images (import_id, idx, seller_id, storage_path)
values ('11111111-0000-0000-0000-000000000001', 0, 'aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001/x/original.jpg');
insert into listing_import_items (import_id, seller_id, player) values ('11111111-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'Victor Wembanyama');

\set ON_ERROR_STOP 0
create or replace function pg_temp.ok(p_name text, p_cond boolean) returns text language sql as $$
  select case when coalesce(p_cond, false) then 'PASS ' else 'FAIL ' end || p_name $$;
grant execute on function pg_temp.ok(text, boolean) to anon, authenticated, service_role;

-- ── Schema ───────────────────────────────────────────────────────────────────
select pg_temp.ok('01 card_captures takes entry_point instagram',
  (select pg_get_constraintdef(oid) ~ 'instagram' from pg_constraint where conname = 'card_captures_entry_point_check'));
select pg_temp.ok('02 auto-list switch starts off', (select value = 'false'::jsonb from marketplace_settings where key = 'ig_auto_list_enabled'));

set session authorization authenticator;
-- ── Dealer A starts verification ───────────────────────────────────────────
set role authenticated; set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select ig_start_verification('@Dealer_A.Cards') as r1 \gset
select pg_temp.ok('03 code returned, format CS-XXXXX', (:'r1'::jsonb->>'code') ~ '^CS-[A-HJKMNP-Z2-9]{5}$');
select (:'r1'::jsonb)->>'code' as code_a1 \gset
select pg_temp.ok('04 username stored lowercased without @', (select username = 'dealer_a.cards' from dealer_social_accounts));
select pg_temp.ok('05 code expires in ~48h', (select verify_code_expires_at between now() + interval '47 hours' and now() + interval '49 hours'
  from dealer_social_accounts where seller_id = auth.uid()));
select pg_temp.ok('06 hash column not readable by the dealer', not has_column_privilege('authenticated', 'dealer_social_accounts', 'verify_code_hash', 'select')
  and has_column_privilege('authenticated', 'dealer_social_accounts', 'username', 'select'));
select pg_temp.ok('07 ig_my_account shows code pending, not verified',
  (select (r->'account'->>'code_pending')::boolean and not (r->'account'->>'verified')::boolean from (select ig_my_account() r) x));
select pg_temp.ok('08 bad username refused', ig_start_verification('not a name!')->>'error' = 'bad_username');
-- a second start replaces the code
select ig_start_verification('dealer_a.cards') as r2 \gset
select (:'r2'::jsonb)->>'code' as code_a \gset
select pg_temp.ok('09 one active row after restarting', (select count(*) = 1 from dealer_social_accounts where revoked_at is null));
select pg_temp.ok('10 opt-in allowed before verification', ig_set_listing_options(true, false)->>'ok' = 'true');
select pg_temp.ok('11 auto-list refused before verification', ig_set_listing_options(true, true)->>'error' = 'not_verified');
select pg_temp.ok('12 dealer cannot call the completion function',
  not has_function_privilege('authenticated', 'ig_complete_verification_service(text,text,text)', 'execute'));
select pg_temp.ok('13 dealer cannot write accounts or imports directly',
  not has_table_privilege('authenticated', 'dealer_social_accounts', 'update')
  and not has_table_privilege('authenticated', 'dealer_social_accounts', 'insert')
  and not has_table_privilege('authenticated', 'listing_import_items', 'insert')
  and not has_table_privilege('authenticated', 'dealer_listing_defaults', 'insert'));

-- Dealer B starts a code for the same username (allowed: first to post wins)
set request.jwt.claim.sub = 'bbbbbbbb-0000-0000-0000-000000000002';
select ig_start_verification('dealer_a.cards') as rb \gset
select (:'rb'::jsonb)->>'code' as code_b \gset
select pg_temp.ok('14 dealer B sees only their own row', (select count(*) = 1 and bool_and(seller_id = auth.uid()) from dealer_social_accounts));
set request.jwt.claim.sub = 'cccccccc-0000-0000-0000-000000000003';
select pg_temp.ok('15 non-seller refused', ig_start_verification('someone')->>'error' = 'not_a_seller');
reset role;

-- ── The collector (service role) completes verification ───────────────────────
set role service_role;
select pg_temp.ok('16 old (replaced) code no longer matches', ig_complete_verification_service('dealer_a.cards', :'code_a1')->>'error' = 'no_match');
select pg_temp.ok('17 wrong poster does not match', ig_complete_verification_service('someone_else', :'code_a')->>'error' = 'no_match');
select pg_temp.ok('18 right poster + code verifies dealer A',
  ig_complete_verification_service('@Dealer_A.Cards', lower(:'code_a'), '1789')->>'seller_id' = 'aaaaaaaa-0000-0000-0000-000000000001');
select pg_temp.ok('19 code is single use', ig_complete_verification_service('dealer_a.cards', :'code_a')->>'error' = 'no_match');
select pg_temp.ok('20 dealer B''s code now refused: username taken', ig_complete_verification_service('dealer_a.cards', :'code_b')->>'error' = 'username_taken');
select pg_temp.ok('21 verified row: method code, hash cleared, ig id kept',
  (select verify_method = 'code' and verify_code_hash is null and ig_user_id = '1789' from dealer_social_accounts
    where seller_id = 'aaaaaaaa-0000-0000-0000-000000000001' and revoked_at is null));
reset role;

set role authenticated; set request.jwt.claim.sub = 'bbbbbbbb-0000-0000-0000-000000000002';
select pg_temp.ok('22 starting a code for a verified username refused', ig_start_verification('dealer_a.cards')->>'error' = 'username_taken');
select pg_temp.ok('23 dealer B cannot read dealer A''s imports', (select count(*) = 0 from listing_imports));
select pg_temp.ok('24 dealer B cannot see dealer A''s items', (select count(*) = 0 from listing_import_items));
reset role;

-- ── Expired code ─────────────────────────────────────────────────────────────
set role authenticated; set request.jwt.claim.sub = 'bbbbbbbb-0000-0000-0000-000000000002';
select ig_start_verification('dealer_b_ig') as rb2 \gset
select (:'rb2'::jsonb)->>'code' as code_b2 \gset
select pg_temp.ok('25 switching username revokes the old row', (select count(*) = 1 from dealer_social_accounts where revoked_at is null and username = 'dealer_b_ig'));
reset role; reset session authorization;
update dealer_social_accounts set verify_code_expires_at = now() - interval '1 minute' where username = 'dealer_b_ig';
set session authorization authenticator; set role service_role;
select pg_temp.ok('26 expired code refused', ig_complete_verification_service('dealer_b_ig', :'code_b2')->>'error' = 'code_expired');
reset role;

-- ── Options and revoke (dealer A) ───────────────────────────────────────────
set role authenticated; set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select pg_temp.ok('27 auto-list refused while the pilot switch is off', ig_set_listing_options(true, true)->>'error' = 'auto_list_unavailable');
select pg_temp.ok('28 auto-list needs opt-in', ig_set_listing_options(false, true)->>'error' = 'auto_list_needs_opt_in');
select pg_temp.ok('29 dealer A reads own import, image and item',
  (select count(*) from listing_imports) = 1 and (select count(*) from listing_import_images) = 1 and (select count(*) from listing_import_items) = 1);
reset role; reset session authorization;
update marketplace_settings set value = 'true'::jsonb where key = 'ig_auto_list_enabled';
set session authorization authenticator; set role authenticated; set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select pg_temp.ok('30 auto-list on with pilot switch + verified + opt-in', (ig_set_listing_options(true, true)->'account'->>'auto_list')::boolean);
select pg_temp.ok('31 ig_my_account: verified, opted in, auto-list available',
  (select (r->'account'->>'verified')::boolean and (r->'account'->>'listing_opt_in')::boolean and (r->>'auto_list_available')::boolean from (select ig_my_account() r) x));
select pg_temp.ok('32 revoke', ig_revoke()->>'revoked' = 'true');
select pg_temp.ok('33 after revoke: no active account, options off',
  (select count(*) = 0 from dealer_social_accounts where revoked_at is null)
  and (select bool_and(not listing_opt_in and not auto_list) from dealer_social_accounts));
select pg_temp.ok('34 options need an account', ig_set_listing_options(true, false)->>'error' = 'no_account');

-- ── Listing defaults ─────────────────────────────────────────────────────────
select pg_temp.ok('35 no delivery mode refused', set_listing_defaults(true, false, null, false, null)->>'error' = 'no_delivery');
select pg_temp.ok('36 negative shipping refused', set_listing_defaults(true, true, -5, false, null)->>'error' = 'bad_shipping');
select pg_temp.ok('37 pickup show not joined refused', set_listing_defaults(true, false, null, true, 'show_b')->>'error' = 'pickup_show_not_joined');
select pg_temp.ok('38 defaults saved', set_listing_defaults(false, true, 500, true, 'show_a')->>'ok' = 'true');
select pg_temp.ok('39 defaults read back', (select not accepts_offers and ship and flat_shipping_cents = 500 and pickup and pickup_show_id = 'show_a'
  from dealer_listing_defaults));
select pg_temp.ok('40a saving again', set_listing_defaults(true, false, 900, true, null)->>'ok' = 'true');
select pg_temp.ok('40b one row, shipping and pickup show cleared', (select count(*) = 1 and bool_and(flat_shipping_cents is null and pickup_show_id is null) from dealer_listing_defaults));
reset role;
set role authenticated; set request.jwt.claim.sub = 'bbbbbbbb-0000-0000-0000-000000000002';
select pg_temp.ok('41 dealer B cannot read dealer A''s defaults', (select count(*) = 0 from dealer_listing_defaults));
reset role;

-- ── Anon ─────────────────────────────────────────────────────────────────────
select pg_temp.ok('42 anon has no access to the new tables', not has_table_privilege('anon', 'dealer_social_accounts', 'select')
  and not has_table_privilege('anon', 'listing_imports', 'select') and not has_table_privilege('anon', 'listing_import_items', 'select')
  and not has_table_privilege('anon', 'dealer_listing_defaults', 'select'));
select pg_temp.ok('43 anon cannot call the functions', not has_function_privilege('anon', 'ig_start_verification(text)', 'execute')
  and not has_function_privilege('anon', 'set_listing_defaults(boolean,boolean,integer,boolean,text)', 'execute')
  and not has_function_privilege('anon', 'ig_my_account()', 'execute'));
reset session authorization;
