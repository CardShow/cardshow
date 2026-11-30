-- Seller MCP Phase 4: trades, buys, Snap & Log captures. Run with mcp-seller-phase4.test.sh (after the Phase 3 and 3b
-- test data). PASS / FAIL per check.
\set ON_ERROR_STOP 1
reset role; reset session authorization;
\i ../../supabase/migrations/20261115120000_snap_sell.sql
\i ../../supabase/migrations/20261118120000_trades_show_home.sql
\i ../../supabase/migrations/20261119120000_show_home.sql
\i ../../supabase/migrations/20261120120000_show_log_import.sql
\i ../../supabase/migrations/20261121120000_trade_logging.sql
\i ../../supabase/migrations/20261217120000_snap_log.sql
\i ../../supabase/migrations/20261218120000_mcp_seller_phase4.sql
\i ../../supabase/migrations/20261218120000_mcp_seller_phase4.sql
grant all on public.snap_sales, public.transaction_items, public.transaction_photos, public.dealer_transactions,
  public.dealer_shows, public.transaction_item_costs, public.inventory_costs, public.inventory_snapshots,
  public.show_inventory, public.stock_code_counters to authenticated;
grant insert on public.show_floor_transactions to authenticated;
grant all on all tables in schema public to service_role;

create or replace function pg_temp.ok(p_name text, p_cond boolean) returns text language sql as $$
  select case when coalesce(p_cond, false) then 'PASS ' else 'FAIL ' end || p_name $$;
create or replace function pg_temp.as_user(p_uid text, p_client text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(p_uid, ''), false);
  perform set_config('request.jwt.claims', case when p_uid is null then '' else
    (jsonb_build_object('sub', p_uid, 'role', 'authenticated') || case when p_client is null then '{}'::jsonb
      else jsonb_build_object('client_id', p_client) end)::text end, false);
end $$;
\set A '''aaaaaaaa-0000-0000-0000-000000000001'''
\set B '''bbbbbbbb-0000-0000-0000-000000000002'''
\set OUT1 '''d0000000-0000-0000-0000-000000000001'''
\set NOPRICE2 '''d0000000-0000-0000-0000-000000000002'''
\set TRADED '''d0000000-0000-0000-0000-000000000003'''
\set HELD2 '''d0000000-0000-0000-0000-000000000004'''
\set L1 '''d0000000-0000-0000-0000-000000000005'''
\set L2 '''d0000000-0000-0000-0000-000000000006'''
\set OUT7 '''d0000000-0000-0000-0000-000000000007'''
\set CT '''c1000000-0000-0000-0000-000000000001'''
\set CB '''c1000000-0000-0000-0000-000000000002'''
\set CS '''c1000000-0000-0000-0000-000000000003'''
\set CS2 '''c1000000-0000-0000-0000-000000000004'''
\set CT2 '''c1000000-0000-0000-0000-000000000005'''
\set CAPP '''c1000000-0000-0000-0000-000000000006'''
\set CLOT '''c1000000-0000-0000-0000-000000000007'''
\set CBX '''c1000000-0000-0000-0000-000000000009'''

insert into inventory (id, seller_id, card_title, player, year, card_set, price, status, stock_code, payment_method) values
  (:OUT1, :A, '2023 Prizm Wemby Silver', 'Victor Wembanyama', 2023, 'Prizm', 160, 'Available', 'S-901', null),
  (:NOPRICE2, :A, 'Unpriced card', 'Nobody', 2020, 'Prizm', 0, 'Available', 'S-902', null),
  (:TRADED, :A, 'Traded card', 'Gone Guy', 2020, 'Prizm', 50, 'Sold', 'S-903', 'Trade'),
  (:HELD2, :A, 'Held card two', 'Held Guy', 2020, 'Prizm', 60, 'Available', 'S-904', null),
  (:L1, :A, 'Lot card one', 'Lot Guy', 2021, 'Select', 30, 'Available', 'S-905', null),
  (:L2, :A, 'Lot card two', 'Lot Two', 2021, 'Select', 10, 'Available', 'S-906', null),
  (:OUT7, :A, 'Trade card seven', 'Seven Guy', 2022, 'Optic', 70, 'Available', 'S-907', null);
