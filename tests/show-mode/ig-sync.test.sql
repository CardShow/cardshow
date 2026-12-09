-- Instagram listings, Phase 6. Run with ig-sync.test.sh. PASS / FAIL per check.
\set ON_ERROR_STOP 1
reset role; reset session authorization;
alter table public.inventory add column if not exists payment_method text;
\i ../../supabase/migrations/20261225120000_ig_listings_sync.sql
\i ../../supabase/migrations/20261225120000_ig_listings_sync.sql
\set A '''aaaaaaaa-0000-0000-0000-000000000001'''
\set S1 '''77777777-0000-0000-0000-000000000001'''
\set S2 '''77777777-0000-0000-0000-000000000002'''
\set S3 '''77777777-0000-0000-0000-000000000003'''

-- Three tagged posts of dealer A. S1 (to be deleted): 2 cards listed. S2 (caption changes): 5 cards.
-- S3: an upload (never checked).
insert into listing_imports (id, seller_id, source, external_id, permalink, caption, caption_hash, status, image_count) values
  (:S1, :A, 'ig_tag', 'm1', 'https://www.instagram.com/p/s1/', 'Two for sale $40 each', 'h1', 'done', 1),
  (:S2, :A, 'ig_tag', 'm2', 'https://www.instagram.com/p/s2/', '1. $10 2. $20 3. $30 4. $40 5. $50', 'h2', 'done', 1),
  (:S3, :A, 'upload', null, null, 'Upload $5', 'h3', 'done', 1);
insert into card_captures (id, seller_id, entry_point, crop_key, uploaded_at) values
  ('66666666-0000-0000-0000-000000000001', :A, 'instagram', 'k/s/1.jpg', now());
insert into inventory (id, seller_id, card_title, price, status, item_type, primary_capture_id) values
  ('c6000000-0000-0000-0000-000000000011', :A, 'Deleted post card 1', 40, 'Available', 'card', '66666666-0000-0000-0000-000000000001'),
  ('c6000000-0000-0000-0000-000000000012', :A, 'Deleted post card 2', 40, 'Available', 'card', '66666666-0000-0000-0000-000000000001'),
  ('c6000000-0000-0000-0000-000000000021', :A, 'Caption sold', 10, 'Available', 'card', '66666666-0000-0000-0000-000000000001'),
  ('c6000000-0000-0000-0000-000000000022', :A, 'New price ok', 20, 'Available', 'card', '66666666-0000-0000-0000-000000000001'),
  ('c6000000-0000-0000-0000-000000000023', :A, 'Dealer edited price', 35, 'Available', 'card', '66666666-0000-0000-0000-000000000001'),
  ('c6000000-0000-0000-0000-000000000024', :A, 'Held card', 40, 'Available', 'card', '66666666-0000-0000-0000-000000000001'),
  ('c6000000-0000-0000-0000-000000000025', :A, 'Sold at the table', 50, 'Available', 'card', '66666666-0000-0000-0000-000000000001'),
  ('c6000000-0000-0000-0000-000000000031', :A, 'Upload card', 5, 'Available', 'card', '66666666-0000-0000-0000-000000000001');
insert into listing_import_items (id, import_id, seller_id, image_idx, status, player, price_cents, price_source, inventory_id) values
  ('ab000000-0000-0000-0000-000000000011', :S1, :A, 0, 'listed', 'One', 4000, 'caption_card', 'c6000000-0000-0000-0000-000000000011'),
  ('ab000000-0000-0000-0000-000000000012', :S1, :A, 0, 'listed', 'Two', 4000, 'caption_card', 'c6000000-0000-0000-0000-000000000012'),
  ('ab000000-0000-0000-0000-000000000021', :S2, :A, 0, 'listed', 'A', 1000, 'caption_card', 'c6000000-0000-0000-0000-000000000021'),
  ('ab000000-0000-0000-0000-000000000022', :S2, :A, 0, 'listed', 'B', 2000, 'caption_card', 'c6000000-0000-0000-0000-000000000022'),
  ('ab000000-0000-0000-0000-000000000023', :S2, :A, 0, 'listed', 'C', 3000, 'caption_card', 'c6000000-0000-0000-0000-000000000023'),
  ('ab000000-0000-0000-0000-000000000024', :S2, :A, 0, 'listed', 'D', 4000, 'caption_card', 'c6000000-0000-0000-0000-000000000024'),
  ('ab000000-0000-0000-0000-000000000025', :S2, :A, 0, 'listed', 'E', 5000, 'caption_card', 'c6000000-0000-0000-0000-000000000025'),
  ('ab000000-0000-0000-0000-000000000031', :S3, :A, 0, 'listed', 'U', 500, 'caption_card', 'c6000000-0000-0000-0000-000000000031');

