-- X stack sales Phase 3 (20270101120000_x_stacks_collector.sql): collector state, X imports, "From X" upload.
-- Run with x-stacks-collector.test.sh. Setup copied from x-stacks-take.test.sql. Prints PASS or FAIL per check. Synthetic data only.
\set ON_ERROR_STOP 1
alter table inventory add column if not exists sold_date text, add column if not exists sale_notes text;
alter table sellers add column if not exists display_name text, add column if not exists instagram text,
  add column if not exists email text, add column if not exists whatsapp text;
alter table shows add column if not exists listed boolean default false, add column if not exists merged_into text;
alter table auth.users add column if not exists email text;
alter table show_floor_transactions
  add column if not exists api_eligible boolean default true, add column if not exists card_title text,
  add column if not exists item_type text, add column if not exists client_sale_id uuid;
create table if not exists public.admins (id uuid primary key);
create table if not exists public.platform_admins (id uuid primary key);
\i ../../supabase/migrations/20261023120000_show_mode_sales.sql
\i ../../supabase/migrations/20261101120000_gtcr_buyer_badge.sql
\i ../../supabase/migrations/20261102120000_gtcr_daily_recheck.sql
\i ../../supabase/migrations/20261122120000_marketplace_listings.sql
\i ../../supabase/migrations/20261123120000_marketplace_sold_on_insert.sql
alter table inventory enable row level security;
create policy "Allow all" on inventory for all using (true) with check (true);
\i ../../supabase/migrations/20261124120000_inventory_rls.sql
\i ../../supabase/migrations/20261129120000_marketplace_listing_photos.sql
-- As in production: is_cardshow_admin() = anyone in admins (every organizer), defined before pricing_search.
create or replace function public.is_cardshow_admin() returns boolean language sql stable security definer set search_path = public as
$$ select exists (select 1 from admins where id = auth.uid()) $$;
grant execute on function public.is_cardshow_admin() to authenticated, service_role;
\i ../../supabase/migrations/20261130120000_marketplace_pricing_search.sql
\i ../../supabase/migrations/20261202120000_pricing_admin.sql
alter table shows add column if not exists slug text, add column if not exists website text;
\i ../../supabase/migrations/20261203120000_marketplace_buyer_site.sql
\i ../../supabase/migrations/20261204120000_marketplace_photo_ranking.sql
\i ../../supabase/migrations/20261205120000_pricing_review.sql
\i ../../supabase/migrations/20261206120000_marketplace_show_pages.sql
\i ../../supabase/migrations/20261206120000_marketplace_show_pages.sql
\i ../../supabase/migrations/20261207120000_marketplace_holds.sql
\i ../../supabase/migrations/20261208120000_marketplace_offers.sql
\i ../../supabase/migrations/20261208120000_marketplace_offers.sql
\i ../../supabase/migrations/20261209120000_marketplace_bundle_offers.sql
\i ../../supabase/migrations/20261209120000_marketplace_bundle_offers.sql
grant all on all tables in schema public to service_role;
grant select on all tables in schema public to anon, authenticated;
\i ../../supabase/migrations/20261211120000_marketplace_offer_rules.sql
\i ../../supabase/migrations/20261212120000_marketplace_orders.sql
grant insert, update, delete on inventory to authenticated;
revoke all on public.pricing_cards, public.card_values, public.pricing_api_usage, public.agent_actions,
              public.api_rate_limits, public.pricing_identity_claims, public.marketplace_settings from anon, authenticated;
grant select on public.agent_actions to authenticated;
grant select, insert, update, delete on public.saved_searches to authenticated;
revoke all on public.saved_searches from anon;
do $$ begin if not exists (select 1 from pg_roles where rolname = 'authenticator') then
  create role authenticator login noinherit; end if; end $$;
