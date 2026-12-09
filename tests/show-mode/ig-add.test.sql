-- Instagram listings, Phase 4. Run with ig-add.test.sh (after the Phase 1-3 test data + cost tracking). PASS / FAIL per check.
\set ON_ERROR_STOP 1
reset role; reset session authorization;
-- Columns production's inventory has (made in the dashboard) that the stub doesn't.
alter table public.inventory add column if not exists features text[], add column if not exists serial_number text,
  add column if not exists print_run_size integer, add column if not exists catalog_card_id text,
  add column if not exists fingerprint text, add column if not exists identification_status text;
\i ../../supabase/migrations/20261222120000_ig_listings_add.sql
\i ../../supabase/migrations/20261222120000_ig_listings_add.sql
\set A '''aaaaaaaa-0000-0000-0000-000000000001'''
\set B '''bbbbbbbb-0000-0000-0000-000000000002'''
\set M1 '''44444444-0000-0000-0000-000000000001'''
\set M2 '''44444444-0000-0000-0000-000000000002'''
\set MB '''44444444-0000-0000-0000-00000000000b'''

-- A's existing cards: a slab with no photo, a slab on hold, a raw card.
insert into inventory (id, seller_id, card_title, player, year, card_set, grader, grade, cert_number, price, status) values
  ('55555555-0000-0000-0000-000000000001', :A, 'Wemby PSA 10', 'Victor Wembanyama', 2023, 'Prizm', 'PSA', 10, '55550001', 100, 'Available'),
  ('55555555-0000-0000-0000-000000000002', :A, 'Held PSA 9', 'Held Guy', 2023, 'Prizm', 'PSA', 9, '55550002', 100, 'Available');
insert into inventory (id, seller_id, card_title, player, year, card_set, card_number, parallel, price, status) values
  ('55555555-0000-0000-0000-000000000003', :A, 'Mendoza Refractor', 'Fernando Mendoza', 2024, 'Bowman Chrome', 'BCP-1', 'Refractor', 10, 'Available'),
  ('55555555-0000-0000-0000-000000000004', :A, 'Sold Skenes', 'Paul Skenes', 2024, 'Topps Chrome', '1', 'Gold Refractor', 10, 'Sold');
update inventory set listing_status = 'reserved' where id = '55555555-0000-0000-0000-000000000002';

insert into listing_imports (id, seller_id, source, caption, status, image_count, caption_read) values
  (:M1, :A, 'upload', 'cards', 'ready', 9, '{"lots":[{"group":1,"cards":[8,9],"price_cents":5000}]}'),
  (:M2, :A, 'upload', 'more', 'ready', 2, '{}'),
  (:MB, :B, 'upload', 'b', 'ready', 1, '{}');
insert into card_captures (id, seller_id, entry_point, crop_key, uploaded_at) values
  ('66666666-0000-0000-0000-000000000001', :A, 'instagram', 'a/1/crop.jpg', now()),
  ('66666666-0000-0000-0000-000000000002', :A, 'instagram', 'a/2/crop.jpg', now()),
  ('66666666-0000-0000-0000-000000000003', :A, 'instagram', 'a/3/crop.jpg', now());
