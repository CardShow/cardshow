-- X stack sales Phase 4 (20270102120000_x_stacks_listing.sql): B/S/T threads, X listing rules, auto-list.
-- Run with x-stacks-listing.test.sh. Setup copied from x-stacks-collector.test.sql. Synthetic data only.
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
\i ../../supabase/migrations/20270102120000_x_stacks_listing.sql
\i ../../supabase/migrations/20270102120000_x_stacks_listing.sql
grant usage on schema public to anon, authenticated, service_role;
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

reset role; reset session authorization;
-- Phase 4 checks.
create or replace function pg_temp.as_user(u text) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', u, false); end $$;
set session authorization authenticator;

-- ── Threads ──
set role authenticated; select pg_temp.as_user('dddddddd-0000-0000-0000-000000000004');
-- A post id from 2 days ago (X ids carry their time).
select ((floor(extract(epoch from now() - interval '2 days') * 1000) - 1288834974657)::numeric * 4194304)::text as root \gset
select ((floor(extract(epoch from now() - interval '9 days') * 1000) - 1288834974657)::numeric * 4194304)::text as oldroot \gset
select x_bst_thread_save(jsonb_build_object('link', 'https://x.com/GotdemCards/status/' || :'root' || '?s=20',
  'name', 'Sunday Cards on Cards', 'series_key', 'gotdem-sunday', 'host_x_user_id', '900')) as t1 \gset
select pg_temp.ok('01 platform owner creates a B/S/T thread: no hashtags, host from the link, 7 days from the post',
  (:'t1'::jsonb)->>'ok' = 'true'
  and (select kind = 'bst_thread' and cardinality(hashtags) = 0 and host_x_username = 'GotdemCards' and status = 'live'
         and abs(extract(epoch from starts_at - (now() - interval '2 days'))) < 5
         and ends_at = starts_at + interval '7 days' and slug like 'bst-gotdemcards-%' and series_key = 'gotdem-sunday'
       from stack_events where root_post_id = :'root')
  and (:'t1'::jsonb)->'event'->>'thread_url' = 'https://x.com/GotdemCards/status/' || :'root');
select pg_temp.ok('02 same thread again is refused; bad link / long window refused',
  x_bst_thread_save(jsonb_build_object('link', :'root'))->>'error' = 'thread_exists'
  and x_bst_thread_save('{"link":"https://instagram.com/p/x"}')->>'error' = 'bad_field'
  and x_bst_thread_save(jsonb_build_object('link', '1900000000000000001', 'ends_at', now() + interval '30 days'))->>'field' = 'ends_at');
select (:'t1'::jsonb)->'event'->>'slug' as tslug \gset
select id as tev from stack_events where root_post_id = :'root' \gset
select pg_temp.ok('03 a stack sale still needs a hashtag',
  stack_event_save(jsonb_build_object('name', 'No tags', 'hashtags', '', 'starts_at', now(), 'ends_at', now() + interval '1 day'))->>'field' = 'hashtags');
set role service_role;
set role authenticated; select pg_temp.as_user('aaaaaaaa-0000-0000-0000-000000000001');
select pg_temp.ok('04 sellers can''t create threads with the owner''s function',
  x_bst_thread_save(jsonb_build_object('link', '1900000000000000002'))->>'error' = 'not_allowed');
select pg_temp.ok('05 opt in to threads needs X; A opts in',
  x_set_bst_opt_in(true)->'account'->>'bst_opt_in' = 'true');
set role service_role;
set role authenticated; select pg_temp.as_user('bbbbbbbb-0000-0000-0000-000000000002');
select pg_temp.ok('06 B (no X) can''t opt in or add a thread',
  x_set_bst_opt_in(true)->>'error' = 'x_not_connected'
  and x_bst_thread_add('https://x.com/GotdemCards/status/' || :'root')->>'error' = 'x_not_connected');
set role service_role;
set role authenticated; select pg_temp.as_user('cccccccc-0000-0000-0000-000000000003');
select x_bst_thread_add('https://x.com/GotdemCards/status/' || :'root') as add1 \gset
select pg_temp.ok('07 C pastes the thread link: joins the existing thread, nothing new made',
  (:'add1'::jsonb)->>'ok' = 'true' and (:'add1'::jsonb)->>'created' = 'false'
  and (select status = 'joined' and joined_at is not null from stack_event_sellers
        where event_id = :'tev'::uuid and seller_id = 'cccccccc-0000-0000-0000-000000000003'));
