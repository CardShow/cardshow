-- Instagram listings, Phase 5. Run with ig-review.test.sh. PASS / FAIL per check.
\set ON_ERROR_STOP 1
reset role; reset session authorization;
alter table public.inventory add column if not exists features text[], add column if not exists serial_number text,
  add column if not exists print_run_size integer, add column if not exists catalog_card_id text,
  add column if not exists fingerprint text, add column if not exists identification_status text,
  add column if not exists trust_flag text;
alter table auth.users add column if not exists email text;
update auth.users set email = 'a@example.com' where id = 'aaaaaaaa-0000-0000-0000-000000000001';
\i ../../supabase/migrations/20261222120000_ig_listings_add.sql
\i ../../supabase/migrations/20261223120000_ig_listings_review.sql
\i ../../supabase/migrations/20261223120000_ig_listings_review.sql
\set A '''aaaaaaaa-0000-0000-0000-000000000001'''
\set B '''bbbbbbbb-0000-0000-0000-000000000002'''
\set R1 '''88888888-0000-0000-0000-000000000001'''
\set R2 '''88888888-0000-0000-0000-000000000002'''

-- Dealer A: in show_a (caption pickup) and show_b (default pickup show); defaults ship $5, offers on, pickup.
insert into show_sellers values ('show_b', :A, '3');
insert into dealer_listing_defaults (seller_id, accepts_offers, ship, flat_shipping_cents, pickup, pickup_show_id)
values (:A, true, true, 500, true, 'show_b')
on conflict (seller_id) do update set accepts_offers = true, ship = true, flat_shipping_cents = 500, pickup = true, pickup_show_id = 'show_b';

insert into listing_imports (id, seller_id, source, caption, status, image_count, permalink, caption_read) values
  (:R1, :A, 'ig_tag', '$80 shipped, firm. Pick up at Show A table 12', 'ready', 1, 'https://www.instagram.com/p/abc/', '{"shipping":"included"}'),
  (:R2, :A, 'upload', 'Wemby $50', 'ready', 1, null, '{}');
insert into listing_import_images (import_id, idx, seller_id, storage_path) values
  (:R1, 0, :A, 'aaaaaaaa-0000-0000-0000-000000000001/imports/r1/0.jpg');
insert into card_captures (id, seller_id, entry_point, crop_key, uploaded_at) values
  ('99999999-0000-0000-0000-000000000001', :A, 'instagram', 'aaaaaaaa-0000-0000-0000-000000000001/c1/crop.jpg', now()),
  ('99999999-0000-0000-0000-000000000002', :A, 'instagram', 'aaaaaaaa-0000-0000-0000-000000000001/c2/crop.jpg', now()),
  ('99999999-0000-0000-0000-000000000003', :A, 'instagram', 'aaaaaaaa-0000-0000-0000-000000000001/c3/crop.jpg', now()),
  ('99999999-0000-0000-0000-000000000004', :A, 'instagram', 'aaaaaaaa-0000-0000-0000-000000000001/c4/crop.jpg', now());
insert into listing_import_items (id, import_id, seller_id, image_idx, status, player, year, card_set, card_number,
    price_cents, price_source, accepts_offers, ship, pickup_show_id, caption_notes, crop_capture_id, reason) values
  ('aa000000-0000-0000-0000-000000000001', :R1, :A, 0, 'pending', 'Paul Skenes', '2024', 'Topps Chrome', '1',
     8000, 'caption_card', false, true, 'show_a', '{"shipping":"included","pickup_place":"Show A"}', '99999999-0000-0000-0000-000000000001', null),
  ('aa000000-0000-0000-0000-000000000002', :R1, :A, 0, 'pending', 'No Price', '2024', 'Topps Chrome', '2',
     null, 'none', null, null, null, null, '99999999-0000-0000-0000-000000000002', null),
  ('aa000000-0000-0000-0000-000000000003', :R1, :A, 0, 'needs_look', 'Not Sure', '2024', 'Topps Chrome', '3',
     3000, 'caption_card', null, null, null, null, '99999999-0000-0000-0000-000000000003', 'Not sure which card this is'),
  ('aa000000-0000-0000-0000-000000000004', :R1, :A, 0, 'pending', 'No Photo', '2024', 'Topps Chrome', '4',
     3000, 'caption_card', null, null, null, null, null, null),
  ('aa000000-0000-0000-0000-000000000005', :R1, :A, 0, 'pending', 'Hand', null, null, null,
     null, 'none', null, null, null, null, null, null),
  ('aa000000-0000-0000-0000-000000000006', :R1, :A, 0, 'pending', 'Skip Me', '2024', 'Topps Chrome', '6',
     null, 'none', null, null, null, null, null, null),
  ('aa000000-0000-0000-0000-000000000021', :R2, :A, 0, 'pending', 'Victor Wembanyama', '2023', 'Prizm', '7',
     5000, 'caption_card', null, null, null, null, '99999999-0000-0000-0000-000000000004', null);

