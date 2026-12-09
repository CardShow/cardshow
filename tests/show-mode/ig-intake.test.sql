-- Instagram listings, Phase 2. Run with ig-intake.test.sh (after the Phase 1 test data). PASS / FAIL per check.
\set ON_ERROR_STOP 1
reset role; reset session authorization;
\i ../../supabase/migrations/20261220120000_ig_listings_intake.sql
\i ../../supabase/migrations/20261220120000_ig_listings_intake.sql
\set A '''aaaaaaaa-0000-0000-0000-000000000001'''
\set B '''bbbbbbbb-0000-0000-0000-000000000002'''
\set U1 '''22222222-0000-0000-0000-000000000001'''
\set U2 '''22222222-0000-0000-0000-000000000002'''
-- Dealer A: verified + opted in. Dealer B: verified, not opted in.
delete from dealer_social_accounts;
insert into dealer_social_accounts (seller_id, platform, username, verified_at, verify_method, listing_opt_in)
values (:A, 'instagram', 'dealer_a.cards', now(), 'code', true),
       (:B, 'instagram', 'dealer_b_ig', now(), 'code', false);
-- photos the upload screen put in dealer A's folder
insert into storage.objects (bucket_id, name) values
  ('card-captures', 'aaaaaaaa-0000-0000-0000-000000000001/imports/22222222-0000-0000-0000-000000000001/0.jpg'),
  ('card-captures', 'aaaaaaaa-0000-0000-0000-000000000001/imports/22222222-0000-0000-0000-000000000001/1.jpg');

\set ON_ERROR_STOP 0
create or replace function pg_temp.ok(p_name text, p_cond boolean) returns text language sql as $$
  select case when coalesce(p_cond, false) then 'PASS ' else 'FAIL ' end || p_name $$;
grant execute on function pg_temp.ok(text, boolean) to anon, authenticated, service_role;

select pg_temp.ok('01 status takes uploading; image rows can be links',
  (select pg_get_constraintdef(oid) ~ 'uploading' from pg_constraint where conname = 'listing_imports_status_check')
  and (select not attnotnull from pg_attribute where attrelid = 'public.listing_import_images'::regclass and attname = 'storage_path'));
select pg_temp.ok('02 limits in marketplace_settings', (select count(*) = 4 from marketplace_settings where key like 'ig_import_%'));

set session authorization authenticator;
-- ── Tagged posts (service role) ─────────────────────────────────────────────
set role service_role;
select pg_temp.ok('03 account lookup: verified + opted-in dealer found',
  ig_listing_account_service('@Dealer_A.Cards')->>'seller_id' = 'aaaaaaaa-0000-0000-0000-000000000001');
select pg_temp.ok('04 account lookup: not opted in, or unknown, is no_account',
  ig_listing_account_service('dealer_b_ig')->>'error' = 'no_account' and ig_listing_account_service('stranger')->>'error' = 'no_account');
select ig_import_create_service(jsonb_build_object('seller_id', :A, 'external_id', 'm100',
  'permalink', 'https://www.instagram.com/p/ABC/', 'caption', 'Wemby PSA 10 $400 OBO, DM me', 'posted_at', now(),
  'images', '[{"idx":0,"path":"aaaaaaaa-0000-0000-0000-000000000001/imports/x/0.jpg","media_type":"image/jpeg"}]'::jsonb)) as t1 \gset
select pg_temp.ok('05 tagged post import created: received, listing, raw caption kept, image row',
  (:'t1'::jsonb)->'import'->>'status' = 'received' and (select intent = 'listing' and caption = 'Wemby PSA 10 $400 OBO, DM me'
     and caption_hash is not null and quota_day = (now() at time zone 'America/Los_Angeles')::date and not list_when_ready
     from listing_imports where external_id = 'm100')
  and (select count(*) = 1 from listing_import_images i join listing_imports l on l.id = i.import_id where l.external_id = 'm100'));
select pg_temp.ok('06 same media id again: the same import, nothing new',
  (ig_import_create_service(jsonb_build_object('seller_id', :A, 'external_id', 'm100', 'images', '[]'::jsonb)))->>'already' = 'true'
  and (select count(*) = 1 from listing_imports where external_id = 'm100'));