\set ON_ERROR_STOP 0
create or replace function pg_temp.ok(p_name text, p_cond boolean) returns text language sql as $$
  select case when coalesce(p_cond, false) then 'PASS ' else 'FAIL ' end || p_name $$;
grant execute on function pg_temp.ok(text, boolean) to anon, authenticated, service_role;
grant select on inventory, listing_import_items, listing_imports, listing_events, listing_import_notices to authenticated, service_role;

-- List all of them as the dealer, hold card 24, sell card 25 at the table.
set session authorization authenticator; set role authenticated; set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select publish_listings(array(select id from inventory where id::text like 'c6000000%')) as pub \gset
reset role; reset session authorization;
set session authorization authenticator; set role service_role;
select reserve_listings(array['c6000000-0000-0000-0000-000000000024']::uuid[], 'bbbbbbbb-0000-0000-0000-000000000002', 'checkout', 60) as hold \gset
reset role; reset session authorization;
update inventory set status = 'Sold', sold_price = 50 where id = 'c6000000-0000-0000-0000-000000000025';
select pg_temp.ok('00 setup: 6 active, 1 held, 1 sold',
  (select count(*) from inventory where id::text like 'c6000000%' and listing_status = 'active') = 6
  and (select listing_status from inventory where id = 'c6000000-0000-0000-0000-000000000024') = 'reserved'
  and (select listing_status from inventory where id = 'c6000000-0000-0000-0000-000000000025') = 'sold');

select pg_temp.ok('01 service functions not callable from the app; delist_listings still is',
  not has_function_privilege('authenticated', 'ig_sync_due_service(integer)', 'execute')
  and not has_function_privilege('authenticated', 'ig_sync_caption_service(uuid, text, jsonb, jsonb, boolean)', 'execute')
  and not has_function_privilege('authenticated', 'ig_sync_post_deleted_service(uuid)', 'execute')
  and not has_function_privilege('authenticated', '_delist_listings_as(uuid, uuid[], text, text, text)', 'execute')
  and not has_function_privilege('anon', 'ig_sync_notices()', 'execute')
  and has_function_privilege('authenticated', 'delist_listings(uuid[])', 'execute'));

create temp table t_app (refused boolean); grant all on t_app to authenticated;
set session authorization authenticator; set role authenticated; set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
do $$ begin perform ig_sync_due_service(40); insert into t_app values (false);
  exception when others then insert into t_app values (true); end $$;
reset role; reset session authorization;
select pg_temp.ok('02 the dealer can''t call the job''s functions', (select refused from t_app));

set session authorization authenticator; set role service_role;
select ig_sync_due_service(40) as due \gset
reset role; reset session authorization;
select pg_temp.ok('03 due: both tagged posts with cards, not the upload, items in order',
  exists (select 1 from jsonb_array_elements(:'due'::jsonb) x where x->>'id' = '77777777-0000-0000-0000-000000000001'
          and jsonb_array_length(x->'items') = 2)
  and exists (select 1 from jsonb_array_elements(:'due'::jsonb) x where x->>'id' = '77777777-0000-0000-0000-000000000002')
  and not exists (select 1 from jsonb_array_elements(:'due'::jsonb) x where x->>'id' = '77777777-0000-0000-0000-000000000003'));

