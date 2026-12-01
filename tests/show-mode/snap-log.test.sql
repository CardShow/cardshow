-- Snap & Log (20261217120000_snap_log.sql). Run with snap-log.test.sh.
-- Seeds Snap & Sell captures with the old photo kinds, runs the migration twice, then checks.
-- Every check prints PASS or FAIL. Expected ERROR lines: the refused inserts and the anon call.
\set ON_ERROR_STOP 1
alter table show_floor_transactions
  add column if not exists api_eligible boolean default true,
  add column if not exists card_title text,
  add column if not exists item_type text,
  add column if not exists client_sale_id uuid;
\i ../../supabase/migrations/20261023120000_show_mode_sales.sql
\i ../../supabase/migrations/20261114120000_cost_tracking.sql
\i ../../supabase/migrations/20261115120000_snap_sell.sql
\i ../../supabase/migrations/20261118120000_trades_show_home.sql
grant all on all tables in schema public to anon, authenticated;

insert into auth.users values ('aaaaaaaa-0000-0000-0000-000000000001'), ('bbbbbbbb-0000-0000-0000-000000000002') on conflict do nothing;
insert into sellers values ('aaaaaaaa-0000-0000-0000-000000000001', 'dealer_a'), ('bbbbbbbb-0000-0000-0000-000000000002', 'dealer_b') on conflict do nothing;
insert into shows (id, name) values ('show_l', 'Log Test Show');

