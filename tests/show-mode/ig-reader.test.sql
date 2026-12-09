-- Instagram listings, Phase 3. Run with ig-reader.test.sh (after the Phase 1 + 2 test data). PASS / FAIL per check.
\set ON_ERROR_STOP 1
reset role; reset session authorization;
\i ../../supabase/migrations/20261221120000_ig_listings_reader.sql
\i ../../supabase/migrations/20261221120000_ig_listings_reader.sql
\set A '''aaaaaaaa-0000-0000-0000-000000000001'''
\set B '''bbbbbbbb-0000-0000-0000-000000000002'''
\set I1 '''33333333-0000-0000-0000-000000000001'''
\set I2 '''33333333-0000-0000-0000-000000000002'''
\set I3 '''33333333-0000-0000-0000-000000000003'''
-- Only this file's imports are due: earlier test imports are moved out of the way.
update listing_imports set status = 'done' where status in ('received', 'processing');
insert into shows (id, name, start_date, end_date) values ('show_old', 'Old Show', current_date - 9, current_date - 8);
insert into show_sellers values ('show_old', :A, '3');
insert into listing_imports (id, seller_id, source, caption, status, image_count) values
  (:I1, :A, 'upload', 'Wemby PSA 10 $400 OBO', 'received', 1),
  (:I2, :A, 'upload', 'later', 'received', 1),
  (:I3, :B, 'upload', 'b', 'received', 1);
update listing_imports set not_before = now() + interval '1 day' where id = :I2;
update listing_imports set next_attempt_at = now() + interval '1 hour' where id = :I3;
insert into listing_imports (seller_id, source, status, image_count, created_at) values
  (:A, 'mcp', 'uploading', 2, now() - interval '25 hours'), (:A, 'mcp', 'uploading', 2, now() - interval '1 hour');

\set ON_ERROR_STOP 0
create or replace function pg_temp.ok(p_name text, p_cond boolean) returns text language sql as $$
  select case when coalesce(p_cond, false) then 'PASS ' else 'FAIL ' end || p_name $$;
grant execute on function pg_temp.ok(text, boolean) to anon, authenticated, service_role;

select pg_temp.ok('01 columns, settings, usage table locked to the service role',
  (select count(*) = 3 from information_schema.columns where table_name = 'listing_imports'
     and column_name in ('next_attempt_at', 'caption_read', 'read_at'))
  and (select count(*) = 2 from marketplace_settings where key in ('ig_import_max_attempts', 'ig_import_cardsight_monthly'))
  and not has_table_privilege('authenticated', 'ig_import_usage', 'select'));

set session authorization authenticator; set role service_role;
select pg_temp.ok('02 claim takes the due import only (not tomorrow''s, not a retry that isn''t due)',
  (select array_agg(id::text) from ig_import_claim_service(null, 5)) = array['33333333-0000-0000-0000-000000000001']);
select pg_temp.ok('03 claimed: processing, one try counted, claim time set; nothing else to claim',
  (select status = 'processing' and attempts = 1 and claimed_at is not null from listing_imports where id = :I1)
  and not exists (select 1 from ig_import_claim_service(null, 5)));
select pg_temp.ok('04 a named import that isn''t due is not claimed',
  not exists (select 1 from ig_import_claim_service(:I2, 1)));

select ig_import_finish_service(:I1, 'ready', 'listing', jsonb_build_array(
  jsonb_build_object('image_idx', 0, 'player', 'Victor Wembanyama', 'year', '2023', 'card_set', 'Prizm', 'grader', 'PSA',
    'grade', '10', 'cert_number', '12345678', 'confidence', 0.95, 'price_cents', 40000, 'price_source', 'caption_card',
    'accepts_offers', 'true', 'ship', 'true', 'pickup_show_id', 'show_a', 'status', 'pending',
    'seller_id', 'bbbbbbbb-0000-0000-0000-000000000002', 'identification', '{"state":"matched"}'::jsonb),
  jsonb_build_object('image_idx', 0, 'player', 'Someone', 'price_cents', -5, 'price_source', 'nonsense',
    'pickup_show_id', 'show_b', 'status', 'bogus', 'reason', 'Not sure which card this is'),
  jsonb_build_object('image_idx', 1, 'player', 'Sold Guy', 'status', 'rejected', 'reason', 'The caption says this one sold')),
  '{"intent":"listing","priced":1}'::jsonb, null) as f1 \gset