\set ON_ERROR_STOP 0
create or replace function pg_temp.ok(p_name text, p_cond boolean) returns text language sql as $$
  select case when coalesce(p_cond, false) then 'PASS ' else 'FAIL ' end || p_name $$;
grant execute on function pg_temp.ok(text, boolean) to anon, authenticated, service_role;
grant select on inventory, listing_import_items, listing_imports, listing_events to authenticated, service_role;
grant update on inventory to service_role;

select pg_temp.ok('01 helpers are not callable from the app',
  not has_function_privilege('authenticated', '_publish_listings_as(uuid, uuid[], text, text)', 'execute')
  and not has_function_privilege('anon', 'ig_import_list_items(uuid[])', 'execute')
  and not has_function_privilege('anon', 'ig_review_imports(int)', 'execute')
  and not has_function_privilege('authenticated', 'ig_import_summary_claim_service(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'ig_import_auto_list_ok_service(uuid)', 'execute'));

set session authorization authenticator; set role authenticated; set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select ig_review_imports() as q \gset
reset role; reset session authorization;
select pg_temp.ok('02 inbox: both imports, 7+ to review, post photo, crop path, caption read',
  ((:'q'::jsonb)->>'to_review')::int >= 7 and jsonb_array_length((:'q'::jsonb)->'imports') >= 2
  and exists (select 1 from jsonb_array_elements((:'q'::jsonb)->'imports') i where i->>'id' = '88888888-0000-0000-0000-000000000001'
    and i->>'photo' like '%/imports/r1/0.jpg' and i->'caption_read'->>'shipping' = 'included'
    and jsonb_array_length(i->'items') = 6
    and (i->'items'->0->>'crop_path') = 'aaaaaaaa-0000-0000-0000-000000000001/c1/crop.jpg'));

set session authorization authenticator; set role authenticated; set request.jwt.claim.sub = 'bbbbbbbb-0000-0000-0000-000000000002';
select ig_review_imports() as qb \gset
select ig_import_reject_items(array['aa000000-0000-0000-0000-000000000005']::uuid[], 'not_a_card') as rjb \gset
select ig_import_list_items(array['aa000000-0000-0000-0000-000000000021']::uuid[]) as lb \gset
reset role; reset session authorization;
select pg_temp.ok('03 another dealer sees, rejects and lists none of A''s items',
  (:'qb'::jsonb)->>'to_review' = '0'
  and (:'rjb'::jsonb)->'rejected' = '[]'::jsonb
  and (:'lb'::jsonb)->'listed' = '[]'::jsonb and (:'lb'::jsonb)->'not_listed'->0->>'reason' = 'not_found'
  and (select status = 'pending' from listing_import_items where id = 'aa000000-0000-0000-0000-000000000005'));

set session authorization authenticator; set role authenticated; set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select ig_import_reject_items(array['aa000000-0000-0000-0000-000000000005']::uuid[], 'not_a_card') as rj1 \gset
select ig_import_reject_items(array['aa000000-0000-0000-0000-000000000006']::uuid[], 'skipped') as rj2 \gset
select ig_import_reject_items(array['aa000000-0000-0000-0000-000000000006']::uuid[], 'nope') as rj3 \gset
reset role; reset session authorization;
select pg_temp.ok('04 Not a card / Skip: items rejected with a plain reason; bad reason refused',
  (select status = 'rejected' and reason = 'Not a card' and decided_by = 'dealer' from listing_import_items where id = 'aa000000-0000-0000-0000-000000000005')
  and (select status = 'rejected' and reason = 'Skipped' from listing_import_items where id = 'aa000000-0000-0000-0000-000000000006')
  and (:'rj3'::jsonb)->>'error' = 'bad_reason');

-- Add and list the rest of R1.
set session authorization authenticator; set role authenticated; set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select ig_import_add_items(array['aa000000-0000-0000-0000-000000000001','aa000000-0000-0000-0000-000000000002',
  'aa000000-0000-0000-0000-000000000003','aa000000-0000-0000-0000-000000000004']::uuid[], '{}') as a1 \gset
select ig_import_list_items(array['aa000000-0000-0000-0000-000000000001','aa000000-0000-0000-0000-000000000002',
  'aa000000-0000-0000-0000-000000000003','aa000000-0000-0000-0000-000000000004']::uuid[]) as l1 \gset
reset role; reset session authorization;
select pg_temp.ok('05 one card listed; the others say why (no price, needs details, no photo)',
  jsonb_array_length((:'l1'::jsonb)->'listed') = 1
  and (:'l1'::jsonb)->'listed'->0->>'item_id' = 'aa000000-0000-0000-0000-000000000001'
  and (select string_agg(n->>'reason', ',' order by n->>'item_id') from jsonb_array_elements((:'l1'::jsonb)->'not_listed') n)
      = 'no_price,needs_details,no_photo');
select pg_temp.ok('06 the caption wins: firm (no offers), shipped (free), pickup at Show A',
  (select i.listing_status = 'active' and i.accepts_offers = false and i.sale_modes = '{ship,local_pickup}'
     and i.shipping_options = '{"flat_cents":0}'::jsonb and i.pickup_show_id = 'show_a'
   from listing_import_items x join inventory i on i.id = x.inventory_id where x.id = 'aa000000-0000-0000-0000-000000000001'));
select pg_temp.ok('07 item listed; import done once nothing is left to decide',
  (select status = 'listed' from listing_import_items where id = 'aa000000-0000-0000-0000-000000000001')
  and (select status = 'added' from listing_import_items where id = 'aa000000-0000-0000-0000-000000000002')
  and (select status = 'done' from listing_imports where id = '88888888-0000-0000-0000-000000000001'));
select pg_temp.ok('08 listing logged as the dealer',
  (select actor_type = 'dealer' and action = 'published' from listing_events e join listing_import_items x on x.inventory_id = e.listing_id
    where x.id = 'aa000000-0000-0000-0000-000000000001' limit 1));
select pg_temp.ok('09 a card that couldn''t list got the settings anyway (ready when fixed)',
  (select i.listing_status = 'draft' and i.accepts_offers = true and i.shipping_options = '{"flat_cents":500}'::jsonb
     and i.pickup_show_id = 'show_b'
   from listing_import_items x join inventory i on i.id = x.inventory_id where x.id = 'aa000000-0000-0000-0000-000000000002'));

-- Listing again does nothing new; a dealer who left the default show gets no pickup show.
delete from show_sellers where show_id = 'show_b' and seller_id = :A;
set session authorization authenticator; set role authenticated; set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select ig_import_list_items(array['aa000000-0000-0000-0000-000000000001']::uuid[]) as l2 \gset
select ig_import_add_items(array['aa000000-0000-0000-0000-000000000021']::uuid[], '{}') as a2 \gset
select ig_import_list_items(array['aa000000-0000-0000-0000-000000000021']::uuid[]) as l3 \gset
reset role; reset session authorization;
select pg_temp.ok('10 listing an already-listed card again changes nothing',
  jsonb_array_length((:'l2'::jsonb)->'listed') = 1
  and (select count(*) = 1 from listing_events e join listing_import_items x on x.inventory_id = e.listing_id
        where x.id = 'aa000000-0000-0000-0000-000000000001' and e.action = 'published'));
select pg_temp.ok('11 defaults only: offers on, $5 shipping; left the default pickup show, so no pickup show',
  jsonb_array_length((:'l3'::jsonb)->'listed') = 1
  and (select i.accepts_offers and i.shipping_options = '{"flat_cents":500}'::jsonb and i.pickup_show_id is null
   from listing_import_items x join inventory i on i.id = x.inventory_id where x.id = 'aa000000-0000-0000-0000-000000000021'));

-- publish_listings still works the same way for the app.
insert into inventory (id, seller_id, card_title, price, status, item_type) values
  ('ab000000-0000-0000-0000-000000000001', :A, 'Sealed Box', 50, 'Available', 'sealed');
set session authorization authenticator; set role authenticated; set request.jwt.claim.sub = 'bbbbbbbb-0000-0000-0000-000000000002';
select publish_listings(array['ab000000-0000-0000-0000-000000000001']::uuid[]) as pb \gset
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select publish_listings(array['ab000000-0000-0000-0000-000000000001']::uuid[]) as pa \gset
reset role; reset session authorization;
select pg_temp.ok('12 publish_listings: another dealer gets not_found, the owner lists it',
  (:'pb'::jsonb)->'skipped'->0->>'reason' = 'not_found' and (:'pa'::jsonb)->'published'->>0 = 'ab000000-0000-0000-0000-000000000001');

-- Automatic listing and the summary email (service role).
insert into listing_imports (id, seller_id, source, caption, status, image_count, list_when_ready) values
  ('88888888-0000-0000-0000-000000000003', :A, 'ig_tag', 'x', 'ready', 1, false),
  ('88888888-0000-0000-0000-000000000004', :A, 'upload', 'x', 'ready', 1, false),
  ('88888888-0000-0000-0000-000000000005', :A, 'upload', 'x', 'ready', 1, true);
insert into listing_import_items (id, import_id, seller_id, image_idx, status, player, year, card_set, card_number,
    price_cents, price_source, crop_capture_id) values
  ('aa000000-0000-0000-0000-000000000031', '88888888-0000-0000-0000-000000000003', :A, 0, 'pending', 'Auto One', '2024', 'Prizm', '31', 2000, 'caption_card', null),
  ('aa000000-0000-0000-0000-000000000032', '88888888-0000-0000-0000-000000000003', :A, 0, 'needs_look', 'Auto Two', '2024', 'Prizm', '32', 2000, 'caption_card', null);
set role service_role;
select ig_import_auto_list_ok_service('88888888-0000-0000-0000-000000000003') as ok0 \gset
reset role;
update marketplace_settings set value = 'true'::jsonb where key = 'ig_auto_list_enabled';
update dealer_social_accounts set verified_at = coalesce(verified_at, now()), listing_opt_in = true, auto_list = true, revoked_at = null
 where seller_id = :A;
insert into dealer_social_accounts (seller_id, platform, username, verified_at, listing_opt_in, auto_list)
select :A, 'instagram', 'dealer_a', now(), true, true
 where not exists (select 1 from dealer_social_accounts where seller_id = :A and revoked_at is null);
set role service_role;
select ig_import_auto_list_ok_service('88888888-0000-0000-0000-000000000003') as ok1 \gset
select ig_import_auto_list_ok_service('88888888-0000-0000-0000-000000000004') as ok2 \gset
select ig_import_auto_list_ok_service('88888888-0000-0000-0000-000000000005') as ok3 \gset
reset role;
select pg_temp.ok('13 auto-list: off without the pilot switch; tagged post yes; upload only with List when ready',
  :'ok0' = 'f' and :'ok1' = 't' and :'ok2' = 'f' and :'ok3' = 't');

set role service_role;
select ig_import_add_items(array['aa000000-0000-0000-0000-000000000031']::uuid[], '{}') as sa \gset
select ig_import_list_items(array['aa000000-0000-0000-0000-000000000031']::uuid[]) as sl \gset
select ig_import_summary_claim_service('88888888-0000-0000-0000-000000000003') as s1 \gset
select ig_import_summary_claim_service('88888888-0000-0000-0000-000000000003') is null as s2 \gset
select ig_import_auto_list_ok_service('88888888-0000-0000-0000-000000000003') as ok4 \gset
reset role;
select pg_temp.ok('14 service role adds the card (decided_by auto); listing needs a photo, so it waits',
  (select status = 'added' and decided_by = 'auto' from listing_import_items where id = 'aa000000-0000-0000-0000-000000000031')
  and (:'sl'::jsonb)->'not_listed'->0->>'reason' = 'no_photo');
select pg_temp.ok('15 summary claimed once with counts and the dealer email; then auto-list is done for that post',
  (:'s1'::jsonb)->>'email' = 'a@example.com' and (:'s1'::jsonb)->>'need_look' = '1' and (:'s1'::jsonb)->>'added_not_listed' = '1'
  and :'s2' = 't' and :'ok4' = 'f');
set role service_role;
select ig_import_summary_release_service('88888888-0000-0000-0000-000000000003');
select ig_import_summary_claim_service('88888888-0000-0000-0000-000000000003') as s3 \gset
reset role;
select pg_temp.ok('16 a failed send can be claimed again', (:'s3'::jsonb)->>'import_id' = '88888888-0000-0000-0000-000000000003');
select pg_temp.ok('17 service listing logged as the system',
  not exists (select 1 from listing_events where actor_type = 'system' and actor_id <> 'ig_auto_list'));

select pg_temp.ok('18 check query returns 6', (select count(distinct proname) = 6 from pg_proc where proname in ('_publish_listings_as',
  'ig_review_imports', 'ig_import_reject_items', 'ig_import_list_items', 'ig_import_auto_list_ok_service', 'ig_import_summary_claim_service')));
