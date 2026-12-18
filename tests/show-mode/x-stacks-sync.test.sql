-- X stack sales Phase 6 (20270104120000_x_stacks_sync.sql): deleted posts, sale end, reminders. Run with x-stacks-sync.test.sh.
-- Setup copied from x-stacks-listing.test.sql. Prints PASS or FAIL per check. Synthetic data only.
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
\i ../../supabase/migrations/20261225120000_ig_listings_sync.sql
\i ../../supabase/migrations/20270103120000_x_stacks_invoices.sql
\i ../../supabase/migrations/20270104120000_x_stacks_sync.sql
\i ../../supabase/migrations/20270104120000_x_stacks_sync.sql
grant usage on schema public to anon, authenticated, service_role;
grant usage on schema public to anon, authenticated, service_role;

-- A: joined, X 101. C: joined, X 103. B: seller, no X, not joined. E: X 105, not joined. D: platform owner.

-- A: joined, keeps cards listed after the sale. C: joined, takes them down. B, F: buyers. G: seller with no rules.
-- D: platform owner.
insert into auth.users (id, email) values ('aaaaaaaa-0000-0000-0000-000000000001', 'a@example.test'),
  ('bbbbbbbb-0000-0000-0000-000000000002', 'b@example.test'), ('cccccccc-0000-0000-0000-000000000003', 'c@example.test'),
  ('dddddddd-0000-0000-0000-000000000004', 'd@example.test'), ('ffffffff-0000-0000-0000-000000000006', 'f@example.test'),
  ('99999999-0000-0000-0000-000000000007', 'g@example.test');
insert into sellers (id, handle, display_name, email) values ('aaaaaaaa-0000-0000-0000-000000000001', 'dealer_a', 'Dealer A', 'a@example.test'),
  ('cccccccc-0000-0000-0000-000000000003', 'dealer_c', 'Dealer C', 'c@example.test'),
  ('99999999-0000-0000-0000-000000000007', 'dealer_g', 'Dealer G', 'g@example.test');
insert into platform_admins values ('dddddddd-0000-0000-0000-000000000004');
insert into dealer_social_accounts (seller_id, platform, username, x_user_id, verified_at, verify_method) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'x', 'dealer_a_x', '101', now(), 'oauth'),
  ('cccccccc-0000-0000-0000-000000000003', 'x', 'dealer_c_x', '103', now(), 'oauth');
insert into seller_house_rules (seller_id, claim_word) values ('aaaaaaaa-0000-0000-0000-000000000001', 'take'),
  ('cccccccc-0000-0000-0000-000000000003', 'take');