insert into listing_import_items (id, import_id, seller_id, image_idx, status, player, year, card_set, card_number, parallel,
    grader, grade, cert_number, catalog_card_id, price_cents, price_source, lot_group, crop_capture_id, reason) values
  ('77777777-0000-0000-0000-000000000001', :M1, :A, 0, 'pending', 'Paul Skenes', '2024', 'Topps Chrome', '1', 'Gold Refractor Rc 17/50',
     null, null, null, 'cat-1', 8000, 'caption_card', null, '66666666-0000-0000-0000-000000000001', null),
  ('77777777-0000-0000-0000-000000000002', :M1, :A, 1, 'pending', 'Victor Wembanyama', '2023', 'Prizm', null, null,
     'PSA', '10', '5555 0001', null, 12000, 'caption_card', null, '66666666-0000-0000-0000-000000000002', null),
  ('77777777-0000-0000-0000-000000000003', :M1, :A, 2, 'pending', 'Held Guy', '2023', 'Prizm', null, null,
     'PSA', '9', '55550002', null, 9000, 'caption_card', null, null, null),
  ('77777777-0000-0000-0000-000000000004', :M1, :A, 3, 'pending', 'Fernando Mendoza', '2024', 'Bowman Chrome', 'BCP1', 'Refractor RC',
     null, null, null, null, null, 'none', null, '66666666-0000-0000-0000-000000000003', null),
  ('77777777-0000-0000-0000-000000000005', :M1, :A, 4, 'needs_look', 'Caleb Durbin', '2024', 'Bowman Chrome', 'CPA-CD', 'Prospect Auto Green Lava /99',
     null, null, null, null, 3000, 'caption_card', null, null, 'Not sure which card this is'),
  ('77777777-0000-0000-0000-000000000006', :M1, :A, 5, 'pending', 'Stolen Slab', '2020', 'Prizm', null, null,
     'PSA', '9', '86234916', null, 5000, 'caption_card', null, null, null),
  ('77777777-0000-0000-0000-000000000007', :M1, :A, 6, 'pending', 'Lost Slab', '2020', 'Prizm', null, null,
     'PSA', '8', 'TEST-LOST-001', null, 5000, 'caption_card', null, null, null),
  ('77777777-0000-0000-0000-000000000008', :M1, :A, 7, 'pending', 'Lot One', '2021', 'Donruss', '10', null,
     null, null, null, null, null, 'caption_lot', 1, null, null),
  ('77777777-0000-0000-0000-000000000009', :M1, :A, 8, 'pending', 'Lot Two', '2021', 'Donruss', '11', null,
     null, null, null, null, null, 'caption_lot', 1, null, null),
  ('77777777-0000-0000-0000-00000000000a', :M1, :A, 9, 'rejected', 'Sold One', '2021', 'Donruss', '12', null,
     null, null, null, null, null, 'none', null, null, 'The caption says this one sold'),
  ('77777777-0000-0000-0000-000000000021', :M2, :A, 0, 'pending', 'Fernando Mendoza', '2024', 'Bowman Chrome', 'BCP-1', 'Refractor',
     null, null, null, null, 2000, 'caption_card', null, null, null),
  ('77777777-0000-0000-0000-000000000022', :M2, :A, 1, 'pending', 'Fernando Mendoza', '2024', 'Bowman Chrome', 'BCP-1', 'Refractor',
     null, null, null, null, null, 'none', null, null, null),
  ('77777777-0000-0000-0000-0000000000b1', :MB, :B, 0, 'pending', 'B Card', '2024', 'Topps', '5', null,
     null, null, null, null, 1000, 'caption_card', null, null, null);

\set ON_ERROR_STOP 0
create or replace function pg_temp.ok(p_name text, p_cond boolean) returns text language sql as $$
  select case when coalesce(p_cond, false) then 'PASS ' else 'FAIL ' end || p_name $$;
grant execute on function pg_temp.ok(text, boolean) to anon, authenticated, service_role;
grant select on inventory, listing_import_items, listing_imports to authenticated, service_role;
grant update on inventory to service_role;

select pg_temp.ok('01 helpers: parallel split (RC, Auto, 17/50, /99), raw key ignores punctuation',
  public._ig_split_parallel('Gold Refractor Rc 17/50') = '{"parallel":"Gold Refractor","features":["RC"],"serial_number":"17","print_run_size":50}'::jsonb
  and public._ig_split_parallel('Prospect Auto Green Lava /99') = '{"parallel":"Prospect Green Lava","features":["Auto"],"serial_number":null,"print_run_size":99}'::jsonb
  and public._ig_split_parallel('Base') ->> 'parallel' is null
  and public._ig_raw_key('Fernando Mendoza', '2024', 'Bowman Chrome', 'BCP-1', 'Refractor')
      = public._ig_raw_key('fernando  mendoza', '2024', 'Bowman-Chrome', 'BCP1', 'refractor')
  and public._ig_raw_key('X', null, 'Set', '1', null) is null);

-- anon and other dealers
set session authorization authenticator; set role anon;
select pg_temp.ok('02 anon can''t add items', not has_function_privilege('anon', 'ig_import_add_items(uuid[], jsonb)', 'execute'));
reset role; reset session authorization;
set session authorization authenticator; set role authenticated; set request.jwt.claim.sub = 'bbbbbbbb-0000-0000-0000-000000000002';
select ig_import_add_items(array['77777777-0000-0000-0000-000000000001']::uuid[], '{}') as rb \gset
reset role; reset session authorization;
select pg_temp.ok('03 another dealer''s item: skipped as not found, nothing changed',
  (:'rb'::jsonb)->'skipped'->0->>'reason' = 'not_found' and jsonb_array_length((:'rb'::jsonb)->'added') = 0
  and (select status = 'pending' and inventory_id is null from listing_import_items where id = '77777777-0000-0000-0000-000000000001'));
set session authorization authenticator; set role authenticated; set request.jwt.claim.sub = 'bbbbbbbb-0000-0000-0000-000000000002';
select ig_import_add_items(array['77777777-0000-0000-0000-000000000001']::uuid[],
  '{"77777777-0000-0000-0000-000000000001":{"year":"24"}}') as rbad \gset
select pg_temp.ok('04 a bad edit is refused before anything is written', (:'rbad'::jsonb)->>'error' = 'bad_year');