-- Deleted post.
set session authorization authenticator; set role service_role;
select ig_sync_post_deleted_service(:S1) as del \gset
select ig_sync_post_deleted_service(:S1) as del2 \gset
reset role; reset session authorization;
select pg_temp.ok('04 deleted post: 2 listings taken down, cards kept, logged with the reason',
  (:'del'::jsonb->>'delisted')::int = 2
  and (select count(*) from inventory where id in ('c6000000-0000-0000-0000-000000000011','c6000000-0000-0000-0000-000000000012')
         and listing_status = 'delisted' and status = 'Available') = 2
  and (select count(*) from listing_events where listing_id = 'c6000000-0000-0000-0000-000000000011'
         and action = 'delisted' and actor_type = 'system' and detail->>'reason' = 'source_deleted') = 1);
select pg_temp.ok('05 runs once; post not due again',
  (:'del2'::jsonb->>'already')::boolean
  and (select source_deleted_at is not null from listing_imports where id = :S1)
  and (select count(*) from listing_import_notices where import_id = :S1 and kind = 'post_deleted'
         and cardinality(inventory_ids) = 2) = 1);

-- Caption changed: card 1 sold, card 2 new price, card 3 dealer-edited, card 4 held, card 5 sold at the table.
update inventory set price = 35 where id = 'c6000000-0000-0000-0000-000000000023';   -- dealer edit
set session authorization authenticator; set role service_role;
select ig_sync_caption_service(:S2, '1. SOLD 2. $18 3. $28 4. $38 5. $48', '{"intent":"listing"}'::jsonb,
  '[{"item_id":"ab000000-0000-0000-0000-000000000021","sold":true},
    {"item_id":"ab000000-0000-0000-0000-000000000022","price_cents":1800},
    {"item_id":"ab000000-0000-0000-0000-000000000023","price_cents":2800},
    {"item_id":"ab000000-0000-0000-0000-000000000024","price_cents":3800},
    {"item_id":"ab000000-0000-0000-0000-000000000025","price_cents":4800}]'::jsonb, false) as cap \gset
reset role; reset session authorization;
select pg_temp.ok('06 SOLD in the caption: listing taken down, not marked sold, Log the sale prompt',
  (select listing_status from inventory where id = 'c6000000-0000-0000-0000-000000000021') = 'delisted'
  and (select status from inventory where id = 'c6000000-0000-0000-0000-000000000021') = 'Available'
  and (select inventory_ids from listing_import_notices where import_id = :S2 and kind = 'post_sold')
      = array['c6000000-0000-0000-0000-000000000021']::uuid[]);
select pg_temp.ok('07 new price: asking price updated, noted on the item and the notice',
  (select price from inventory where id = 'c6000000-0000-0000-0000-000000000022') = 18
  and (select synced_price_cents from listing_import_items where id = 'ab000000-0000-0000-0000-000000000022') = 1800
  and (select detail->'c6000000-0000-0000-0000-000000000022'->>'to_cents' from listing_import_notices
         where import_id = :S2 and kind = 'price_updated') = '1800');
select pg_temp.ok('08 price the dealer changed, held card and sold card left alone',
  (select price from inventory where id = 'c6000000-0000-0000-0000-000000000023') = 35
  and (select price from inventory where id = 'c6000000-0000-0000-0000-000000000024') = 40
  and (select listing_status from inventory where id = 'c6000000-0000-0000-0000-000000000024') = 'reserved'
  and (select price from inventory where id = 'c6000000-0000-0000-0000-000000000025') = 50
  and (:'cap'::jsonb->>'priced')::int = 1);
select pg_temp.ok('09 card sold at the table: Mark your Instagram post sold reminder',
  (select inventory_ids from listing_import_notices where import_id = :S2 and kind = 'mark_post_sold')
      = array['c6000000-0000-0000-0000-000000000025']::uuid[]);
select pg_temp.ok('10 caption and its hash stored, post checked',
  (select caption from listing_imports where id = :S2) like '1. SOLD%'
  and (select caption_hash from listing_imports where id = :S2) = encode(sha256(convert_to('1. SOLD 2. $18 3. $28 4. $38 5. $48', 'UTF8')), 'hex')
  and (select source_checked_at is not null and caption_changed_at is not null from listing_imports where id = :S2));