select pg_temp.ok('05 finish: 3 items, import ready, caption read stored, claim cleared',
  (:'f1'::jsonb)->>'items' = '3'
  and (select status = 'ready' and caption_read->>'priced' = '1' and claimed_at is null and read_at is not null
       from listing_imports where id = :I1));
select pg_temp.ok('06 items belong to the import''s dealer, whatever the job sent',
  (select bool_and(seller_id = 'aaaaaaaa-0000-0000-0000-000000000001') from listing_import_items where import_id = :I1));
select pg_temp.ok('07 pickup show kept when the dealer is in it, dropped otherwise',
  (select pickup_show_id from listing_import_items where import_id = :I1 and player = 'Victor Wembanyama') = 'show_a'
  and (select pickup_show_id is null from listing_import_items where import_id = :I1 and player = 'Someone'));
select pg_temp.ok('08 bad price / source / status cleaned up (no price, none, needs_look); rejected kept',
  (select price_cents is null and price_source = 'none' and status = 'needs_look' from listing_import_items where import_id = :I1 and player = 'Someone')
  and (select status = 'rejected' from listing_import_items where import_id = :I1 and player = 'Sold Guy')
  and (select price_cents = 40000 and accepts_offers and ship from listing_import_items where import_id = :I1 and player = 'Victor Wembanyama'));
select pg_temp.ok('09 finishing an import that is not being processed is refused',
  ig_import_finish_service(:I1, 'ready', 'listing', '[]'::jsonb, '{}'::jsonb)->>'error' = 'not_processing');
reset role; reset session authorization;
update listing_imports set status = 'received' where id = :I1;
set session authorization authenticator; set role service_role;
select count(*) from ig_import_claim_service(:I1, 1) \gset
select ig_import_finish_service(:I1, 'ready', 'listing', '[{"image_idx":0,"player":"Again","status":"pending"}]'::jsonb, '{}'::jsonb) \gset
select pg_temp.ok('10 a second run replaces the undecided items (rejected ones stay), never doubles them',
  (select count(*) = 2 from listing_import_items where import_id = :I1)
  and exists (select 1 from listing_import_items where import_id = :I1 and player = 'Again'));
reset role; reset session authorization;
insert into listing_imports (id, seller_id, source, caption, status, image_count)
values ('33333333-0000-0000-0000-000000000004', :A, 'upload', 'SOLD thank you', 'received', 1);
set session authorization authenticator; set role service_role;
select count(*) from ig_import_claim_service('33333333-0000-0000-0000-000000000004', 1) \gset
select ig_import_finish_service('33333333-0000-0000-0000-000000000004', 'ignored', 'sale',
  '[{"player":"Should not be stored"}]'::jsonb, '{"intent":"sale"}'::jsonb, 'This post says the cards sold.') \gset
select pg_temp.ok('11 ignored (sold post): intent sale, reason kept, no items stored',
  (select status = 'ignored' and intent = 'sale' and error like 'This post says%' from listing_imports
    where id = '33333333-0000-0000-0000-000000000004')
  and not exists (select 1 from listing_import_items where import_id = '33333333-0000-0000-0000-000000000004'));

-- Retries
reset role; reset session authorization;
update listing_imports set status = 'received', not_before = null where id = :I2;
set session authorization authenticator; set role service_role;
select count(*) from ig_import_claim_service(:I2, 1) \gset
select ig_import_fail_service(:I2, 'Card reading is busy right now', true) as r1 \gset
select pg_temp.ok('12 a retry goes back to received, due in a minute, with the reason kept',
  (:'r1'::jsonb)->>'status' = 'received'
  and (select status = 'received' and next_attempt_at between now() + interval '50 seconds' and now() + interval '70 seconds'
       and error = 'Card reading is busy right now' from listing_imports where id = :I2));