grant anon, authenticated, service_role to authenticator;
alter role service_role bypassrls;
-- Show Directory, self-join, shows/show_inventory security and geocoding, as in production.
alter table shows add column if not exists created_by uuid;
\i ../../supabase/migrations/20261027120000_seller_self_join.sql
\i ../../supabase/migrations/20261028120000_show_directory.sql
alter table shows enable row level security;
create policy "Allow all" on shows for all using (true) with check (true);
\i ../../supabase/migrations/20261128120000_shows_rls.sql
alter table show_inventory enable row level security;
create policy "Allow all si" on show_inventory for all using (true) with check (true);
\i ../../supabase/migrations/20261125120000_show_inventory_rls.sql
\i ../../supabase/migrations/20261201120000_show_geocoding.sql
\i ../../supabase/migrations/20261210120000_csf_events.sql
\i ../../supabase/migrations/20261210120000_csf_events.sql
grant all on all tables in schema public to service_role;
grant select on all tables in schema public to anon, authenticated;
grant insert, update, delete on inventory to authenticated;
grant insert, update, delete on shows to authenticated;
revoke all on public.external_sync_runs, public.external_event_matches, public.external_show_removals, public.external_show_notices from anon;
revoke all on public.external_show_notices from authenticated;

\i ../../supabase/migrations/20261127120000_sellers_rls.sql
\i ../../supabase/migrations/20261226120000_dealer_storefront.sql
alter table inventory add column if not exists serial_number text, add column if not exists print_run_size integer,
  add column if not exists features text[];
create table if not exists public.dealer_payment_methods (dealer_id uuid primary key references auth.users(id) on delete cascade,
  methods jsonb not null default '[]'::jsonb, note text, updated_at timestamptz not null default now());
\i ../../supabase/migrations/20261219120000_ig_listings.sql
\i ../../supabase/migrations/20261228120000_x_stacks.sql
\i ../../supabase/migrations/20261229120000_x_stacks_events.sql
\i ../../supabase/migrations/20261229120000_x_stacks_events.sql
\i ../../supabase/migrations/20261230120000_x_stacks_handles.sql
\i ../../supabase/migrations/20261230120000_x_stacks_handles.sql
grant usage on schema public to anon, authenticated, service_role;
create function pg_temp.ok(label text, cond boolean) returns void language plpgsql as $$
begin if coalesce(cond, false) then raise notice 'PASS  %', label; else raise notice 'FAIL  %', label; end if; end $$;
grant execute on function pg_temp.ok(text, boolean) to anon, authenticated, service_role;

-- A: joins with X + rules. B: no X. C: X but no rules. D: platform owner. E: host seller.
\i ../../supabase/migrations/20261231120000_x_stacks_take.sql
\i ../../supabase/migrations/20261231120000_x_stacks_take.sql
\i ../../supabase/migrations/20261220120000_ig_listings_intake.sql
\i ../../supabase/migrations/20261221120000_ig_listings_reader.sql
\i ../../supabase/migrations/20261114120000_cost_tracking.sql
\i ../../supabase/migrations/20261222120000_ig_listings_add.sql
\i ../../supabase/migrations/20261223120000_ig_listings_review.sql
\i ../../supabase/migrations/20270101120000_x_stacks_collector.sql
\i ../../supabase/migrations/20270101120000_x_stacks_collector.sql
grant usage on schema public to anon, authenticated, service_role;

-- A: joined, X 101. C: joined, X 103. B: seller, no X, not joined. E: X 105, not joined. D: platform owner.
insert into auth.users (id, email) values ('aaaaaaaa-0000-0000-0000-000000000001', 'a@example.test'),
  ('bbbbbbbb-0000-0000-0000-000000000002', 'b@example.test'), ('cccccccc-0000-0000-0000-000000000003', 'c@example.test'),
  ('dddddddd-0000-0000-0000-000000000004', 'd@example.test'), ('eeeeeeee-0000-0000-0000-000000000005', 'e@example.test');