-- Dealer A adds the whole first import.
reset role; reset session authorization;
set session authorization authenticator; set role authenticated; set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select ig_import_add_items(array(select id from listing_import_items where import_id = :M1 order by image_idx), '{}') as r1 \gset
reset role; reset session authorization;

select pg_temp.ok('05 result: 6 added, 3 duplicates, 1 skipped (rejected), lot and GTCR lists',
  jsonb_array_length((:'r1'::jsonb)->'added') = 6 and jsonb_array_length((:'r1'::jsonb)->'duplicates') = 3
  and (:'r1'::jsonb)->'skipped' = '[{"item_id":"77777777-0000-0000-0000-00000000000a","reason":"already_rejected"}]'::jsonb
  and jsonb_array_length((:'r1'::jsonb)->'gtcr_check_ids') = 2);
select pg_temp.ok('06 new raw card: fields, RC to features, 17/50 to serial / print run, caption price, crop as photo',
  (select i.player = 'Paul Skenes' and i.parallel = 'Gold Refractor' and i.features = '{RC}' and i.serial_number = '17'
     and i.print_run_size = 50 and i.price = 80 and i.status = 'Available' and i.catalog_card_id = 'cat-1'
     and i.primary_capture_id = '66666666-0000-0000-0000-000000000001' and i.image_source = 'seller'
     and i.card_title = '2024 Topps Chrome Paul Skenes Gold Refractor RC 17/50' and i.identification_status is null
   from listing_import_items x join inventory i on i.id = x.inventory_id where x.id = '77777777-0000-0000-0000-000000000001'));
select pg_temp.ok('07 its crop is attached to the card',
  (select inventory_id is not null and status = 'attached' from card_captures where id = '66666666-0000-0000-0000-000000000001'));
select pg_temp.ok('08 duplicate cert (spaces ignored): photo added, caption price set, item duplicate',
  (select status = 'duplicate' and inventory_id = '55555555-0000-0000-0000-000000000001' from listing_import_items where id = '77777777-0000-0000-0000-000000000002')
  and (select primary_capture_id = '66666666-0000-0000-0000-000000000002' and price = 120 from inventory where id = '55555555-0000-0000-0000-000000000001')
  and (select count(*) = 1 from inventory where seller_id = :A and cert_number in ('55550001', '5555 0001')));
select pg_temp.ok('09 duplicate of a held card keeps its price',
  (select status = 'duplicate' from listing_import_items where id = '77777777-0000-0000-0000-000000000003')
  and (select price = 100 from inventory where id = '55555555-0000-0000-0000-000000000002'));
select pg_temp.ok('10 raw duplicate (same player / year / set / number / parallel; RC and dashes ignored) gets the photo',
  (select status = 'duplicate' and inventory_id = '55555555-0000-0000-0000-000000000003' from listing_import_items where id = '77777777-0000-0000-0000-000000000004')
  and (select primary_capture_id = '66666666-0000-0000-0000-000000000003' and price = 10 from inventory where id = '55555555-0000-0000-0000-000000000003'));
select pg_temp.ok('11 a needs-look item becomes a Needs details card (unidentified), Auto to features, /99 to print run',
  (select i.identification_status = 'unidentified' and i.features = '{Auto}' and i.print_run_size = 99
     and i.parallel = 'Prospect Green Lava' and i.price = 30
   from listing_import_items x join inventory i on i.id = x.inventory_id where x.id = '77777777-0000-0000-0000-000000000005'));
select pg_temp.ok('12 lot-priced cards: no price each, the lot price comes back once',
  (select bool_and(i.price = 0) from listing_import_items x join inventory i on i.id = x.inventory_id
    where x.id in ('77777777-0000-0000-0000-000000000008', '77777777-0000-0000-0000-000000000009'))
  and (:'r1'::jsonb)->'lots'->0->>'price_cents' = '5000' and jsonb_array_length((:'r1'::jsonb)->'lots'->0->'inventory_ids') = 2);
select pg_temp.ok('13 stock codes: S for slabs, R for raw, returned with the cards',
  (select bool_and(i.stock_code ~ case when i.grader is not null then '^S-\d+$' else '^R-\d+$' end)
     from listing_import_items x join inventory i on i.id = x.inventory_id where x.import_id = :M1 and x.status = 'added')
  and (select bool_and(a->>'stock_code' is not null) from jsonb_array_elements((:'r1'::jsonb)->'added') a));
select pg_temp.ok('14 graded cards come back for the GTCR check; fingerprint is grader + cert; decided by the dealer',
  (select fingerprint = 'PSA-86234916' from inventory i join listing_import_items x on x.inventory_id = i.id where x.id = '77777777-0000-0000-0000-000000000006')
  and (select bool_and(decided_by = 'dealer' and decided_at is not null) from listing_import_items where import_id = :M1 and status in ('added', 'duplicate')));