-- A second change: price again for card 2 (synced price is the base now), the dealer's later edit stops it.
set session authorization authenticator; set role service_role;
select ig_sync_caption_service(:S2, 'x', null, '[{"item_id":"ab000000-0000-0000-0000-000000000022","price_cents":1500}]'::jsonb) as cap2 \gset
reset role; reset session authorization;
update inventory set price = 99 where id = 'c6000000-0000-0000-0000-000000000022';
set session authorization authenticator; set role service_role;
select ig_sync_caption_service(:S2, 'y', null, '[{"item_id":"ab000000-0000-0000-0000-000000000022","price_cents":1200}]'::jsonb) as cap3 \gset
reset role; reset session authorization;
select pg_temp.ok('11 later caption price follows the last synced price; a dealer edit after that stops it',
  (:'cap2'::jsonb->>'priced')::int = 1 and (:'cap3'::jsonb->>'priced')::int = 0
  and (select price from inventory where id = 'c6000000-0000-0000-0000-000000000022') = 99);

-- Whole post sold: every unsold card taken down; reminder stops (sold_marked_at).
set session authorization authenticator; set role service_role;
select ig_sync_caption_service(:S2, 'ALL SOLD', null, '[]'::jsonb, true) as cap4 \gset
reset role; reset session authorization;
select pg_temp.ok('12 whole post sold: unsold cards in the Log the sale prompt, sold_marked_at set',
  (select sold_marked_at is not null from listing_imports where id = :S2)
  and (select count(*) from unnest((select inventory_ids from listing_import_notices where import_id = :S2 and kind = 'post_sold')) x) = 4
  and (select listing_status from inventory where id = 'c6000000-0000-0000-0000-000000000024') = 'reserved');

-- Dealer: notices, dismiss, re-list. Another dealer sees nothing.
set session authorization authenticator; set role authenticated; set request.jwt.claim.sub = 'bbbbbbbb-0000-0000-0000-000000000002';
select ig_sync_notices() as nb \gset
select ig_sync_relist((select id from listing_import_notices where import_id = '77777777-0000-0000-0000-000000000001' and kind = 'post_deleted')) as rb \gset
reset role; reset session authorization;
select pg_temp.ok('13 another dealer: no notices, can''t re-list', :'nb'::jsonb = '[]'::jsonb and :'rb'::jsonb->>'error' = 'not_found');

set session authorization authenticator; set role authenticated; set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select ig_sync_notices() as na \gset
select ig_sync_relist((select id from listing_import_notices where import_id = '77777777-0000-0000-0000-000000000001' and kind = 'post_deleted')) as rl \gset
select ig_sync_notice_dismiss((select id from listing_import_notices where import_id = '77777777-0000-0000-0000-000000000002' and kind = 'mark_post_sold')) as dis \gset
select ig_sync_notices() as na2 \gset
reset role; reset session authorization;
select pg_temp.ok('14 dealer sees 4 notices with cards and the post link',
  jsonb_array_length(:'na'::jsonb) = 4
  and exists (select 1 from jsonb_array_elements(:'na'::jsonb) n where n->>'kind' = 'post_deleted'
              and jsonb_array_length(n->'cards') = 2 and n->>'permalink' = 'https://www.instagram.com/p/s1/'));
select pg_temp.ok('15 Re-list puts the cards back on sale and closes the notice; dismiss closes one',
  jsonb_array_length(:'rl'::jsonb->'published') = 2
  and (select count(*) from inventory where id in ('c6000000-0000-0000-0000-000000000011','c6000000-0000-0000-0000-000000000012')
         and listing_status = 'active') = 2
  and (:'dis'::jsonb->>'ok')::boolean and jsonb_array_length(:'na2'::jsonb) = 2);

-- A reminder that was dismissed stays dismissed when the same cards come up again.
set session authorization authenticator; set role service_role;
select ig_sync_checked_service(:S2) as chk \gset
reset role; reset session authorization;
select pg_temp.ok('16 dismissed reminder stays dismissed for the same cards',
  (select dismissed_at is not null from listing_import_notices where import_id = :S2 and kind = 'mark_post_sold'));

select pg_temp.ok('17 check query returns 6',
  (select count(*) from pg_proc where pronamespace = 'public'::regnamespace
    and proname in ('_delist_listings_as', 'ig_sync_due_service', 'ig_sync_caption_service', 'ig_sync_post_deleted_service',
                    'ig_sync_notices', 'ig_sync_relist')) = 6);