insert into sellers (id, handle, display_name) values ('aaaaaaaa-0000-0000-0000-000000000001', 'dealer_a', 'Dealer A'),
  ('bbbbbbbb-0000-0000-0000-000000000002', 'dealer_b', null), ('cccccccc-0000-0000-0000-000000000003', 'dealer_c', 'Dealer C'),
  ('eeeeeeee-0000-0000-0000-000000000005', 'dealer_e', 'Dealer E');
insert into platform_admins values ('dddddddd-0000-0000-0000-000000000004');
insert into dealer_social_accounts (seller_id, platform, username, x_user_id, verified_at, verify_method) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'x', 'dealer_a_x', '101', now(), 'oauth'),
  ('cccccccc-0000-0000-0000-000000000003', 'x', 'dealer_c_x', '103', now(), 'oauth'),
  ('eeeeeeee-0000-0000-0000-000000000005', 'x', 'dealer_e_x', '105', now(), 'oauth');
insert into seller_house_rules (seller_id, claim_word) values ('aaaaaaaa-0000-0000-0000-000000000001', 'take'),
  ('cccccccc-0000-0000-0000-000000000003', 'take'), ('eeeeeeee-0000-0000-0000-000000000005', 'take');
insert into storage.objects (bucket_id, name) values
  ('card-captures', 'aaaaaaaa-0000-0000-0000-000000000001/imports/99999999-0000-0000-0000-000000000001/0.jpg'),
  ('card-captures', 'aaaaaaaa-0000-0000-0000-000000000001/imports/99999999-0000-0000-0000-000000000002/0.jpg'),
  ('card-captures', 'bbbbbbbb-0000-0000-0000-000000000002/imports/99999999-0000-0000-0000-000000000003/0.jpg');
create function pg_temp.raises(q text) returns text language plpgsql as $$
begin execute q; return 'no error'; exception when others then return sqlerrm; end $$;
grant execute on function pg_temp.raises(text) to anon, authenticated, service_role;
set session authorization authenticator;
set role authenticated; select set_config('request.jwt.claim.sub', 'dddddddd-0000-0000-0000-000000000004', false);
select stack_event_save(jsonb_build_object('name', 'THF Stack 26', 'hashtags', 'thfstack26',
  'starts_at', now() - interval '1 hour', 'ends_at', now() + interval '2 days', 'status', 'live'))->'event'->>'id' as ev \gset
select stack_event_save(jsonb_build_object('name', 'Old sale', 'hashtags', 'oldstack',
  'starts_at', now() - interval '10 days', 'ends_at', now() - interval '8 days', 'status', 'live'))->'event'->>'id' as old \gset
select stack_event_save(jsonb_build_object('name', 'Draft sale', 'hashtags', 'draftstack',
  'starts_at', now() - interval '1 hour', 'ends_at', now() + interval '1 day'))->'event'->>'id' as dr \gset
set role service_role;
set role authenticated; select set_config('request.jwt.claim.sub', 'aaaaaaaa-0000-0000-0000-000000000001', false);
select stack_event_join('thfstack26') is not null as j \gset
set role service_role;
set role authenticated; select set_config('request.jwt.claim.sub', 'cccccccc-0000-0000-0000-000000000003', false);
select stack_event_join('thfstack26') is not null as j \gset
set role service_role;

-- ── Targets ──
select x_collector_targets_service() as t \gset
select pg_temp.ok('01 targets: only the live sale in its window; joined sellers with X, no cursor yet',
  jsonb_array_length(:'t'::jsonb) = 1 and (:'t'::jsonb)->0->>'slug' = 'thfstack26'
  and (select array_agg(s->>'username' order by s->>'username') from jsonb_array_elements((:'t'::jsonb)->0->'sellers') s) = array['dealer_a_x','dealer_c_x']
  and (select bool_and(s->>'since_id' is null) from jsonb_array_elements((:'t'::jsonb)->0->'sellers') s));