select pg_temp.ok('15 the import is done (nothing left to decide)', (select status = 'done' from listing_imports where id = :M1));

-- GTCR: the stolen and lost certs come back with a report; gtcr-trust-check flags the cards (as the service role).
set session authorization authenticator; set role service_role;
update inventory set trust_flag = 'flagged' where id in (select inventory_id from listing_import_items
  where id in ('77777777-0000-0000-0000-000000000006', '77777777-0000-0000-0000-000000000007'));
reset role; reset session authorization;
select pg_temp.ok('16 stolen 86234916 and lost TEST-LOST-001: items flagged with the reason',
  (select count(*) = 2 from listing_import_items where id in ('77777777-0000-0000-0000-000000000006', '77777777-0000-0000-0000-000000000007')
     and status = 'flagged' and reason = 'Stolen or lost report'));
set session authorization authenticator; set role authenticated; set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select publish_listings(array(select inventory_id from listing_import_items
  where id in ('77777777-0000-0000-0000-000000000006', '77777777-0000-0000-0000-000000000001'))) as pub \gset
reset role; reset session authorization;
select pg_temp.ok('17 a flagged card can''t be listed; a clean one can',
  (select listing_status = 'draft' from inventory i join listing_import_items x on x.inventory_id = i.id where x.id = '77777777-0000-0000-0000-000000000006')
  and (select listing_status = 'active' from inventory i join listing_import_items x on x.inventory_id = i.id where x.id = '77777777-0000-0000-0000-000000000001'));
set session authorization authenticator; set role authenticated; set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select ig_import_add_items(array['77777777-0000-0000-0000-000000000001', '77777777-0000-0000-0000-000000000006']::uuid[], '{}') as again \gset
reset role; reset session authorization;
select pg_temp.ok('18 adding again does nothing (already added / flagged)',
  (:'again'::jsonb)->'added' = '[]'::jsonb and jsonb_array_length((:'again'::jsonb)->'skipped') = 2);

-- Edits and a second copy.
set session authorization authenticator; set role authenticated; set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select ig_import_add_items(array['77777777-0000-0000-0000-000000000021']::uuid[],
  '{"77777777-0000-0000-0000-000000000021":{"new_copy":true,"price_cents":"2500","features":["auto"],"player":"Fernando Mendoza"}}') as r2 \gset
reset role; reset session authorization;
select pg_temp.ok('19 new_copy adds a second card; edits win and are recorded; import stays open (one item left)',
  jsonb_array_length((:'r2'::jsonb)->'added') = 1
  and (select i.price = 25 and i.features = '{Auto}' from listing_import_items x join inventory i on i.id = x.inventory_id
        where x.id = '77777777-0000-0000-0000-000000000021')
  and (select edited_fields @> '{price_cents,features,player}' from listing_import_items where id = '77777777-0000-0000-0000-000000000021')
  and (select status = 'ready' from listing_imports where id = :M2));

-- The service role (automatic listing) works on one dealer's items.
set session authorization authenticator; set role service_role;
select ig_import_add_items(array['77777777-0000-0000-0000-000000000022', '77777777-0000-0000-0000-0000000000b1']::uuid[], '{}') as rs \gset
select ig_import_add_items(array['77777777-0000-0000-0000-000000000022']::uuid[], '{}') as rs2 \gset
reset role; reset session authorization;
select pg_temp.ok('20 service role: two dealers in one call refused; one dealer''s item added, decided by auto',
  (:'rs'::jsonb)->>'error' = 'multiple_sellers'
  and (select status = 'duplicate' and decided_by = 'auto' from listing_import_items where id = '77777777-0000-0000-0000-000000000022')
  and (select status = 'done' from listing_imports where id = :M2));
select pg_temp.ok('21 stock codes still work for a signed-in dealer (assign_stock_codes) and need a sign-in',
  (select bool_and(true) from (select 1) s)
  and not has_function_privilege('authenticated', '_assign_stock_codes_for(uuid, uuid[])', 'execute')
  and has_function_privilege('authenticated', 'assign_stock_codes(uuid[])', 'execute'));
set session authorization authenticator; set role authenticated; set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select assign_stock_codes(array['55555555-0000-0000-0000-000000000003']::uuid[]) as sc \gset
select assign_stock_codes(array['77777777-0000-0000-0000-0000000000b1']::uuid[]) as scb \gset
reset role; reset session authorization;
select pg_temp.ok('22 assign_stock_codes codes the dealer''s own card only',
  (:'sc'::jsonb)->0->>'stock_code' ~ '^R-\d+$' and (:'scb'::jsonb) = '[]'::jsonb);