insert into inventory (id, seller_id, card_title, player, price, status, item_type) values
  ('11111111-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'A One', 'One', 10, 'Available', 'sealed'),
  ('11111111-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000001', 'A Two', 'Two', 20, 'Available', 'sealed'),
  ('11111111-0000-0000-0000-000000000003', 'aaaaaaaa-0000-0000-0000-000000000001', 'A Three', 'Three', 30, 'Available', 'sealed'),
  ('11111111-0000-0000-0000-000000000004', 'aaaaaaaa-0000-0000-0000-000000000001', 'A Four', 'Four', 40, 'Available', 'sealed'),
  ('22222222-0000-0000-0000-000000000001', 'cccccccc-0000-0000-0000-000000000003', 'C One', 'Cee', 9, 'Available', 'sealed'),
  ('22222222-0000-0000-0000-000000000002', 'cccccccc-0000-0000-0000-000000000003', 'C Two', 'Cee', 12, 'Available', 'sealed');
select set_config('request.jwt.claim.sub','aaaaaaaa-0000-0000-0000-000000000001', false);
select publish_listings(array['11111111-0000-0000-0000-000000000001','11111111-0000-0000-0000-000000000002',
  '11111111-0000-0000-0000-000000000003','11111111-0000-0000-0000-000000000004']::uuid[]) is not null as p \gset
select set_config('request.jwt.claim.sub','cccccccc-0000-0000-0000-000000000003', false);
select publish_listings(array['22222222-0000-0000-0000-000000000001','22222222-0000-0000-0000-000000000002']::uuid[]) is not null as p \gset
select set_config('request.jwt.claim.sub', '', false);
create or replace function pg_temp.as_user(u text) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', u, false); end $$;
create function pg_temp.raises(q text) returns text language plpgsql as $$
begin execute q; return 'no error'; exception when others then return sqlerrm; end $$;
grant execute on function pg_temp.raises(text) to anon, authenticated, service_role;
grant execute on function pg_temp.as_user(text) to anon, authenticated, service_role;

set session authorization authenticator;
set role authenticated; select pg_temp.as_user('dddddddd-0000-0000-0000-000000000004');
select stack_event_save(jsonb_build_object('name', 'THF Stack 26', 'hashtags', 'thfstack26',
  'starts_at', now() - interval '1 hour', 'ends_at', now() + interval '2 days', 'status', 'live'))->'event'->>'id' as ev \gset
select stack_event_save(jsonb_build_object('name', 'Old sale', 'hashtags', 'oldstack',
  'starts_at', now() - interval '10 days', 'ends_at', now() - interval '8 days', 'status', 'live'))->'event'->>'id' as old \gset
select stack_event_save(jsonb_build_object('name', 'Early end', 'hashtags', 'earlystack',
  'starts_at', now() - interval '1 hour', 'ends_at', now() + interval '3 days', 'status', 'live'))->'event'->>'id' as early \gset
set role service_role;
set role authenticated; select pg_temp.as_user('aaaaaaaa-0000-0000-0000-000000000001');
select stack_event_join('thfstack26') is not null as j \gset
select stack_event_add_listings('thfstack26', array['11111111-0000-0000-0000-000000000001','11111111-0000-0000-0000-000000000002',
  '11111111-0000-0000-0000-000000000003','11111111-0000-0000-0000-000000000004']::uuid[]) is not null as a \gset
set role service_role;
set role authenticated; select pg_temp.as_user('cccccccc-0000-0000-0000-000000000003');
select stack_event_join('thfstack26') is not null as j \gset
select stack_event_add_listings('thfstack26', array['22222222-0000-0000-0000-000000000001','22222222-0000-0000-0000-000000000002']::uuid[]) is not null as a \gset
set role service_role;
reset role; reset session authorization;

-- Two X posts of A's in the live sale (IA: A One + A Two; IB: A Four), one in the old sale.
insert into listing_imports (id, seller_id, source, status, event_id, x_post_id, permalink) values
  ('77777777-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'x_hashtag', 'done', :'ev', '501', 'https://x.com/dealer_a_x/status/501'),
  ('77777777-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000001', 'x_hashtag', 'done', :'ev', '502', 'https://x.com/dealer_a_x/status/502'),
  ('77777777-0000-0000-0000-000000000003', 'aaaaaaaa-0000-0000-0000-000000000001', 'x_hashtag', 'done', :'old', '503', 'https://x.com/dealer_a_x/status/503');
insert into listing_import_items (import_id, seller_id, status, inventory_id) values
  ('77777777-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'listed', '11111111-0000-0000-0000-000000000001'),
  ('77777777-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'listed', '11111111-0000-0000-0000-000000000002'),
  ('77777777-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000001', 'listed', '11111111-0000-0000-0000-000000000004'),
  ('77777777-0000-0000-0000-000000000003', 'aaaaaaaa-0000-0000-0000-000000000001', 'listed', '11111111-0000-0000-0000-000000000003');
set session authorization authenticator;

-- ── Deleted posts ──
set role service_role;
select x_sync_due_service(100) as due \gset
select pg_temp.ok('01 posts due for a check: the two in the live sale, not the one in a sale that ended a week ago',
  jsonb_array_length(:'due'::jsonb) = 2
  and (select bool_and(x->>'x_post_id' in ('501','502')) from jsonb_array_elements(:'due'::jsonb) x));
set role anon;
select pg_temp.ok('02 buyers and sellers can''t call the sync or sale-end functions',
  pg_temp.raises('select x_sync_due_service(10)') <> 'no error'
  and pg_temp.raises('select stack_events_end_service()') <> 'no error'
  and pg_temp.raises('select x_sync_checked_service(array[]::uuid[])') <> 'no error');
set role authenticated; select pg_temp.as_user('aaaaaaaa-0000-0000-0000-000000000001');
select pg_temp.ok('03 a seller can''t either',
  pg_temp.raises('select x_sync_due_service(10)') <> 'no error' and pg_temp.raises('select stack_events_end_service()') <> 'no error');
set role service_role;
set role authenticated; select pg_temp.as_user('bbbbbbbb-0000-0000-0000-000000000002');
select take_listing('11111111-0000-0000-0000-000000000002', 'Bo', 'bo@example.test')->>'ok' as tk \gset
set role service_role;
select (get_stack_event('thfstack26')->>'cards')::int as cards_before \gset
select ig_sync_post_deleted_service('77777777-0000-0000-0000-000000000001') as del \gset
select pg_temp.ok('04 post deleted: the untaken card comes down, the taken one stays with its buyer',
  :'tk' = 'true' and (:'del'::jsonb)->>'delisted' = '1'
  and (select listing_status from inventory where id = '11111111-0000-0000-0000-000000000001') = 'delisted'
  and (select listing_status from inventory where id = '11111111-0000-0000-0000-000000000002') = 'reserved'
  and exists (select 1 from stack_items where listing_id = '11111111-0000-0000-0000-000000000002' and status = 'held'));
select pg_temp.ok('05 cards stay in inventory; the seller gets a "post deleted" notice for the card taken down',
  (select count(*) from inventory where id in ('11111111-0000-0000-0000-000000000001','11111111-0000-0000-0000-000000000002')) = 2
  and (select inventory_ids from listing_import_notices where import_id = '77777777-0000-0000-0000-000000000001' and kind = 'post_deleted')
      = array['11111111-0000-0000-0000-000000000001']::uuid[]
  and exists (select 1 from listing_events where listing_id = '11111111-0000-0000-0000-000000000001' and detail->>'reason' = 'source_deleted'));
select pg_temp.ok('06 the hub loses the card at once',
  (get_stack_event('thfstack26')->>'cards')::int = :'cards_before' - 1
  and not (search_listings('{"event":"thfstack26"}')::text like '%11111111-0000-0000-0000-000000000001%'));
select x_sync_checked_service(array['77777777-0000-0000-0000-000000000002']::uuid[]) as n \gset
select pg_temp.ok('07 posts still up are marked checked; nothing is due again until tomorrow',
  :'n' = '1' and jsonb_array_length(x_sync_due_service(100)) = 0);
update listing_imports set source_checked_at = now() - interval '21 hours' where id = '77777777-0000-0000-0000-000000000002';
select pg_temp.ok('08 a post checked 21 hours ago is due again; a deleted one never is',
  jsonb_array_length(x_sync_due_service(100)) = 1 and x_sync_due_service(100)->0->>'x_post_id' = '502');
select ig_sync_post_deleted_service('77777777-0000-0000-0000-000000000001')->>'already' as again \gset
select pg_temp.ok('09 handling the same deleted post twice changes nothing', :'again' = 'true');
set role authenticated; select pg_temp.as_user('aaaaaaaa-0000-0000-0000-000000000001');
select pg_temp.ok('10 the seller''s notice says it came from X', ig_sync_notices()->0->>'source' = 'x_hashtag'
  and ig_sync_notices()->0->>'kind' = 'post_deleted' and ig_sync_notices()->0->'cards'->0->>'title' = 'A One');
set role service_role;

-- ── Sold elsewhere ──
reset role; reset session authorization;
update inventory set status = 'Sold', sold_price = 30 where id = '11111111-0000-0000-0000-000000000003';
set session authorization authenticator; set role anon;
select pg_temp.ok('11 a card sold at the table leaves the hub and the sale''s search at once',
  (get_stack_event('thfstack26')->>'cards')::int = :'cards_before' - 2
  and not (search_listings('{"event":"thfstack26"}')::text like '%11111111-0000-0000-0000-000000000003%'));
set role service_role;

-- ── After-sale setting ──
set role authenticated; select pg_temp.as_user('99999999-0000-0000-0000-000000000007');
select pg_temp.ok('12 a seller with no stack sale rules is asked to set them first', set_after_sale('take_down')->>'error' = 'rules_needed');
select pg_temp.as_user('cccccccc-0000-0000-0000-000000000003');
select pg_temp.ok('13 only keep or take_down', set_after_sale('burn')->>'error' = 'bad_field');
select set_after_sale('take_down')->>'ok' as sa \gset
select pg_temp.ok('14 the seller''s own rules show the setting; it''s their choice, not part of the public rules',
  :'sa' = 'true' and my_house_rules()->>'after_sale' = 'take_down'
  and not (get_seller_house_rules('dealer_c')::text like '%after_sale%'));
select pg_temp.as_user('aaaaaaaa-0000-0000-0000-000000000001');
select pg_temp.ok('15 keep is the default', my_house_rules()->>'after_sale' = 'keep');
set role service_role;

-- ── Sale end ──
set role authenticated; select pg_temp.as_user('ffffffff-0000-0000-0000-000000000006');
select take_listing('22222222-0000-0000-0000-000000000002', 'Fran', 'fran@example.test')->>'ok' as tf \gset
set role service_role;
set role authenticated; select pg_temp.as_user('cccccccc-0000-0000-0000-000000000003');
set role service_role;
select stack_events_end_service() as en0 \gset
select pg_temp.ok('16 live sales are left alone; only the sale that already ended is handled',
  :'tf' = 'true' and (:'en0'::jsonb)->>'events' = '1'
  and (select end_processed_at is not null from stack_events where id = :'old')
  and (select end_processed_at is null from stack_events where id = :'ev'));
-- A sends Bo's invoice before the end: that stack needs no reminder.
set role authenticated; select pg_temp.as_user('aaaaaaaa-0000-0000-0000-000000000001');
select (dealer_stacks()->0->>'id') as sa_id \gset
select send_stack_invoice(:'sa_id', 100)->>'order_id' as oa \gset
set role service_role;
reset role; reset session authorization;
update stack_events set ends_at = now() - interval '1 minute', starts_at = now() - interval '2 hours' where id = :'ev';
update stack_events set status = 'ended' where id = :'early';
set session authorization authenticator; set role service_role;
select stack_events_end_service() as en \gset
select pg_temp.ok('17 the ended sale and the one ended early are handled; one reminder (the open stack)',
  (:'en'::jsonb)->>'events' = '2' and (:'en'::jsonb)->>'reminders' = '1' and (:'en'::jsonb)->>'delisted' = '1');
select pg_temp.ok('18 the seller who chose take_down: cards nobody took come off sale; the taken one stays with its buyer',
  (select listing_status from inventory where id = '22222222-0000-0000-0000-000000000001') = 'delisted'
  and (select listing_status from inventory where id = '22222222-0000-0000-0000-000000000002') = 'reserved'
  and exists (select 1 from listing_events where listing_id = '22222222-0000-0000-0000-000000000001' and detail->>'reason' = 'event_ended'));
select pg_temp.ok('19 the seller who keeps them: their untaken card stays listed',
  (select listing_status from inventory where id = '11111111-0000-0000-0000-000000000004') = 'active');
select pg_temp.ok('20 one reminder to each side of the open stack, none for the invoiced one',
  (select count(*) from stack_notices n join stacks s on s.id = n.stack_id where n.kind = 'end_reminder') = 2
  and (select count(distinct to_whom) from stack_notices where kind = 'end_reminder') = 2
  and not exists (select 1 from stack_notices n join stacks s on s.id = n.stack_id where n.kind = 'end_reminder' and s.status = 'invoiced'));
select stack_events_end_service() as en2 \gset
select pg_temp.ok('21 running again does nothing (reminders go once)', (:'en2'::jsonb)->>'events' = '0'
  and (select count(*) from stack_notices where kind = 'end_reminder') = 2);
select pg_temp.ok('22 the email job gets the reminders with the buyer''s and seller''s email',
  exists (select 1 from jsonb_array_elements(stack_notices_due(300, null)) n where n->>'kind' = 'end_reminder' and n->>'to' = 'buyer' and n->>'email' = 'f@example.test')
  and exists (select 1 from jsonb_array_elements(stack_notices_due(300, null)) n where n->>'kind' = 'end_reminder' and n->>'to' = 'dealer' and n->>'email' = 'c@example.test'));
set role authenticated; select pg_temp.as_user('bbbbbbbb-0000-0000-0000-000000000002');
select pg_temp.ok('23 Take is off after the end', take_listing('11111111-0000-0000-0000-000000000004', 'Bo', 'bo@example.test')->>'error' is not null);
set role anon;
select pg_temp.ok('24 the hub says ended and still shows what''s left',
  get_stack_event('thfstack26')->>'phase' = 'ended'
  and search_listings('{"event":"thfstack26"}')::text like '%11111111-0000-0000-0000-000000000004%'
  and not (search_listings('{"event":"thfstack26"}')::text like '%22222222-0000-0000-0000-000000000001%'));
set role service_role;
select pg_temp.ok('25 the sale''s takes are still held through the grace hours',
  (select status from stack_items where listing_id = '22222222-0000-0000-0000-000000000002') = 'held');
select pg_temp.ok('26 posts in an ended sale stay checked through its grace hours, not after',
  jsonb_array_length(x_sync_due_service(100)) = 1);
reset role; reset session authorization;
update stack_events set grace_hours = 0 where id = :'ev';
set session authorization authenticator; set role service_role;
select pg_temp.ok('27 after the grace hours nothing is checked', jsonb_array_length(x_sync_due_service(100)) = 0);
reset role; reset session authorization;
select pg_temp.ok('28 check query: 4 functions', (select count(*) from pg_proc where pronamespace = 'public'::regnamespace
  and proname in ('x_sync_due_service','x_sync_checked_service','set_after_sale','stack_events_end_service')) = 4);