-- Two Snap & Sell captures from before the migration, with the old photo kinds.
insert into snap_sales (client_sale_id, owner_id, show_id, amount, payment_method, note, captured_at) values
  ('11111111-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'show_l', 120, 'Cash', 'two slabs', now()),
  ('11111111-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000001', 'show_l',  50, 'Venmo', null, now());
insert into transaction_photos (id, sale_key, owner_id, kind, storage_path) values
  ('22222222-0000-0000-0000-000000000001', '11111111-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'items',   'a/1/1.jpg'),
  ('22222222-0000-0000-0000-000000000002', '11111111-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'payment', 'a/1/2.jpg'),
  ('22222222-0000-0000-0000-000000000003', '11111111-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000001', 'items',   'a/2/3.jpg');
insert into show_floor_transactions (id, sold_price, seller_id, show_id, source, client_sale_id, api_eligible) values
  ('33333333-0000-0000-0000-000000000001', 120, 'aaaaaaaa-0000-0000-0000-000000000001', 'show_l', 'snap', '11111111-0000-0000-0000-000000000001', false);
update snap_sales set transaction_id = '33333333-0000-0000-0000-000000000001' where client_sale_id = '11111111-0000-0000-0000-000000000001';
create temp table before_counts as select count(*) n from transaction_photos;

\i ../../supabase/migrations/20261217120000_snap_log.sql
\i ../../supabase/migrations/20261217120000_snap_log.sql
grant all on all tables in schema public to anon, authenticated;
\set ON_ERROR_STOP 0

select case when (select count(*) from transaction_photos) = (select n from before_counts)
  and (select count(*) from transaction_photos where kind = 'cards_out' and direction = 'out') = 2
  and (select kind || '/' || direction from transaction_photos where id = '22222222-0000-0000-0000-000000000002') = 'payment_screen/in'
  then 'PASS' else 'FAIL' end || ' A1 photos migrate: items→cards_out (out), payment→payment_screen (in), same count';
select case when (select count(*) from snap_sales where inferred_type = 'sale' and type_confirmed = false) = 2
  then 'PASS' else 'FAIL' end || ' existing captures become unconfirmed sales';

set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';

-- A trade with no money at all saves; a sale with no total doesn't.
insert into snap_sales (client_sale_id, show_id, amount, inferred_type, note, captured_at)
  values ('11111111-0000-0000-0000-000000000003', 'show_l', null, 'trade', 'slab 21 for the luka plus 20', now());
select case when exists (select 1 from snap_sales where client_sale_id = '11111111-0000-0000-0000-000000000003')
  then 'PASS' else 'FAIL' end || ' a trade capture saves with no money';
insert into snap_sales (client_sale_id, show_id, amount, inferred_type, captured_at)
  values ('11111111-0000-0000-0000-000000000004', 'show_l', null, 'sale', now());
select case when not exists (select 1 from snap_sales where client_sale_id = '11111111-0000-0000-0000-000000000004')
  then 'PASS' else 'FAIL' end || ' a sale capture without a total is refused';
insert into snap_sales (client_sale_id, show_id, amount, inferred_type, cash_out, captured_at)
  values ('11111111-0000-0000-0000-000000000005', 'show_l', null, 'buy', 80, now());
insert into transaction_photos (id, sale_key, kind, direction, storage_path) values
  ('22222222-0000-0000-0000-000000000004', '11111111-0000-0000-0000-000000000003', 'cards_in', 'in', 'a/3/4.jpg'),
  ('22222222-0000-0000-0000-000000000005', '11111111-0000-0000-0000-000000000003', 'cash_in',  'in', 'a/3/5.jpg');
select case when (select count(*) from transaction_photos where sale_key = '11111111-0000-0000-0000-000000000003') = 2
  then 'PASS' else 'FAIL' end || ' new photo kinds save';
insert into transaction_photos (id, sale_key, kind, storage_path) values
  ('22222222-0000-0000-0000-000000000006', '11111111-0000-0000-0000-000000000003', 'items', 'a/3/6.jpg');
select case when not exists (select 1 from transaction_photos where id = '22222222-0000-0000-0000-000000000006')
  then 'PASS' else 'FAIL' end || ' the old kind "items" is refused';

-- Organizer item counts: sales only.
select case when (select count(*) from show_sale_item_counts('show_l')) = 2
  then 'PASS' else 'FAIL' end || ' show_sale_item_counts leaves out trades and buys';

-- Type changes.
create temp table r1 as select set_snap_capture_type('11111111-0000-0000-0000-000000000001', 'trade') j;
select case when (select j->>'reversed' from r1) = 'true'
  and (select sum(sold_price) from show_floor_transactions where show_id = 'show_l') = 0
  and (select amount is null and cash_in = 120 and inferred_type = 'trade' and type_confirmed and transaction_id is null
         and reversed_transaction_id = '33333333-0000-0000-0000-000000000001'
         from snap_sales where client_sale_id = '11111111-0000-0000-0000-000000000001')
  then 'PASS' else 'FAIL' end || ' sale → trade: reversing ledger row, GMV back to 0, total becomes "You got $"';
select case when (select set_snap_capture_type('11111111-0000-0000-0000-000000000001', 'sale')->>'error') = 'already_reversed'
  then 'PASS' else 'FAIL' end || ' trade → sale refused once the ledger id was used';
select case when (select count(*) from show_floor_transactions where voids_transaction_id = '33333333-0000-0000-0000-000000000001') = 1
  then 'PASS' else 'FAIL' end || ' only one reversing row';
create temp table r2 as select set_snap_capture_type('11111111-0000-0000-0000-000000000005', 'trade') j;
select case when (select j->>'ok' from r2) = 'true'
  and (select inferred_type from snap_sales where client_sale_id = '11111111-0000-0000-0000-000000000005') = 'trade'
  then 'PASS' else 'FAIL' end || ' buy → trade just changes the type';
select case when (select set_snap_capture_type('11111111-0000-0000-0000-000000000003', 'sale')->>'error') = 'amount_required'
  then 'PASS' else 'FAIL' end || ' trade with no money → sale needs a total';
update snap_sales set cash_in = 20 where client_sale_id = '11111111-0000-0000-0000-000000000003';
create temp table r3 as select set_snap_capture_type('11111111-0000-0000-0000-000000000003', 'sale') j;
select case when (select j->>'needs_ledger' from r3) = 'true'
  and (select amount from snap_sales where client_sale_id = '11111111-0000-0000-0000-000000000003') = 20
  then 'PASS' else 'FAIL' end || ' trade → sale uses "You got $" as the total and asks for a ledger row';
create temp table r4 as select set_snap_capture_type('11111111-0000-0000-0000-000000000002', 'sale') j;
select case when (select j->>'ok' from r4) = 'true'
  and (select type_confirmed from snap_sales where client_sale_id = '11111111-0000-0000-0000-000000000002')
  then 'PASS' else 'FAIL' end || ' same type confirms it';
update snap_sales set capture_status = 'complete' where client_sale_id = '11111111-0000-0000-0000-000000000002';
select case when (select set_snap_capture_type('11111111-0000-0000-0000-000000000002', 'trade')->>'error') = 'resolved'
  then 'PASS' else 'FAIL' end || ' a confirmed capture can''t change type';
select case when (select set_snap_capture_type('11111111-0000-0000-0000-000000000002', 'swap')->>'error') = 'bad_type'
  then 'PASS' else 'FAIL' end || ' unknown type refused';

-- Linking a capture to the trade it became.
reset role;
insert into dealer_transactions (id, client_capture_id, owner_id, show_id, txn_type)
  values ('44444444-0000-0000-0000-000000000001', '11111111-0000-0000-0000-000000000005', 'aaaaaaaa-0000-0000-0000-000000000001', 'show_l', 'trade');
set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
update snap_sales set dealer_txn_id = '44444444-0000-0000-0000-000000000001', capture_status = 'complete'
 where client_sale_id = '11111111-0000-0000-0000-000000000005';
select case when (select dealer_txn_id from snap_sales where client_sale_id = '11111111-0000-0000-0000-000000000005') = '44444444-0000-0000-0000-000000000001'
  then 'PASS' else 'FAIL' end || ' capture links to its logged trade';

-- Another dealer sees and changes nothing.
set request.jwt.claim.sub = 'bbbbbbbb-0000-0000-0000-000000000002';
select case when (select count(*) from snap_sales) = 0 and (select count(*) from transaction_photos) = 0
  then 'PASS' else 'FAIL' end || ' another dealer can''t read captures, notes or photos';
select case when (select set_snap_capture_type('11111111-0000-0000-0000-000000000005', 'buy')->>'error') = 'not_found'
  then 'PASS' else 'FAIL' end || ' another dealer can''t change a capture''s type';
reset role;
set role anon;
select set_snap_capture_type('11111111-0000-0000-0000-000000000005', 'buy');
reset role;
select case when not has_function_privilege('anon', 'public.set_snap_capture_type(uuid, text)', 'execute')
  then 'PASS' else 'FAIL' end || ' anon can''t call set_snap_capture_type';