set role authenticated; select set_config('request.jwt.claim.sub', 'aaaaaaaa-0000-0000-0000-000000000001', false);
select pg_temp.ok('02 the app can''t call the collector functions',
  pg_temp.raises($$select x_collector_targets_service()$$) like '%permission denied%'
  and pg_temp.raises($$select x_import_create_service('{}')$$) like '%permission denied%'
  and pg_temp.raises($$select x_cursor_update_service('{}')$$) like '%permission denied%'
  and pg_temp.raises($$select count(*) from x_collector_runs$$) = 'no error');
set role service_role;

-- ── Imports from the collector ──
select x_import_create_service(jsonb_build_object('event_id', :'ev', 'seller_id', 'aaaaaaaa-0000-0000-0000-000000000001',
  'source', 'x_hashtag', 'post_id', '1800000000000000001', 'author_id', '101', 'conversation_id', '1800000000000000001',
  'permalink', 'https://twitter.com/dealer_a_x/status/1800000000000000001', 'caption', 'Stack #16 tonight #THFstack26 1. Wemby $8',
  'posted_at', now(), 'images', '[{"idx":0,"path":"aaaaaaaa-0000-0000-0000-000000000001/imports/x/0.jpg","media_type":"image/jpeg"}]'::jsonb)) as i1 \gset
select pg_temp.ok('03 a joined seller''s post becomes an import: received, x source, event, label, link cleaned',
  (:'i1'::jsonb)->>'ok' = 'true' and (:'i1'::jsonb)->>'thread_started' = 'true'
  and (select status = 'received' and source = 'x_hashtag' and event_id = :'ev'::uuid and post_label = 'Stack #16'
         and permalink = 'https://x.com/dealer_a_x/status/1800000000000000001' and x_post_id = '1800000000000000001'
         and external_id = '1800000000000000001' and external_author_id = '101' and image_count = 1
       from listing_imports where id = ((:'i1'::jsonb)->'import'->>'id')::uuid));
select pg_temp.ok('04 the same post again: already, nothing new',
  x_import_create_service(jsonb_build_object('event_id', :'ev', 'seller_id', 'aaaaaaaa-0000-0000-0000-000000000001',
    'source', 'x_hashtag', 'post_id', '1800000000000000001', 'author_id', '101', 'images', '[{"idx":0,"path":"p"}]'::jsonb))->>'already' = 'true'
  and (select count(*) from listing_imports where x_post_id = '1800000000000000001') = 1);
select pg_temp.ok('05 the post''s thread is followed (root import, since = the post)',
  (select since_id = '1800000000000000001' and root_import_id = ((:'i1'::jsonb)->'import'->>'id')::uuid from x_threads
    where event_id = :'ev'::uuid and conversation_id = '1800000000000000001'));
select pg_temp.ok('06 not joined: E''s post is refused; author must be the seller''s X account',
  x_import_create_service(jsonb_build_object('event_id', :'ev', 'seller_id', 'eeeeeeee-0000-0000-0000-000000000005',
    'source', 'x_hashtag', 'post_id', '1800000000000000009', 'author_id', '105', 'images', '[{"idx":0,"path":"p"}]'::jsonb))->>'error' = 'not_joined'
  and x_import_create_service(jsonb_build_object('event_id', :'ev', 'seller_id', 'aaaaaaaa-0000-0000-0000-000000000001',
    'source', 'x_hashtag', 'post_id', '1800000000000000009', 'author_id', '103', 'images', '[{"idx":0,"path":"p"}]'::jsonb))->>'error' = 'not_joined');
select pg_temp.ok('07 a thread reply needs a followed thread of the same seller',
  x_import_create_service(jsonb_build_object('event_id', :'ev', 'seller_id', 'cccccccc-0000-0000-0000-000000000003',
    'source', 'x_thread', 'post_id', '1800000000000000010', 'author_id', '103', 'conversation_id', '1800000000000000001',
    'images', '[{"idx":0,"path":"p"}]'::jsonb))->>'error' = 'not_a_followed_thread');