select pg_temp.ok('08 an old thread link is refused; a link that isn''t a post is refused',
  x_bst_thread_add('https://x.com/someone/status/' || :'oldroot')->>'error' = 'thread_too_old'
  and x_bst_thread_add('https://x.com/someone')->>'error' = 'bad_link');
select ((floor(extract(epoch from now() - interval '1 hour') * 1000) - 1288834974657)::numeric * 4194304)::text as newroot \gset
select x_bst_thread_add('https://twitter.com/OtherHost/status/' || :'newroot') as add2 \gset
select pg_temp.ok('09 a new thread link makes a live thread named for the host and joins C',
  (:'add2'::jsonb)->>'created' = 'true'
  and (select name = '@OtherHost B/S/T thread' and kind = 'bst_thread' and status = 'live' from stack_events where root_post_id = :'newroot')
  and exists (select 1 from stack_event_sellers s join stack_events e on e.id = s.event_id
               where e.root_post_id = :'newroot' and s.seller_id = 'cccccccc-0000-0000-0000-000000000003' and s.status = 'joined'));
select pg_temp.ok('10 my_stack_events: threads C is in show; can''t "join" a thread; stack sales still joinable',
  (select bool_and((x->>'can_join')::boolean = false) from jsonb_array_elements(my_stack_events()->'events') x where x->>'kind' = 'bst_thread')
  and (select count(*) from jsonb_array_elements(my_stack_events()->'events') x where x->>'kind' = 'bst_thread') = 2
  and (my_stack_events()->>'auto_list_available') = 'false');
set role service_role;

-- ── Collector targets for threads ──
select x_collector_targets_service() as tg \gset
select pg_temp.ok('11 targets: the thread with its opted-in and joined sellers (A opted in, C joined), not B or E',
  (select array_agg(s->>'username' order by s->>'username') from jsonb_array_elements((:'tg'::jsonb)) x,
          jsonb_array_elements(x->'sellers') s where x->>'root_post_id' = :'root') = array['dealer_a_x', 'dealer_c_x']
  and (select x->>'kind' from jsonb_array_elements(:'tg'::jsonb) x where x->>'root_post_id' = :'root') = 'bst_thread'
  and (select count(*) from jsonb_array_elements(:'tg'::jsonb) x where x->>'slug' = 'thfstack26' and x->>'kind' = 'stack') = 1);

-- ── Imports from threads ──
select x_import_create_service(jsonb_build_object('event_id', :'tev', 'seller_id', 'aaaaaaaa-0000-0000-0000-000000000001',
  'source', 'x_bst_quote', 'post_id', '1900000000000000100', 'author_id', '101', 'quoted_id', :'root',
  'conversation_id', '1900000000000000100', 'permalink', 'https://x.com/dealer_a_x/status/1900000000000000100',
  'caption', 'L to R: $10, $15 shipped', 'posted_at', now(),
  'images', '[{"idx":0,"path":"p"}]'::jsonb)) as q1 \gset
select pg_temp.ok('12 A''s quote post comes in (opted in), A joins the thread, last activity set',
  (:'q1'::jsonb)->>'ok' = 'true'
  and (select source = 'x_bst_quote' and event_id = :'tev'::uuid from listing_imports where x_post_id = '1900000000000000100')
  and (select status = 'joined' from stack_event_sellers where event_id = :'tev'::uuid and seller_id = 'aaaaaaaa-0000-0000-0000-000000000001')
  and (select last_activity_at is not null from stack_events where id = :'tev'::uuid));
select pg_temp.ok('13 a quote of another post, a reply outside the thread, the root itself: refused',
  x_import_create_service(jsonb_build_object('event_id', :'tev', 'seller_id', 'aaaaaaaa-0000-0000-0000-000000000001',
    'source', 'x_bst_quote', 'post_id', '1900000000000000101', 'author_id', '101', 'quoted_id', '123',
    'images', '[{"idx":0,"path":"p"}]'::jsonb))->>'error' = 'not_a_quote_of_thread'
  and x_import_create_service(jsonb_build_object('event_id', :'tev', 'seller_id', 'aaaaaaaa-0000-0000-0000-000000000001',
    'source', 'x_bst_reply', 'post_id', '1900000000000000102', 'author_id', '101', 'conversation_id', '555',
    'images', '[{"idx":0,"path":"p"}]'::jsonb))->>'error' = 'not_in_thread'
  and x_import_create_service(jsonb_build_object('event_id', :'tev', 'seller_id', 'aaaaaaaa-0000-0000-0000-000000000001',
    'source', 'x_bst_reply', 'post_id', :'root', 'author_id', '101', 'conversation_id', :'root',
    'images', '[{"idx":0,"path":"p"}]'::jsonb))->>'error' = 'root_post');