select pg_temp.ok('07 a dealer who did not opt in gets nothing',
  ig_import_create_service(jsonb_build_object('seller_id', :B, 'external_id', 'm200', 'images', '[]'::jsonb))->>'error' = 'not_opted_in');
select pg_temp.ok('08 more than 10 photos refused',
  ig_import_create_service(jsonb_build_object('seller_id', :A, 'external_id', 'm300',
    'images', (select jsonb_agg(jsonb_build_object('idx', g, 'path', 'p' || g)) from generate_series(0, 10) g)))->>'error' = 'too_many_photos');
reset role;
set role authenticated; set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select pg_temp.ok('09 dealers cannot call the service functions',
  not has_function_privilege('authenticated', 'ig_import_create_service(jsonb)', 'execute')
  and not has_function_privilege('authenticated', 'ig_listing_account_service(text)', 'execute'));

-- ── Upload screen (dealer A) ────────────────────────────────────────────────
\set IMGS '''[{"idx":0,"path":"aaaaaaaa-0000-0000-0000-000000000001/imports/22222222-0000-0000-0000-000000000001/0.jpg"},{"idx":1,"path":"aaaaaaaa-0000-0000-0000-000000000001/imports/22222222-0000-0000-0000-000000000001/1.jpg"}]'''
select pg_temp.ok('10 a photo that is not in storage is refused',
  ig_import_upload(:U2, 'upload', 'x', null, '[{"idx":0,"path":"aaaaaaaa-0000-0000-0000-000000000001/imports/22222222-0000-0000-0000-000000000002/0.jpg"}]'::jsonb)->>'error' = 'photo_missing');
select pg_temp.ok('11 a path outside the dealer''s own import folder is refused',
  ig_import_upload(:U2, 'upload', 'x', null, '[{"idx":0,"path":"bbbbbbbb-0000-0000-0000-000000000002/imports/22222222-0000-0000-0000-000000000002/0.jpg"}]'::jsonb)->>'error' = 'bad_path'
  and ig_import_upload(:U2, 'upload', 'x', null, :IMGS::jsonb)->>'error' = 'bad_path');
select pg_temp.ok('12 a link that is not Instagram, and a caption over 2,200 characters, are refused',
  ig_import_upload(:U1, 'upload', 'x', 'https://evil.example/p/1', :IMGS::jsonb)->>'error' = 'bad_link'
  and ig_import_upload(:U1, 'upload', repeat('a', 2201), null, :IMGS::jsonb)->>'error' = 'caption_too_long');
select pg_temp.ok('13 no photos refused', ig_import_upload(:U1, 'upload', 'x', null, '[]'::jsonb)->>'error' = 'no_photos');
select ig_import_upload(:U1, 'upload', '  1. Wemby $80  2. Luka $60 shipped  ', 'https://www.instagram.com/p/XYZ123/', :IMGS::jsonb, true) as u1 \gset
select pg_temp.ok('14 upload recorded: 2 photos, received, caption trimmed, list when ready refused (pilot switch off)',
  (:'u1'::jsonb)->>'ok' = 'true' and (:'u1'::jsonb)->'import'->>'status' = 'received'
  and ((:'u1'::jsonb)->'import'->>'image_count')::int = 2 and ((:'u1'::jsonb)->>'list_when_ready_off')::boolean
  and (select caption = '1. Wemby $80  2. Luka $60 shipped' and source = 'upload' from listing_imports where id = :U1));
select pg_temp.ok('15 the same upload again (outbox retry) adds nothing',
  ig_import_upload(:U1, 'upload', 'other', null, :IMGS::jsonb)->>'already' = 'true' and (select count(*) = 1 from listing_imports where id = :U1));
select pg_temp.ok('16 ig_my_imports lists the dealer''s imports and today''s use',
  (select jsonb_array_length(r->'imports') >= 2 and (r->'limits'->>'images_today')::int = 3 and (r->'limits'->>'imports_today')::int = 2
   and (r->'imports'->0->>'caption_excerpt') is not null from (select ig_my_imports() r) x));
select pg_temp.ok('17 dealer A reads own imports only (RLS)', (select count(*) = 0 from listing_imports where seller_id <> auth.uid()));
reset role;
set role authenticated; set request.jwt.claim.sub = 'bbbbbbbb-0000-0000-0000-000000000002';
select pg_temp.ok('18 dealer B cannot claim dealer A''s import id',
  ig_import_upload(:U1, 'upload', 'x', null, '[]'::jsonb)->>'error' = 'bad_input');