update inventory set listing_status = 'reserved' where id = :HELD2;
insert into inventory_costs (inventory_id, owner_id, cost_basis) values (:OUT1, :A, 100), (:L1, :A, 12);
insert into show_inventory (show_id, card_id) values ('s_today', :OUT1);
insert into snap_sales (client_sale_id, owner_id, show_id, amount, payment_method, note, captured_at, inferred_type, cash_in, cash_out) values
  (:CT,   :A, 's_today', null, null, 'S-901 for the luka plus 20', now() - interval '2 hours', 'trade', 20, null),
  (:CB,   :A, 's_today', null, null, 'bought a charizard', now() - interval '90 minutes', 'buy', null, 50),
  (:CS,   :A, 's_today', 100, 'Cash', 'three cards', now() - interval '80 minutes', 'sale', null, null),
  (:CS2,  :A, 's_today', 40, 'Venmo', null, now() - interval '70 minutes', 'sale', null, null),
  (:CT2,  :A, 's_today', null, null, 'swap', now() - interval '60 minutes', 'trade', null, null),
  (:CAPP, :A, 's_today', null, null, 'logged in the app', now() - interval '50 minutes', 'trade', null, null),
  (:CLOT, :A, 's_today', 25, 'Cash', 'lot', now() - interval '40 minutes', 'sale', null, null),
  (:CBX,  :B, 's_today', null, null, 'B secret', now() - interval '30 minutes', 'trade', null, null);
insert into transaction_photos (id, sale_key, owner_id, kind, direction, storage_path) values
  (gen_random_uuid(), :CT, :A, 'cards_out', 'out', 'aaaaaaaa-0000-0000-0000-000000000001/ct/1.jpg'),
  (gen_random_uuid(), :CT, :A, 'cards_in', 'in', 'aaaaaaaa-0000-0000-0000-000000000001/ct/2.jpg'),
  (gen_random_uuid(), :CT, :A, 'cash_in', 'in', 'aaaaaaaa-0000-0000-0000-000000000001/ct/3.jpg'),
  (gen_random_uuid(), :CT, :A, 'payment_screen', 'in', 'aaaaaaaa-0000-0000-0000-000000000001/ct/4.jpg');
insert into show_floor_transactions (id, sold_price, seller_id, show_id, source, client_sale_id, api_eligible) values
  ('e1000000-0000-0000-0000-000000000003', 100, :A, 's_today', 'snap', :CS, false),
  ('e1000000-0000-0000-0000-000000000004', 40, :A, 's_today', 'snap', :CS2, false);
update snap_sales set transaction_id = 'e1000000-0000-0000-0000-000000000003' where client_sale_id = :CS;
update snap_sales set transaction_id = 'e1000000-0000-0000-0000-000000000004' where client_sale_id = :CS2;
create temp table ledger0 as select coalesce(sum(sold_price), 0) s from show_floor_transactions where show_id = 's_today';
grant select on ledger0 to authenticated;

set session authorization authenticator; set role authenticated;
select pg_temp.as_user(:A, null);
select pg_temp.ok('01 consent accepts trades:write',
  (assistant_grant_consent('claude-client', 'Claude', array['inventory:read','inventory:write','sales:write','offers:write','trades:write']))->>'ok' = 'true');
select pg_temp.as_user(:A, 'read-only');
do $$ begin perform mcp_log_trade('{"type":"buy","cards_in":[{"title":"x","value_cents":100}]}'::jsonb, null, gen_random_uuid());
  raise notice 'FAIL 02 assistant without trades:write logged a trade';
exception when others then raise notice 'PASS 02 trades:write needed: %', sqlerrm; end $$;

select pg_temp.as_user(:A, 'claude-client');
-- ── list_captures / get_capture ─────────────────────────────────────────────
select mcp_list_captures('{}'::jsonb) as lc \gset
select pg_temp.ok('03 list_captures: needs-details captures, newest first, counts by type, no other dealer''s',
  ((:'lc'::jsonb)->>'total')::int = 7
  and (:'lc'::jsonb)->'needs_details' = '{"sale":3,"buy":1,"trade":3}'::jsonb
  and (:'lc'::jsonb)->'results'->0->>'capture_id' = 'c1000000-0000-0000-0000-000000000007'
  and not ((:'lc'::jsonb)::text like '%B secret%'));