select pg_temp.ok('14 E (X, not opted in, not joined) is refused; a hashtag source on a thread is refused',
  x_import_create_service(jsonb_build_object('event_id', :'tev', 'seller_id', 'eeeeeeee-0000-0000-0000-000000000005',
    'source', 'x_bst_reply', 'post_id', '1900000000000000103', 'author_id', '105', 'conversation_id', :'root',
    'images', '[{"idx":0,"path":"p"}]'::jsonb))->>'error' = 'not_joined'
  and x_import_create_service(jsonb_build_object('event_id', :'tev', 'seller_id', 'aaaaaaaa-0000-0000-0000-000000000001',
    'source', 'x_hashtag', 'post_id', '1900000000000000104', 'author_id', '101',
    'images', '[{"idx":0,"path":"p"}]'::jsonb))->>'error' = 'bad_input');
select x_import_create_service(jsonb_build_object('event_id', :'tev', 'seller_id', 'cccccccc-0000-0000-0000-000000000003',
  'source', 'x_bst_reply', 'post_id', '1900000000000000105', 'author_id', '103', 'conversation_id', :'root',
  'images', '[{"idx":0,"path":"p"}]'::jsonb))->>'ok' as r5 \gset
select pg_temp.ok('15 C''s reply in the thread comes in', :'r5' = 'true');
select x_cursor_update_service(jsonb_build_object('bst', jsonb_build_array(
  jsonb_build_object('event_id', :'tev', 'seller_id', 'aaaaaaaa-0000-0000-0000-000000000001', 'kind', 'quote', 'since_id', '200'),
  jsonb_build_object('event_id', :'tev', 'seller_id', 'aaaaaaaa-0000-0000-0000-000000000001', 'kind', 'reply', 'since_id', '50'))))->>'updated' as cu1 \gset
select x_cursor_update_service(jsonb_build_object('bst', jsonb_build_array(
  jsonb_build_object('event_id', :'tev', 'seller_id', 'aaaaaaaa-0000-0000-0000-000000000001', 'kind', 'quote', 'since_id', '100'))))->>'ok' as cu2 \gset
select pg_temp.ok('16 thread cursors: quote and reply move forward only',
  :'cu1' = '2' and :'cu2' = 'true'
  and (select since_id from x_bst_cursors where event_id = :'tev'::uuid and kind = 'quote') = '200'
  and (select x->'sellers' from jsonb_array_elements(x_collector_targets_service()) x where x->>'root_post_id' = :'root')
        @> '[{"username":"dealer_a_x","quote_since_id":"200","reply_since_id":"50"}]');
update stack_events set last_activity_at = now() - interval '4 days' where id = :'tev'::uuid;
select pg_temp.ok('17 a thread quiet for 3 days is no longer read',
  not exists (select 1 from jsonb_array_elements(x_collector_targets_service()) x where x->>'root_post_id' = :'root'));
update stack_events set last_activity_at = now() where id = :'tev'::uuid;

-- ── Listing cards from X ──
reset role; reset session authorization;
update seller_house_rules set accepts_offers = false,
  shipping_rules = '[{"name":"PWE","max_cards":3,"cents":200},{"name":"BMWT","max_cards":null,"cents":600}]'
  where seller_id = 'aaaaaaaa-0000-0000-0000-000000000001';
insert into dealer_listing_defaults (seller_id, accepts_offers, ship, flat_shipping_cents, pickup)
  values ('aaaaaaaa-0000-0000-0000-000000000001', true, true, 999, false) on conflict (seller_id) do nothing;