select x_import_create_service(jsonb_build_object('event_id', :'ev', 'seller_id', 'aaaaaaaa-0000-0000-0000-000000000001',
  'source', 'x_thread', 'post_id', '1800000000000000011', 'author_id', '101', 'conversation_id', '1800000000000000001',
  'caption', 'more cards', 'images', '[{"idx":0,"path":"p"},{"idx":1,"path":"q"}]'::jsonb)) as i2 \gset
select pg_temp.ok('08 A''s own reply in the thread is imported as x_thread',
  (:'i2'::jsonb)->>'ok' = 'true' and (:'i2'::jsonb)->>'thread_started' = 'false'
  and (select source = 'x_thread' and conversation_id = '1800000000000000001' and image_count = 2 and post_label is null
       from listing_imports where x_post_id = '1800000000000000011'));
select pg_temp.ok('09 a hashtag post that replies in someone else''s thread starts no thread',
  x_import_create_service(jsonb_build_object('event_id', :'ev', 'seller_id', 'cccccccc-0000-0000-0000-000000000003',
    'source', 'x_hashtag', 'post_id', '1800000000000000020', 'author_id', '103', 'conversation_id', '1700000000000000000',
    'images', '[{"idx":0,"path":"p"}]'::jsonb))->>'thread_started' = 'false'
  and not exists (select 1 from x_threads where conversation_id = '1700000000000000000'));
select pg_temp.ok('10 no photos / too many / bad id are refused',
  x_import_create_service(jsonb_build_object('event_id', :'ev', 'seller_id', 'cccccccc-0000-0000-0000-000000000003',
    'source', 'x_hashtag', 'post_id', '1800000000000000030', 'author_id', '103', 'images', '[]'::jsonb))->>'error' = 'no_photos'
  and x_import_create_service(jsonb_build_object('event_id', :'ev', 'seller_id', 'cccccccc-0000-0000-0000-000000000003',
    'source', 'x_hashtag', 'post_id', '1800000000000000030', 'author_id', '103',
    'images', (select jsonb_agg(jsonb_build_object('idx', g, 'path', 'p')) from generate_series(0, 10) g)))->>'error' = 'too_many_photos'
  and x_import_create_service(jsonb_build_object('event_id', :'ev', 'seller_id', 'cccccccc-0000-0000-0000-000000000003',
    'source', 'x_hashtag', 'post_id', 'abc', 'author_id', '103', 'images', '[{"idx":0,"path":"p"}]'::jsonb))->>'error' = 'bad_input');
select pg_temp.ok('11 imported ids lookup',
  x_imported_ids_service(array['1800000000000000001','1800000000000000011','1899999999999999999']) @> array['1800000000000000001','1800000000000000011']
  and not ('1899999999999999999' = any(x_imported_ids_service(array['1899999999999999999']))));

-- ── Cursors ──
select x_cursor_update_service(jsonb_build_object('sellers', jsonb_build_array(
  jsonb_build_object('event_id', :'ev', 'seller_id', 'aaaaaaaa-0000-0000-0000-000000000001', 'since_id', '1800000000000000011')),
  'threads', jsonb_build_array(jsonb_build_object('event_id', :'ev', 'conversation_id', '1800000000000000001', 'since_id', '1800000000000000011')))) as cu \gset
select x_cursor_update_service(jsonb_build_object('sellers', jsonb_build_array(
  jsonb_build_object('event_id', :'ev', 'seller_id', 'aaaaaaaa-0000-0000-0000-000000000001', 'since_id', '999')))) as cu2 \gset
select pg_temp.ok('12 cursors move forward only (compared as numbers), checked_at set',
  (:'cu'::jsonb)->>'updated' = '2'
  and (select x_since_id = '1800000000000000011' and x_checked_at is not null from stack_event_sellers
        where event_id = :'ev'::uuid and seller_id = 'aaaaaaaa-0000-0000-0000-000000000001')
  and (select since_id = '1800000000000000011' from x_threads where conversation_id = '1800000000000000001'));