select pg_temp.ok('04 list_captures filters by type',
  ((mcp_list_captures('{"type":"buy"}'::jsonb))->>'total')::int = 1);
select mcp_get_capture(:CT) as gc \gset
select pg_temp.ok('05 get_capture: card photos only (no cash or payment screens), counts, note, no suggestions yet',
  jsonb_array_length((:'gc'::jsonb)->'card_photos') = 2
  and not ((:'gc'::jsonb)->'card_photos')::text like '%ct/3%' and not ((:'gc'::jsonb)->'card_photos')::text like '%ct/4%'
  and (:'gc'::jsonb)->'photos' = '{"cards_out":1,"cards_in":1,"payment_photo":true}'::jsonb
  and (:'gc'::jsonb)->>'note' = 'S-901 for the luka plus 20' and (:'gc'::jsonb)->>'cash_in_cents' = '2000'
  and (:'gc'::jsonb)->'suggestions'->>'available' = 'false');
select pg_temp.ok('06 another dealer''s capture: not_found', (mcp_get_capture(:CBX))->>'error' = 'not_found');

-- ── log_trade ───────────────────────────────────────────────────────────────
\set R1 '''44444444-0000-0000-0000-000000000001'''
select pg_temp.ok('07 client_request_id required',
  (mcp_log_trade('{"type":"buy","cards_in":[{"title":"x","value_cents":100}]}'::jsonb))->>'error' = 'bad_input');
\set TARGS '''{"capture_id":"c1000000-0000-0000-0000-000000000001","cards_out":[{"description":"S-901"}],"cards_in":[{"title":"Luka Doncic 2018 Prizm PSA 9","grader":"PSA","grade":"9","cert_number":"777"}]}'''
select mcp_log_trade(:TARGS::jsonb, null, :R1) as p \gset
select pg_temp.ok('08 preview from a capture: card found by stock code, cash and show from the capture, the blank card takes the balance',
  (:'p'::jsonb)->>'stage' = 'preview'
  and (:'p'::jsonb)->'preview'->'cards_out'->0->>'inventory_id' = 'd0000000-0000-0000-0000-000000000001'
  and (:'p'::jsonb)->'preview'->'cards_out'->0->>'value_cents' = '16000'
  and (:'p'::jsonb)->'preview'->'cards_out'->0->>'cost_cents' = '10000'
  and (:'p'::jsonb)->'preview'->'cards_in'->0->>'value_cents' = '14000'
  and (:'p'::jsonb)->'preview'->'cards_in'->0->>'value_is_estimate' = 'true'
  and (:'p'::jsonb)->'preview'->>'cash_in_cents' = '2000' and (:'p'::jsonb)->'preview'->>'balance' = 'Even trade.'
  and (:'p'::jsonb)->'preview'->'show'->>'id' = 's_today'
  and (select status from inventory where id = :OUT1) = 'Available');
select pg_temp.ok('09 two cards in with no value: refused, never split',
  (mcp_log_trade('{"type":"trade","show_id":"none","cards_out":[{"description":"S-901"}],"cards_in":[{"title":"a"},{"title":"b"}]}'::jsonb, null, :R1))->>'error' = 'values_needed');
select pg_temp.ok('10 a card out with no price and no value: refused',
  (mcp_log_trade('{"type":"trade","show_id":"none","cards_out":[{"description":"S-902"}],"cards_in":[{"title":"a","value_cents":100}]}'::jsonb, null, :R1))->>'error' = 'values_needed');
select pg_temp.ok('11 held card refused; traded-away card refused as already_traded',
  (mcp_log_trade('{"type":"trade","show_id":"none","cards_out":[{"inventory_id":"d0000000-0000-0000-0000-000000000004"}],"cards_in":[{"title":"a"}]}'::jsonb, null, :R1))->>'error' = 'held'
  and (mcp_log_trade('{"type":"trade","show_id":"none","cards_out":[{"inventory_id":"d0000000-0000-0000-0000-000000000003"}],"cards_in":[{"title":"a"}]}'::jsonb, null, :R1))->>'error' = 'already_traded');
