-- Instagram listings Phase 2, seller MCP part. Run with ig-intake-mcp.test.sh. PASS / FAIL per check.
\set ON_ERROR_STOP 1
reset role; reset session authorization;
alter table sellers add column if not exists instagram text;
\i ../../supabase/migrations/20261219120000_ig_listings.sql
\i ../../supabase/migrations/20261220120000_ig_listings_intake.sql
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
\set R1 '''44444444-0000-0000-0000-000000000001'''
\set R2 '''44444444-0000-0000-0000-000000000002'''
\set ON_ERROR_STOP 0

select pg_temp.ok('01 the three MCP functions exist', (select count(*) = 3 from pg_proc
  where proname in ('mcp_import_cards_from_photos', 'mcp_import_submit', 'mcp_my_imports')));

set session authorization authenticator; set role authenticated;
select pg_temp.as_user(:A, 'claude-client');
\set ARGS '''{"images":[{"source":"upload","media_type":"image/jpeg","sha256":"aa","bytes":1000},{"source":"url","url":"https://example.com/b.jpg"}],"caption":"Wemby PSA 10 $400 OBO","permalink":"https://www.instagram.com/p/QQQ/"}'''
select pg_temp.ok('02 client_request_id required', mcp_import_cards_from_photos(:ARGS::jsonb)->>'error' = 'bad_input');
select pg_temp.ok('03 bad photo and bad link explained',
  mcp_import_cards_from_photos('{"images":[{"source":"url","url":"http://x/1.jpg"}]}'::jsonb, null, :R1)->>'message' like 'Photo 1:%'
  and mcp_import_cards_from_photos('{"images":[{"source":"upload","media_type":"image/jpeg"}],"permalink":"https://x.com/1"}'::jsonb, null, :R1)->>'message' like 'permalink%'
  and mcp_import_cards_from_photos(jsonb_build_object('images', (select jsonb_agg('{"source":"upload","media_type":"image/jpeg"}'::jsonb) from generate_series(1, 11))), null, :R1)->>'error' = 'bad_input');
select mcp_import_cards_from_photos(:ARGS::jsonb, null, :R1) as p \gset
select pg_temp.ok('04 preview: photo counts, caption, what happens next; nothing created',
  (:'p'::jsonb)->>'stage' = 'preview' and ((:'p'::jsonb)->'preview'->>'photos')::int = 2
  and ((:'p'::jsonb)->'preview'->>'photo_links')::int = 1 and (:'p'::jsonb)->'preview'->>'note' like '%review list%'
  and (select count(*) = 0 from listing_imports));
select (:'p'::jsonb)->>'confirm_token' as tok \gset
select pg_temp.ok('05 changed arguments refused',
  mcp_import_cards_from_photos(jsonb_set(:ARGS::jsonb, '{caption}', '"other"'), :'tok', :R1)->>'error' = 'arguments_changed');
select mcp_import_cards_from_photos(:ARGS::jsonb, null, :R1) as p2 \gset
select (:'p2'::jsonb)->>'confirm_token' as tok2 \gset
select mcp_import_cards_from_photos(:ARGS::jsonb, :'tok2', :R1) as c \gset
select (:'c'::jsonb)->'result'->>'import_id' as imp \gset
select pg_temp.ok('06 confirm: import uploading, key in the dealer''s import folder for the uploaded photo, the link stored for later',
  (:'c'::jsonb)->>'stage' = 'applied' and (:'c'::jsonb)->'result'->>'import_status' = 'uploading'
  and (:'c'::jsonb)->'result'->'upload_keys'->0->>'key' = 'aaaaaaaa-0000-0000-0000-000000000001/imports/' || :'imp' || '/0.jpg'
  and (select source = 'mcp' and status = 'uploading' and image_count = 2 and permalink = 'https://www.instagram.com/p/QQQ/' from listing_imports where id = :'imp'::uuid)
  and (select count(*) = 1 and bool_and(source_url = 'https://example.com/b.jpg' and idx = 1) from listing_import_images where import_id = :'imp'::uuid));
select pg_temp.ok('07 retry with the same request id: same import, status shown',
  (select r->>'replayed' = 'true' and r->'result'->>'import_id' = :'imp' and r->'result'->>'import_status' = 'uploading'
   from (select mcp_import_cards_from_photos(:ARGS::jsonb, :'tok2', :R1) r) x)
  and (select count(*) = 1 from listing_imports where source = 'mcp'));
select mcp_import_submit(jsonb_build_object('import_id', :'imp', 'stored', '[0]'::jsonb)) as s1 \gset
select pg_temp.ok('08 submit before the photo is stored: nothing recorded for it (only the link counts)',
  (:'s1'::jsonb)->'import'->>'status' = 'received' and (select image_count = 1 from listing_imports where id = :'imp'::uuid));
reset role; reset session authorization;
-- a second import whose photo did arrive
update listing_imports set status = 'uploading' where id = :'imp'::uuid;
insert into storage.objects (bucket_id, name) values ('card-captures', 'aaaaaaaa-0000-0000-0000-000000000001/imports/' || :'imp' || '/0.jpg');
set session authorization authenticator; set role authenticated; select pg_temp.as_user(:A, 'claude-client');
select mcp_import_submit(jsonb_build_object('import_id', :'imp', 'stored', '[0]'::jsonb)) as s2 \gset
select pg_temp.ok('09 submit after the photo is stored: image row, received, count 2',
  (:'s2'::jsonb)->'import'->>'status' = 'received'
  and (select image_count = 2 from listing_imports where id = :'imp'::uuid)
  and (select storage_path = 'aaaaaaaa-0000-0000-0000-000000000001/imports/' || :'imp' || '/0.jpg' from listing_import_images where import_id = :'imp'::uuid and idx = 0));
select pg_temp.ok('10 submit again is harmless', (mcp_import_submit(jsonb_build_object('import_id', :'imp', 'stored', '[0]'::jsonb)))->>'ok' = 'true'
  and (select count(*) = 2 from listing_import_images where import_id = :'imp'::uuid));
select pg_temp.ok('11 mcp_my_imports lists it', (select r->'imports'->0->>'id' = :'imp' from (select mcp_my_imports() r) x));
select pg_temp.ok('12 links only: received straight away',
  (select (mcp_import_cards_from_photos('{"images":[{"source":"url","url":"https://example.com/c.jpg"}]}'::jsonb,
     (mcp_import_cards_from_photos('{"images":[{"source":"url","url":"https://example.com/c.jpg"}]}'::jsonb, null, :R2))->>'confirm_token', :R2))
     ->'result'->>'import_status' = 'received'));
reset role;
set role authenticated; select pg_temp.as_user('bbbbbbbb-0000-0000-0000-000000000002', 'claude-client');
select pg_temp.ok('13 another dealer cannot submit or see it',
  (mcp_import_submit(jsonb_build_object('import_id', :'imp', 'stored', '[0]'::jsonb)))->>'error' = 'not_found'
  and (select jsonb_array_length(mcp_my_imports()->'imports') = 0));
reset role;
set role authenticated; select pg_temp.as_user(:A, null);
do $$ begin perform mcp_my_imports(); raise notice 'FAIL 14 an app sign-in (no assistant) cannot use the MCP functions';
exception when others then raise notice 'PASS 14 an app sign-in (no assistant) cannot use the MCP functions (%)', sqlerrm; end $$;
reset role; reset session authorization;