select x_collector_targets_service() as t2 \gset
select pg_temp.ok('13 targets carry the cursor and the followed thread',
  exists (select 1 from jsonb_array_elements((:'t2'::jsonb)->0->'sellers') s where s->>'username' = 'dealer_a_x' and s->>'since_id' = '1800000000000000011')
  and jsonb_array_length((:'t2'::jsonb)->0->'threads') = 1);

-- ── Run log + budget alert ──
select x_collector_log_service('{"trigger":"manual","events":1,"requests":3,"posts_read":4,"imported":2,"thread_imports":1,"cost_cents":2,"stopped":"budget","skipped":{"not_joined":1}}') is not null as l \gset
select pg_temp.ok('14 run log row', (select trigger = 'manual' and requests = 3 and stopped = 'budget' and skipped->>'not_joined' = '1' and finished_at is not null
  from x_collector_runs order by started_at desc limit 1));
select pg_temp.ok('15 the budget alert is claimed once a day', x_budget_alert_claim_service() and not x_budget_alert_claim_service());
set role authenticated; select set_config('request.jwt.claim.sub', 'dddddddd-0000-0000-0000-000000000004', false);
select pg_temp.ok('16 the platform owner reads runs and threads; a seller doesn''t see runs',
  (select count(*) from x_collector_runs) = 1 and (select count(*) from x_threads) = 1);
set role service_role;
set role authenticated; select set_config('request.jwt.claim.sub', 'cccccccc-0000-0000-0000-000000000003', false);
select pg_temp.ok('17 a seller sees no runs and no other seller''s threads', (select count(*) from x_collector_runs) = 0 and (select count(*) from x_threads) = 0);
set role service_role;

-- ── "From X" upload ──
set role authenticated; select set_config('request.jwt.claim.sub', 'aaaaaaaa-0000-0000-0000-000000000001', false);
select x_import_upload('99999999-0000-0000-0000-000000000001', 'Stack #3 all $5', 'https://x.com/dealer_a_x/status/1800000000000000099?s=20',
  '[{"idx":0,"path":"aaaaaaaa-0000-0000-0000-000000000001/imports/99999999-0000-0000-0000-000000000001/0.jpg"}]', 'THFstack26') as u1 \gset
select pg_temp.ok('18 upload with link + sale: source upload, event, post id, label, link cleaned',
  (:'u1'::jsonb)->>'ok' = 'true' and (:'u1'::jsonb)->'import'->'event'->>'slug' = 'thfstack26'
  and (select source = 'upload' and event_id = :'ev'::uuid and x_post_id = '1800000000000000099' and post_label = 'Stack #3'
        and permalink = 'https://x.com/dealer_a_x/status/1800000000000000099' and external_id is null
       from listing_imports where id = '99999999-0000-0000-0000-000000000001'));
select pg_temp.ok('19 retry with the same id: already',
  x_import_upload('99999999-0000-0000-0000-000000000001', 'x', null, '[]', null)->>'already' = 'true');
select pg_temp.ok('20 a post already imported (by the collector) is refused',
  x_import_upload('99999999-0000-0000-0000-000000000002', 'x', 'https://x.com/dealer_a_x/status/1800000000000000001',
    '[{"idx":0,"path":"aaaaaaaa-0000-0000-0000-000000000001/imports/99999999-0000-0000-0000-000000000002/0.jpg"}]', null)->>'error' = 'already_imported');
select pg_temp.ok('21 not an X link / a sale not joined / unpublished sale are refused',
  x_import_upload('99999999-0000-0000-0000-000000000002', 'x', 'https://instagram.com/p/abc', '[]', null)->>'error' = 'bad_link'
  and x_import_upload('99999999-0000-0000-0000-000000000002', 'x', null, '[]', 'oldstack')->>'error' = 'not_joined'
  and x_import_upload('99999999-0000-0000-0000-000000000002', 'x', null, '[]', 'draftstack')->>'error' = 'sale_not_found');