select pg_temp.ok('12 a sale capture can''t be logged as a trade',
  (mcp_log_trade('{"capture_id":"c1000000-0000-0000-0000-000000000003","cards_out":[{"description":"S-907"}],"cards_in":[{"title":"a"}]}'::jsonb, null, :R1))->>'error' = 'capture_not_trade');
select pg_temp.ok('13 cards out for cash only is a sale, not a trade',
  (mcp_log_trade('{"type":"trade","show_id":"none","cards_out":[{"description":"S-907"}]}'::jsonb, null, :R1))->>'message' like '%use record_sale%');
select mcp_log_trade(:TARGS::jsonb, (:'p'::jsonb)->>'confirm_token', :R1) as a \gset
select pg_temp.ok('14 apply: trade logged under the capture''s id, card out traded and off the show, card in added with its cost and cert',
  (:'a'::jsonb)->>'stage' = 'applied' and (:'a'::jsonb)->'result'->>'already_logged' = 'false'
  and (select count(*) from dealer_transactions where client_capture_id = :CT and txn_type = 'trade' and cash_in = 20) = 1
  and (select status || '/' || payment_method from inventory where id = :OUT1) = 'Sold/Trade'
  and not exists (select 1 from show_inventory where card_id = :OUT1)
  and (select identification_status || '/' || cert_number from inventory where id = ((:'a'::jsonb)->'result'->'cards_in'->0->>'inventory_id')::uuid) = 'unidentified/777'
  and (select cost_basis from inventory_costs where inventory_id = ((:'a'::jsonb)->'result'->'cards_in'->0->>'inventory_id')::uuid) = 140
  and jsonb_array_length((:'a'::jsonb)->'result'->'gtcr_recheck_ids') = 1);
select pg_temp.ok('15 capture finished and linked; nothing added to the show''s ledger',
  (select capture_status = 'complete' and dealer_txn_id is not null and type_confirmed from snap_sales where client_sale_id = :CT)
  and (select coalesce(sum(sold_price), 0) from show_floor_transactions where show_id = 's_today') = (select s from ledger0));
select pg_temp.ok('16 retry with the same request id: first result, nothing written',
  (mcp_log_trade(:TARGS::jsonb, null, :R1))->>'replayed' = 'true'
  and (select count(*) from dealer_transactions where client_capture_id = :CT) = 1);
select pg_temp.ok('17 a new request on a logged capture: capture_done',
  (mcp_log_trade(:TARGS::jsonb, null, gen_random_uuid()))->>'error' = 'capture_done');