select pg_temp.ok('19 dealer B sees none of dealer A''s imports', (select count(*) = 0 from listing_imports)
  and (select jsonb_array_length(ig_my_imports()->'imports') = 0));
reset role;
set role authenticated; set request.jwt.claim.sub = 'cccccccc-0000-0000-0000-000000000003';
select pg_temp.ok('20 a signed-in non-seller is refused', ig_import_upload(:U2, 'upload', 'x', null, :IMGS::jsonb)->>'error' = 'not_a_seller');
reset role;

-- ── Daily limits ────────────────────────────────────────────────────────────
reset session authorization;
-- dealer A already has 3 images today; 97 more fills the day
insert into listing_imports (seller_id, source, status, image_count, quota_day)
select :A, 'upload', 'received', 97, (now() at time zone 'America/Los_Angeles')::date;
set session authorization authenticator; set role service_role;
select ig_import_create_service(jsonb_build_object('seller_id', :A, 'external_id', 'm400',
  'images', '[{"idx":0,"path":"a"}]'::jsonb)) as t4 \gset
select pg_temp.ok('21 over the dealer''s 100 a day: waits for tomorrow',
  ((:'t4'::jsonb)->'import'->>'waiting_for_limit')::boolean
  and (select quota_day = (now() at time zone 'America/Los_Angeles')::date + 1 and not_before > now() from listing_imports where external_id = 'm400'));
reset role; reset session authorization;
update dealer_social_accounts set listing_opt_in = true where seller_id = :B;
insert into listing_imports (seller_id, source, status, image_count, quota_day)
select :B, 'upload', 'received', 100, (now() at time zone 'America/Los_Angeles')::date + d from generate_series(0, 1) d;
update marketplace_settings set value = '100' where key = 'ig_import_platform_daily_images';
set session authorization authenticator; set role service_role;
select pg_temp.ok('22 platform limit: the next day with room for both the dealer and the platform',
  (ig_import_create_service(jsonb_build_object('seller_id', :A, 'external_id', 'm500', 'images', '[{"idx":0,"path":"a"},{"idx":1,"path":"b"}]'::jsonb)))->'import'->>'quota_day'
   = ((now() at time zone 'America/Los_Angeles')::date + 2)::text);
reset role; reset session authorization;
update marketplace_settings set value = '1000' where key = 'ig_import_platform_daily_images';
insert into listing_imports (seller_id, source, status, image_count)
select :A, 'upload', 'received', 0 from generate_series(1, 19);
select pg_temp.ok('23 dealer A has started 20 or more imports today', public._ig_dealer_imports_today(:A) >= 20);
insert into storage.objects (bucket_id, name) values
  ('card-captures', 'aaaaaaaa-0000-0000-0000-000000000001/imports/22222222-0000-0000-0000-000000000002/0.jpg');
set session authorization authenticator; set role authenticated; set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select pg_temp.ok('24 the 21st upload today is refused',
  ig_import_upload(:U2, 'upload', 'x', null, '[{"idx":0,"path":"aaaaaaaa-0000-0000-0000-000000000001/imports/22222222-0000-0000-0000-000000000002/0.jpg"}]'::jsonb)->>'error' = 'too_many_imports');
reset role;

-- ── Anon ─────────────────────────────────────────────────────────────────────
select pg_temp.ok('25 anon cannot call the dealer functions',
  not has_function_privilege('anon', 'ig_import_upload(uuid,text,text,text,jsonb,boolean)', 'execute')
  and not has_function_privilege('anon', 'ig_my_imports(integer)', 'execute')
  and not has_function_privilege('anon', 'ig_import_create_service(jsonb)', 'execute'));
select pg_temp.ok('26 the internal helpers are not callable by the app',
  not has_function_privilege('authenticated', '_ig_import_create(uuid,uuid,text,text,text,text,text,timestamptz,jsonb,integer,boolean)', 'execute')
  and not has_function_privilege('authenticated', '_ig_import_quota_day(uuid,integer)', 'execute'));
reset session authorization;