select pg_temp.ok('22 a photo outside the import folder, or missing, is refused',
  x_import_upload('99999999-0000-0000-0000-000000000002', 'x', null,
    '[{"idx":0,"path":"bbbbbbbb-0000-0000-0000-000000000002/imports/99999999-0000-0000-0000-000000000003/0.jpg"}]', null)->>'error' = 'bad_path'
  and x_import_upload('99999999-0000-0000-0000-000000000002', 'x', null,
    '[{"idx":0,"path":"aaaaaaaa-0000-0000-0000-000000000001/imports/99999999-0000-0000-0000-000000000002/1.jpg"}]', null)->>'error' = 'photo_missing');
select x_import_upload('99999999-0000-0000-0000-000000000002', 'no link, no sale', null,
  '[{"idx":0,"path":"aaaaaaaa-0000-0000-0000-000000000001/imports/99999999-0000-0000-0000-000000000002/0.jpg"}]', '') as u2 \gset
select pg_temp.ok('23 link and sale are optional', (:'u2'::jsonb)->>'ok' = 'true'
  and (select event_id is null and x_post_id is null from listing_imports where id = '99999999-0000-0000-0000-000000000002'));
set role service_role;
set role anon; select set_config('request.jwt.claim.sub', '', false);
select pg_temp.ok('24 signed out: refused', pg_temp.raises($$select x_import_upload('99999999-0000-0000-0000-000000000005', 'x', null, '[]', null)$$) like '%permission denied%');
set role service_role;

-- ── Daily photo caps ──
update marketplace_settings set value = '3'::jsonb where key = 'x_import_dealer_daily_images';
select x_import_create_service(jsonb_build_object('event_id', :'ev', 'seller_id', 'cccccccc-0000-0000-0000-000000000003',
  'source', 'x_hashtag', 'post_id', '1800000000000000040', 'author_id', '103',
  'images', '[{"idx":0,"path":"p"},{"idx":1,"path":"q"},{"idx":2,"path":"r"}]'::jsonb)) as c1 \gset
select pg_temp.ok('25 over the X dealer cap the import waits for the next day',
  (:'c1'::jsonb)->'import'->>'waiting_for_limit' = 'true'
  and (select quota_day = _ig_today() + 1 from listing_imports where x_post_id = '1800000000000000040'));
update marketplace_settings set value = '300'::jsonb where key = 'x_import_dealer_daily_images';

-- ── Instagram's automatic listing never lists an X import ──
update listing_imports set status = 'ready' where x_post_id in ('1800000000000000001', '1800000000000000099');
insert into dealer_social_accounts (seller_id, platform, username, verified_at, verify_method, listing_opt_in, auto_list)
  values ('aaaaaaaa-0000-0000-0000-000000000001', 'instagram', 'dealer_a_ig', now(), 'code', true, true);
update marketplace_settings set value = 'true'::jsonb where key = 'ig_auto_list_enabled';
insert into listing_imports (id, seller_id, source, status, external_id) values
  ('99999999-0000-0000-0000-000000000009', 'aaaaaaaa-0000-0000-0000-000000000001', 'ig_tag', 'ready', 'igpost9');
select pg_temp.ok('26 auto-list: an Instagram post still can; X posts and "From X" uploads can''t',
  ig_import_auto_list_ok_service('99999999-0000-0000-0000-000000000009')
  and not ig_import_auto_list_ok_service((select id from listing_imports where x_post_id = '1800000000000000001'))
  and not ig_import_auto_list_ok_service('99999999-0000-0000-0000-000000000001'));
select pg_temp.ok('27 the import job sees X imports like any other (claim picks them up)',
  exists (select 1 from ig_import_claim_service(null, 20) x where x.source = 'x_thread'));
select pg_temp.ok('28 check query returns 8', (select count(distinct proname) from pg_proc where proname in ('_xs_import_quota_day', '_xs_import_create', 'x_collector_targets_service',
  'x_imported_ids_service', 'x_import_create_service', 'x_cursor_update_service', 'x_collector_log_service', 'x_import_upload')) = 8);