-- The app logged the capture first (its snap_link hasn't synced yet): the assistant gets that trade back.
select pg_temp.as_user(:A, null);
select public.record_trade(:CAPP, 's_today', null,
  '{"txn_type":"trade","out":[{"inventory_id":"d0000000-0000-0000-0000-000000000007","value":70}],"in":[{"title":"App card","value":70}]}'::jsonb) is not null as app_logged \gset
select pg_temp.as_user(:A, 'claude-client');
\set R2 '''44444444-0000-0000-0000-000000000002'''
\set AARGS '''{"capture_id":"c1000000-0000-0000-0000-000000000006","cards_in":[{"title":"App card","value_cents":7000}],"cards_out":[{"inventory_id":"d0000000-0000-0000-0000-000000000007"}]}'''
select pg_temp.ok('18 app logged it first (its link not synced yet): capture_done with the app''s trade, nothing logged twice',
  (mcp_log_trade(:AARGS::jsonb, null, :R2))->>'error' = 'capture_done'
  and (mcp_log_trade(:AARGS::jsonb, null, :R2))->>'trade_id' = (select id::text from dealer_transactions where client_capture_id = :CAPP)
  and (select count(*) from dealer_transactions where client_capture_id = :CAPP) = 1);

-- A buy with no capture.
\set R3 '''44444444-0000-0000-0000-000000000003'''
\set BARGS '''{"type":"buy","show_id":"none","cards_in":[{"title":"Charizard PSA 9","value_cents":5000,"asking_cents":7500}]}'''
select mcp_log_trade(:BARGS::jsonb, null, :R3) as bp \gset
select pg_temp.ok('19 buy: no cash given = pays what the cards are worth; no show',
  (:'bp'::jsonb)->'preview'->>'cash_out_cents' = '5000' and (:'bp'::jsonb)->'preview'->>'balance' = 'Paid what the cards are worth.'
  and (:'bp'::jsonb)->'preview'->>'show' is null and (:'bp'::jsonb)->'preview'->>'show_note' = 'Logged with no show.');
select mcp_log_trade(:BARGS::jsonb, (:'bp'::jsonb)->>'confirm_token', :R3) as ba \gset
select pg_temp.ok('20 buy applied: one buy, cash out, card added at its asking price',
  (select count(*) from dealer_transactions where client_capture_id = :R3 and txn_type = 'buy' and cash_out = 50 and show_id is null) = 1
  and (select price from inventory where id = ((:'ba'::jsonb)->'result'->'cards_in'->0->>'inventory_id')::uuid) = 75);
select pg_temp.ok('21 buy from a capture with cash out and one blank card: the card is worth the cash',
  (mcp_log_trade('{"capture_id":"c1000000-0000-0000-0000-000000000002","cards_in":[{"title":"Zard"}]}'::jsonb, null, gen_random_uuid()))->'preview'->'cards_in'->0->>'value_cents' = '5000');

-- Data changed between preview and apply.
\set R4 '''44444444-0000-0000-0000-000000000004'''
\set DARGS '''{"type":"trade","show_id":"s_today","cards_out":[{"description":"S-905"}],"cards_in":[{"title":"Someone","value_cents":3000}]}'''
select (mcp_log_trade(:DARGS::jsonb, null, :R4))->>'confirm_token' as dtok \gset
reset role; reset session authorization; update inventory set price = 31 where id = :L1; set session authorization authenticator; set role authenticated;
select pg_temp.ok('22 card changed after the preview: refused, nothing logged',
  (mcp_log_trade(:DARGS::jsonb, :'dtok', :R4))->>'error' = 'data_changed'
  and not exists (select 1 from dealer_transactions where client_capture_id = :R4));
reset role; reset session authorization; update inventory set price = 30 where id = :L1; set session authorization authenticator; set role authenticated;

select pg_temp.as_user(:B, null);
select assistant_grant_consent('claude-client', 'Claude', array['inventory:read','trades:write']) is not null as b_ok \gset
select pg_temp.as_user(:B, 'claude-client');
select pg_temp.ok('23 another dealer can''t trade A''s card',
  (mcp_log_trade('{"type":"trade","show_id":"none","cards_out":[{"inventory_id":"d0000000-0000-0000-0000-000000000005"}],"cards_in":[{"title":"a","value_cents":1}]}'::jsonb, null, gen_random_uuid()))->>'error' = 'not_found');
select pg_temp.as_user(:A, 'claude-client');

-- ── resolve_sale_capture ────────────────────────────────────────────────────
\set R5 '''44444444-0000-0000-0000-000000000005'''
\set SARGS '''{"capture_id":"c1000000-0000-0000-0000-000000000003","cards":[{"description":"S-905"},{"description":"S-906","price_cents":1500},{"title":"Mystery card"}]}'''
select mcp_resolve_sale_capture(:SARGS::jsonb, null, :R5) as sp \gset
select pg_temp.ok('24 preview: typed price kept, the rest split by asking price',
  (:'sp'::jsonb)->'preview'->'cards' @> '[{"stock_code":"S-905","price_cents":4250,"price_is_estimate":true},{"stock_code":"S-906","price_cents":1500,"price_is_estimate":false},{"title":"Mystery card","price_cents":4250,"in_inventory":false}]'
  and (:'sp'::jsonb)->'preview'->>'warning' is null and (:'sp'::jsonb)->'preview'->>'marks_sold' = '2');
select mcp_resolve_sale_capture(:SARGS::jsonb, (:'sp'::jsonb)->>'confirm_token', :R5) as sa \gset
select pg_temp.ok('25 apply: items written, linked cards sold, cost copied, capture complete, no new ledger row',
  (:'sa'::jsonb)->'result'->>'marked_sold' = '2'
  and (select count(*) from transaction_items where sale_key = :CS) = 3
  and (select count(*) from transaction_items where sale_key = :CS and price_basis = 'observed') = 1
  and (select status = 'Sold' and payment_method = 'Cash' and sold_price = 42.5 from inventory where id = :L1)
  and exists (select 1 from transaction_item_costs tc join transaction_items ti on ti.id = tc.transaction_item_id where ti.inventory_id = :L1 and tc.cost_at_sale = 12)
  and (select capture_status from snap_sales where client_sale_id = :CS) = 'complete'
  and (select coalesce(sum(sold_price), 0) from show_floor_transactions where show_id = 's_today') = (select s from ledger0));
select pg_temp.ok('26 a trade capture can''t be resolved as a sale',
  (mcp_resolve_sale_capture('{"capture_id":"c1000000-0000-0000-0000-000000000005","keep_as_lot":true}'::jsonb, null, gen_random_uuid()))->>'error' = 'not_a_sale');
select pg_temp.ok('27 prices over the total: allowed with a warning',
  (mcp_resolve_sale_capture('{"capture_id":"c1000000-0000-0000-0000-000000000007","cards":[{"title":"x","price_cents":9900}]}'::jsonb, null, gen_random_uuid()))->'preview'->>'warning' like 'The card prices add up to $99.00 but the sale total is $25.00%');
\set R6 '''44444444-0000-0000-0000-000000000006'''
select (mcp_resolve_sale_capture('{"capture_id":"c1000000-0000-0000-0000-000000000007","keep_as_lot":true}'::jsonb, null, :R6))->>'confirm_token' as ltok \gset
select mcp_resolve_sale_capture('{"capture_id":"c1000000-0000-0000-0000-000000000007","keep_as_lot":true}'::jsonb, :'ltok', :R6) as la \gset
select pg_temp.ok('28 keep as lot with no cards',
  (:'la'::jsonb)->'result'->>'capture_status' = 'kept_as_lot'
  and (select capture_status from snap_sales where client_sale_id = :CLOT) = 'unresolved_lot');

-- ── set_capture_type ────────────────────────────────────────────────────────
select mcp_set_capture_type('{"capture_id":"c1000000-0000-0000-0000-000000000004","type":"trade"}'::jsonb) as tp \gset
select pg_temp.ok('29 sale → trade preview says the sale comes off the show''s totals',
  (:'tp'::jsonb)->'preview'->>'effect' like 'The $40.00 sale comes off Today Show''s totals%');
select mcp_set_capture_type('{"capture_id":"c1000000-0000-0000-0000-000000000004","type":"trade"}'::jsonb, (:'tp'::jsonb)->>'confirm_token') as ta \gset
select pg_temp.ok('30 applied: reversing ledger row, the total becomes "you got"',
  (:'ta'::jsonb)->>'stage' = 'applied'
  and (select sum(sold_price) from show_floor_transactions where show_id = 's_today') = (select s from ledger0) - 40
  and (select inferred_type || '/' || cash_in || '/' || coalesce(amount::text, 'null') from snap_sales where client_sale_id = :CS2) = 'trade/40.00/null');
select pg_temp.ok('31 back to a sale: refused (its sale was reversed)',
  (mcp_set_capture_type('{"capture_id":"c1000000-0000-0000-0000-000000000004","type":"sale"}'::jsonb))->>'error' = 'already_reversed');
select pg_temp.ok('32 trade with no money → sale needs a total',
  (mcp_set_capture_type('{"capture_id":"c1000000-0000-0000-0000-000000000005","type":"sale"}'::jsonb))->>'error' = 'amount_required');
\set XARGS '''{"capture_id":"c1000000-0000-0000-0000-000000000005","type":"sale","total_cents":3000,"payment_method":"venmo"}'''
select (mcp_set_capture_type(:XARGS::jsonb))->>'confirm_token' as xtok \gset
select mcp_set_capture_type(:XARGS::jsonb, :'xtok') as xa \gset
select pg_temp.ok('33 trade → sale with a total: one ledger row for the sale, linked to the capture',
  (:'xa'::jsonb)->>'stage' = 'applied'
  and (select count(*) from show_floor_transactions where client_sale_id = :CT2 and sold_price = 30 and source = 'snap' and payment_method = 'Venmo') = 1
  and (select inferred_type || '/' || amount from snap_sales where client_sale_id = :CT2) = 'sale/30.00'
  and (select transaction_id from snap_sales where client_sale_id = :CT2) is not null);
select pg_temp.as_user(:A, 'read-only');
do $$ begin perform mcp_set_capture_type('{"capture_id":"c1000000-0000-0000-0000-000000000002","type":"trade"}'::jsonb);
  raise notice 'FAIL 34 set_capture_type without sales:write';
exception when others then raise notice 'PASS 34 sales:write needed: %', sqlerrm; end $$;
select pg_temp.as_user(:A, 'claude-client');

-- ── get_show_report ─────────────────────────────────────────────────────────
select pg_temp.ok('35 no show: the dealer''s shows',
  jsonb_typeof((mcp_show_report('{}'::jsonb))->'shows') = 'array');
select mcp_show_report('{"show_id":"s_today"}'::jsonb) as sr \gset
select pg_temp.ok('36 one show: the report without card rows unless asked',
  (:'sr'::jsonb)->'show'->>'name' = 'Today Show' and ((:'sr'::jsonb)->'report'->>'trade_cards')::int >= 1
  and not ((:'sr'::jsonb)->'report' ? 'rows')
  and jsonb_typeof((mcp_show_report('{"show_id":"s_today","include_cards":true}'::jsonb))->'report'->'rows') = 'array');

-- ── existing tools ──────────────────────────────────────────────────────────
select pg_temp.ok('37 list_my_inventory: needs_details filter',
  ((mcp_my_inventory('{"needs_details":true}'::jsonb))->>'total')::int >= 2
  and not exists (select 1 from jsonb_array_elements((mcp_my_inventory('{"needs_details":true}'::jsonb))->'results') x where x->>'needs_details' <> 'true'));
select pg_temp.ok('38 get_my_card: traded away / came in through a trade',
  (mcp_my_card(:OUT1))->>'left_by' = 'trade' and (mcp_my_card(:OUT1))->'trade'->>'value_cents' = '16000'
  and not ((mcp_my_card(:OUT1)) ? 'sale')
  and (mcp_my_card(((:'a'::jsonb)->'result'->'cards_in'->0->>'inventory_id')::uuid))->'came_from'->>'cost_cents' = '14000');
select ((:'a'::jsonb)->'result'->'cards_in'->0->>'inventory_id') as newcard \gset
select (mcp_update_card(jsonb_build_object('inventory_id', :'newcard'::text, 'player', 'Luka Doncic')))->>'confirm_token' as utok \gset
select mcp_update_card(jsonb_build_object('inventory_id', :'newcard'::text, 'player', 'Luka Doncic'), :'utok') as ua \gset
select pg_temp.ok('39 update_card clears needs details',
  (:'ua'::jsonb)->'result'->>'needs_details_cleared' = 'true'
  and (select identification_status from inventory where id = :'newcard'::uuid) is null);
select pg_temp.ok('40 record_sale on a traded card: already_traded',
  (mcp_record_sale('{"inventory_id":"d0000000-0000-0000-0000-000000000003","sale_price_cents":100,"payment_method":"cash"}'::jsonb, null, gen_random_uuid()))->>'error' = 'already_traded');

-- ── access ──────────────────────────────────────────────────────────────────
do $$ declare p text; n int := 0; ok boolean := true; begin
  foreach p in array array['/rpc/_mcp_pick_card', '/rpc/snap_resolve_sale', '/rpc/record_trade', '/rpc/_mcp_capture_json'] loop
    perform set_config('request.path', p, true);
    begin perform public.mcp_pre_request(); exception when others then n := n + 1; end;
  end loop;
  perform set_config('request.path', '/rpc/mcp_log_trade', true);
  begin perform public.mcp_pre_request(); exception when others then ok := false; end;
  raise notice '% 41 assistant tokens can''t call the helpers, snap_resolve_sale or record_trade directly',
    case when n = 4 and ok then 'PASS' else 'FAIL' end;
end $$;
reset role; reset session authorization;
select pg_temp.ok('42 anon can''t call the new tools',
  not has_function_privilege('anon', 'public.mcp_log_trade(jsonb, text, uuid)', 'execute')
  and not has_function_privilege('anon', 'public.mcp_list_captures(jsonb)', 'execute')
  and not has_function_privilege('anon', 'public.snap_resolve_sale(uuid, jsonb, boolean)', 'execute'));