-- Three cards from A's thread import: sale with a price, sale_or_trade, trade only. One from the stack sale.
insert into inventory (id, seller_id, card_title, player, price, status, item_type, stock_image_id) values
  ('a1000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'Card one', 'One', 10, 'Available', 'card', 'stock1'),
  ('a1000000-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000001', 'Card two', 'Two', 15, 'Available', 'card', 'stock2'),
  ('a1000000-0000-0000-0000-000000000003', 'aaaaaaaa-0000-0000-0000-000000000001', 'Card three', 'Three', 0, 'Available', 'card', 'stock3'),
  ('a1000000-0000-0000-0000-000000000004', 'aaaaaaaa-0000-0000-0000-000000000001', 'Card four', 'Four', 20, 'Available', 'card', 'stock4'),
  ('a1000000-0000-0000-0000-000000000005', 'aaaaaaaa-0000-0000-0000-000000000001', 'Card five', 'Five', 30, 'Available', 'card', 'stock5');
select id as qimp from listing_imports where x_post_id = '1900000000000000100' \gset
reset role; reset session authorization;
set session authorization authenticator; set role service_role;
select x_import_create_service(jsonb_build_object('event_id', :'ev', 'seller_id', 'aaaaaaaa-0000-0000-0000-000000000001',
  'source', 'x_hashtag', 'post_id', '1800000000000000001', 'author_id', '101', 'conversation_id', '1800000000000000001',
  'permalink', 'https://x.com/dealer_a_x/status/1800000000000000001', 'caption', 'Stack #16 tonight #THFstack26',
  'posted_at', now(), 'images', '[{"idx":0,"path":"p"}]'::jsonb))->'import'->>'id' as simp \gset
reset role; reset session authorization;
insert into listing_imports (id, seller_id, source, status, intent, image_count) values
  ('f1000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'ig_tag', 'ready', 'listing', 1);
insert into listing_import_items (id, import_id, seller_id, status, inventory_id, price_cents, price_source, caption_notes, accepts_offers) values
  ('b1000000-0000-0000-0000-000000000001', :'qimp', 'aaaaaaaa-0000-0000-0000-000000000001', 'added', 'a1000000-0000-0000-0000-000000000001', 1000, 'caption_card', '{"intent":"sale","position":"1"}', null),
  ('b1000000-0000-0000-0000-000000000002', :'qimp', 'aaaaaaaa-0000-0000-0000-000000000001', 'added', 'a1000000-0000-0000-0000-000000000002', 1500, 'caption_card', '{"intent":"sale_or_trade","shipping":"included"}', true),
  ('b1000000-0000-0000-0000-000000000003', :'qimp', 'aaaaaaaa-0000-0000-0000-000000000001', 'added', 'a1000000-0000-0000-0000-000000000003', null, 'none', '{"intent":"trade"}', null),
  ('b1000000-0000-0000-0000-000000000004', :'simp', 'aaaaaaaa-0000-0000-0000-000000000001', 'added', 'a1000000-0000-0000-0000-000000000004', 2000, 'caption_card', null, null),
  ('b1000000-0000-0000-0000-000000000005', 'f1000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'added', 'a1000000-0000-0000-0000-000000000005', 3000, 'caption_card', null, null);
select pg_temp.ok('18b new cards from X posts get source x; the Instagram card doesn''t',
  (select array_agg(id::text order by id) from inventory where source = 'x' and id::text like 'a1000000%')
    = array['a1000000-0000-0000-0000-000000000001','a1000000-0000-0000-0000-000000000002',
            'a1000000-0000-0000-0000-000000000003','a1000000-0000-0000-0000-000000000004']);
select pg_temp.ok('18 cards the post offers for trade are marked open to trade once in inventory',
  (select array_agg(id::text order by id) from inventory where open_to_trade)
    = array['a1000000-0000-0000-0000-000000000002', 'a1000000-0000-0000-0000-000000000003']);
set session authorization authenticator;
set role authenticated; select pg_temp.as_user('aaaaaaaa-0000-0000-0000-000000000001');
select ig_import_list_items(array['b1000000-0000-0000-0000-000000000001','b1000000-0000-0000-0000-000000000002',
  'b1000000-0000-0000-0000-000000000003','b1000000-0000-0000-0000-000000000004','b1000000-0000-0000-0000-000000000005']::uuid[]) as lst \gset
select pg_temp.ok('19 listed: the sale cards and the IG card; trade-only card not listed (trade_only)',
  jsonb_array_length((:'lst'::jsonb)->'listed') = 4
  and (select x->>'reason' from jsonb_array_elements((:'lst'::jsonb)->'not_listed') x
        where x->>'item_id' = 'b1000000-0000-0000-0000-000000000003') = 'trade_only'
  and (select listing_status from inventory where id = 'a1000000-0000-0000-0000-000000000003') = 'draft');
select pg_temp.ok('20 X cards use the stack sale rules: offers off, first shipping tier; post''s OBO and "shipped" win',
  (select accepts_offers = false and shipping_options->>'flat_cents' = '200' from inventory where id = 'a1000000-0000-0000-0000-000000000001')
  and (select accepts_offers = true and shipping_options->>'flat_cents' = '0' from inventory where id = 'a1000000-0000-0000-0000-000000000002')
  and (select accepts_offers = false and shipping_options->>'flat_cents' = '200' from inventory where id = 'a1000000-0000-0000-0000-000000000004'));
select pg_temp.ok('21 the Instagram card keeps the dealer''s defaults (offers on, $9.99 shipping)',
  (select accepts_offers = true and shipping_options->>'flat_cents' = '999' from inventory where id = 'a1000000-0000-0000-0000-000000000005'));
select pg_temp.ok('22 listed X cards go into their sale or thread; the IG card and the unlisted card don''t',
  (select array_agg(inventory_id::text || ':' || (event_id = :'tev'::uuid)::text order by inventory_id) from stack_event_listings
    where inventory_id::text like 'a1000000%')
    = array['a1000000-0000-0000-0000-000000000001:true', 'a1000000-0000-0000-0000-000000000002:true',
            'a1000000-0000-0000-0000-000000000004:false']);
reset role; reset session authorization;
select pg_temp.ok('23 a thread card can''t be taken (Take is for stack sales); the stack sale card can',
  (select (_stack_live_event('a1000000-0000-0000-0000-000000000001')).id) is null
  and (select (_stack_live_event('a1000000-0000-0000-0000-000000000004')).id) = :'ev'::uuid);

-- ── Automatic listing for X ──
set session authorization authenticator; set role service_role;
update listing_imports set status = 'ready' where id in (:'qimp'::uuid, :'simp'::uuid);
select pg_temp.ok('24 auto-list off by default (switch off)', not ig_import_auto_list_ok_service(:'qimp'::uuid));
set role authenticated; select pg_temp.as_user('aaaaaaaa-0000-0000-0000-000000000001');
select pg_temp.ok('25 the seller can''t turn it on while the switch is off',
  stack_event_set_auto_list(:'tslug', true)->>'error' = 'not_available');
set role service_role;
reset role; reset session authorization;
update marketplace_settings set value = 'true' where key = 'x_auto_list_enabled';
set session authorization authenticator;
set role service_role;
select pg_temp.ok('26 switch on but the seller''s toggle off: still no', not ig_import_auto_list_ok_service(:'qimp'::uuid));
set role authenticated; select pg_temp.as_user('aaaaaaaa-0000-0000-0000-000000000001');
select pg_temp.ok('27 seller turns it on for the thread; not for a sale they''re not in',
  stack_event_set_auto_list(:'tslug', true)->>'auto_list' = 'true'
  and stack_event_set_auto_list('oldstack', true)->>'error' = 'not_joined');
set role service_role;
select pg_temp.ok('28 now the thread import may auto-list; the stack sale import (toggle off there) may not',
  ig_import_auto_list_ok_service(:'qimp'::uuid) and not ig_import_auto_list_ok_service(:'simp'::uuid));
update listing_imports set caption_read = '{"no_auto_list":true}' where id = :'qimp'::uuid;
select pg_temp.ok('29 a post marked for review (price conflict, promo) never auto-lists',
  not ig_import_auto_list_ok_service(:'qimp'::uuid));
reset role; reset session authorization;
insert into listing_imports (id, seller_id, source, status, intent, image_count, event_id, list_when_ready) values
  ('f1000000-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000001', 'upload', 'ready', 'listing', 1, :'tev', true);
set session authorization authenticator; set role service_role;
select pg_temp.ok('30 a "From X" upload never auto-lists, even ticked "List when ready"',
  not ig_import_auto_list_ok_service('f1000000-0000-0000-0000-000000000002'));

-- ── Review inbox and public pages ──
set role authenticated; select pg_temp.as_user('aaaaaaaa-0000-0000-0000-000000000001');
select pg_temp.ok('31 review inbox shows the post label and the sale or thread',
  (select x->'event'->>'kind' from jsonb_array_elements(ig_review_imports()->'imports') x where x->>'id' = :'qimp') = 'bst_thread'
  and (select x->>'post_label' from jsonb_array_elements(ig_review_imports()->'imports') x where x->>'id' = :'simp') = 'Stack #16');
set role anon;
select pg_temp.ok('32 the thread page is public with its kind and link; anon can''t call the new seller functions',
  (get_stack_event(:'tslug')->>'kind') = 'bst_thread'
  and (get_stack_event(:'tslug')->>'thread_url') like 'https://x.com/GotdemCards/status/%'
  and pg_temp.raises($$select x_set_bst_opt_in(true)$$) like '%permission denied%'
  and pg_temp.raises($$select x_bst_thread_add('x')$$) like '%permission denied%');
select pg_temp.ok('33 the public JSON never carries the host''s X user id',
  (get_stack_event(:'tslug'))::text not like '%"900"%');
set role service_role;
select pg_temp.ok('34 post time from an X id',
  abs(extract(epoch from _xs_post_time('1800000000000000001') - '2024-07-10 05:04:21+00'::timestamptz)) < 86400 * 400
  and _xs_post_time('abc') is null);