reset role; reset session authorization;
update listing_imports set next_attempt_at = null, attempts = 4 where id = :I2;
set session authorization authenticator; set role service_role;
select count(*) from ig_import_claim_service(:I2, 1) \gset
select ig_import_fail_service(:I2, 'Card reading is busy right now', true) as r2 \gset
select pg_temp.ok('13 the fifth try that fails ends the import as failed',
  (:'r2'::jsonb)->>'status' = 'failed' and (select status = 'failed' and attempts = 5 from listing_imports where id = :I2));
reset role; reset session authorization;
update listing_imports set status = 'received', next_attempt_at = null, attempts = 0 where id = :I3;
set session authorization authenticator; set role service_role;
select count(*) from ig_import_claim_service(:I3, 1) \gset
select pg_temp.ok('14 no retry asked (no cards found): failed at once',
  ig_import_fail_service(:I3, 'We couldn''t find any cards in these photos.', false)->>'status' = 'failed');

-- A job that died
reset role; reset session authorization;
update listing_imports set status = 'processing', claimed_at = now() - interval '20 minutes', attempts = 2 where id = :I3;
update listing_imports set status = 'processing', claimed_at = now() - interval '20 minutes', attempts = 5 where id = :I2;
set session authorization authenticator; set role service_role;
select array_agg(id::text) as reclaimed from ig_import_claim_service(null, 5) \gset
select pg_temp.ok('15 a job that died: its import is claimed again (one more try); one out of tries is failed',
  :'reclaimed' = '{33333333-0000-0000-0000-000000000003}'
  and (select attempts = 3 from listing_imports where id = :I3)
  and (select status = 'failed' from listing_imports where id = :I2));

-- CardSight budget
reset role; reset session authorization;
update marketplace_settings set value = '2'::jsonb where key = 'ig_import_cardsight_monthly';
set session authorization authenticator; set role service_role;
select pg_temp.ok('16 CardSight budget: 2 allowed this month, the third refused',
  ig_cardsight_claim_service() and ig_cardsight_claim_service() and not ig_cardsight_claim_service());
select pg_temp.ok('17 finishing counts the photos read by Claude this month',
  (select claude_images >= 2 from ig_import_usage));

select ig_import_expire_uploads_service() as expired \gset
select pg_temp.ok('18 assistant imports whose photos never arrived fail after a day; recent ones wait',
  :expired = 1 and (select count(*) = 1 from listing_imports where status = 'uploading'));
select pg_temp.ok('19 pickup shows: the dealer''s shows that haven''t ended, with the table',
  (select jsonb_agg(x->>'id') from jsonb_array_elements(ig_dealer_pickup_shows_service(:A)) x) = '["show_a"]'::jsonb
  and ig_dealer_pickup_shows_service(:A)->0->>'table_number' = '12'
  and ig_dealer_pickup_shows_service(:B) = '[]'::jsonb);

-- Dealers and anon
reset role;
set role authenticated; set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select pg_temp.ok('20 dealers cannot call any job function',
  not has_function_privilege('authenticated', 'ig_import_claim_service(uuid,integer)', 'execute')
  and not has_function_privilege('authenticated', 'ig_import_finish_service(uuid,text,text,jsonb,jsonb,text)', 'execute')
  and not has_function_privilege('authenticated', 'ig_import_fail_service(uuid,text,boolean)', 'execute')
  and not has_function_privilege('authenticated', 'ig_cardsight_claim_service()', 'execute')
  and not has_function_privilege('authenticated', 'ig_dealer_pickup_shows_service(uuid)', 'execute')
  and not has_function_privilege('anon', 'ig_import_expire_uploads_service()', 'execute'));
select pg_temp.ok('21 a dealer reads their own items (and sees the count in their imports), not another dealer''s',
  (select count(*) = 2 from listing_import_items where import_id = '33333333-0000-0000-0000-000000000001')
  and (select (x->'items'->>'total')::int = 2 from jsonb_array_elements(ig_my_imports(20)->'imports') x
        where x->>'id' = '33333333-0000-0000-0000-000000000001'));
reset role;
set role authenticated; set request.jwt.claim.sub = 'bbbbbbbb-0000-0000-0000-000000000002';
select pg_temp.ok('22 another dealer sees none of them',
  (select count(*) = 0 from listing_import_items where import_id = '33333333-0000-0000-0000-000000000001'));
reset role;
