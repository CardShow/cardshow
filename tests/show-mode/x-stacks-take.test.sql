-- X stack sales step 2 (20261231120000_x_stacks_take.sql): Take, Stacks, invoice → order. Run with x-stacks-take.test.sh.
-- Setup copied from dealer-storefront.test.sql. Prints PASS or FAIL per check. Synthetic data only.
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
insert into auth.users (id, email) values ('aaaaaaaa-0000-0000-0000-000000000001', 'a@example.test'),
  ('bbbbbbbb-0000-0000-0000-000000000002', 'b@example.test'), ('cccccccc-0000-0000-0000-000000000003', 'c@example.test'),
  ('dddddddd-0000-0000-0000-000000000004', 'd@example.test'), ('eeeeeeee-0000-0000-0000-000000000005', 'e@example.test');
insert into sellers (id, handle, display_name) values ('aaaaaaaa-0000-0000-0000-000000000001', 'dealer_a', 'Dealer A'),
  ('bbbbbbbb-0000-0000-0000-000000000002', 'dealer_b', null), ('cccccccc-0000-0000-0000-000000000003', 'dealer_c', 'Dealer C'),
  ('eeeeeeee-0000-0000-0000-000000000005', 'chuy', 'Chuy');
insert into platform_admins values ('dddddddd-0000-0000-0000-000000000004');
insert into dealer_payment_methods (dealer_id, methods) values ('aaaaaaaa-0000-0000-0000-000000000001',
  '[{"kind":"paypal","value":"secret-pay@example.com"}]');
insert into dealer_social_accounts (seller_id, platform, username, x_user_id, verified_at, verify_method) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'x', 'dealer_a_x', '101', now(), 'oauth'),
  ('cccccccc-0000-0000-0000-000000000003', 'x', 'dealer_c_x', '103', now(), 'oauth');
insert into seller_house_rules (seller_id, claim_word) values ('aaaaaaaa-0000-0000-0000-000000000001', 'take');
insert into inventory (id, seller_id, card_title, player, price, status, item_type, serial_number, print_run_size, features) values
  ('11111111-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'Wemby Auto', 'Wemby', 50, 'Available', 'sealed', '17', 50, '{Auto,RC}'),
  ('11111111-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000001', 'Skenes Base', 'Skenes', 5, 'Available', 'sealed', null, null, null),
  ('11111111-0000-0000-0000-000000000003', 'aaaaaaaa-0000-0000-0000-000000000001', 'Draft Card', 'Draft', 5, 'Available', 'sealed', null, null, null),
  ('22222222-0000-0000-0000-000000000001', 'cccccccc-0000-0000-0000-000000000003', 'C Card', 'Cee', 9, 'Available', 'sealed', null, null, null);
select set_config('request.jwt.claim.sub','aaaaaaaa-0000-0000-0000-000000000001', false);
select publish_listings(array['11111111-0000-0000-0000-000000000001','11111111-0000-0000-0000-000000000002']::uuid[]);
select set_config('request.jwt.claim.sub','cccccccc-0000-0000-0000-000000000003', false);
select publish_listings(array['22222222-0000-0000-0000-000000000001']::uuid[]);
select set_config('request.jwt.claim.sub', '', false);
update sellers set email = 'a@example.test' where handle = 'dealer_a';
insert into auth.users (id, email) values ('ffffffff-0000-0000-0000-000000000006', 'f@example.test');
insert into inventory (id, seller_id, card_title, player, price, status, item_type) values
  ('22222222-0000-0000-0000-000000000002', 'cccccccc-0000-0000-0000-000000000003', 'C Card Two', 'Cee', 12, 'Available', 'sealed');
select set_config('request.jwt.claim.sub','cccccccc-0000-0000-0000-000000000003', false);
select publish_listings(array['22222222-0000-0000-0000-000000000002']::uuid[]);
select set_config('request.jwt.claim.sub', '', false);
create function pg_temp.raises(q text) returns text language plpgsql as $$
begin execute q; return 'no error'; exception when others then return sqlerrm; end $$;
grant execute on function pg_temp.raises(text) to anon, authenticated, service_role;

set session authorization authenticator;
-- ── Setup: a live sale, A and C joined with their cards ──
set role authenticated; select set_config('request.jwt.claim.sub', 'dddddddd-0000-0000-0000-000000000004', false);
select stack_event_save(jsonb_build_object('name', 'THF Stack 26', 'hashtags', 'thfstack26',
  'starts_at', now() - interval '1 hour', 'ends_at', now() + interval '2 days', 'status', 'live')) as ev \gset
set role service_role;
set role authenticated; select set_config('request.jwt.claim.sub', 'aaaaaaaa-0000-0000-0000-000000000001', false);
select set_house_rules('{"shipping_rules":[{"name":"PWE","max_cards":1,"cents":100},{"name":"BMWT","max_cards":null,"cents":500}],
  "free_over_cents":10000,"gs_fee_pct":3,"pay_within_hours":24}'::jsonb) is not null as r \gset
select stack_event_join('thfstack26') is not null as j \gset
select stack_event_add_listings('thfstack26', array['11111111-0000-0000-0000-000000000001','11111111-0000-0000-0000-000000000002']::uuid[]) is not null as a \gset
set role service_role;
set role authenticated; select set_config('request.jwt.claim.sub', 'cccccccc-0000-0000-0000-000000000003', false);
select stack_event_join('thfstack26', true) is not null as j \gset
select stack_event_add_listings('thfstack26', array['22222222-0000-0000-0000-000000000001','22222222-0000-0000-0000-000000000002']::uuid[]) is not null as a \gset
set role service_role;
-- F makes an offer on A's card 02 before anyone takes it.
set role authenticated; select set_config('request.jwt.claim.sub', 'ffffffff-0000-0000-0000-000000000006', false);
select make_offer('11111111-0000-0000-0000-000000000002', 400, 'Fran', 'fran@example.test', null)->>'offer_id' as off \gset
select pg_temp.ok('01 Hold is refused on a card in a live sale',
  pg_temp.raises($$select place_hold('11111111-0000-0000-0000-000000000001', 'Fran', 'fran@example.test')$$) like '%in_live_sale%');
select pg_temp.ok('02 Buy now is refused too',
  pg_temp.raises($$select place_order('11111111-0000-0000-0000-000000000001', 'ship', 'Fran', 'fran@example.test', null,
    '{"name":"F","line1":"1 Main","city":"Town","state":"CA","postal":"95814"}')$$) like '%in_live_sale%');
set role service_role;

-- ── Take ──
set role authenticated; select set_config('request.jwt.claim.sub', 'bbbbbbbb-0000-0000-0000-000000000002', false);
select pg_temp.ok('03 a bad X handle is refused', take_listing('11111111-0000-0000-0000-000000000001', 'Bo', 'bo@example.test', 'not a handle!')->>'error' = 'bad_x_handle');
select pg_temp.ok('04 name and contact are required', take_listing('11111111-0000-0000-0000-000000000001', '', 'bo@example.test')->>'error' = 'missing_name');
select take_listing('11111111-0000-0000-0000-000000000001', 'Bo', 'bo@example.test', 'https://x.com/Bo_Buys') as t1 \gset
select pg_temp.ok('05 B takes card 1; X handle cleaned', (:'t1'::jsonb)->>'ok' = 'true'
  and (:'t1'::jsonb)->'stack'->>'buyer_x_handle' = 'Bo_Buys'
  and (select listing_status = 'reserved' and reserved_by = 'bbbbbbbb-0000-0000-0000-000000000002' from inventory where id = '11111111-0000-0000-0000-000000000001'));
select pg_temp.ok('06 the hold lasts until the sale ends + grace (24h)', abs(extract(epoch from ((:'t1'::jsonb)->>'expires_at')::timestamptz - (now() + interval '3 days'))) < 120);
select pg_temp.ok('07 taking it again: already_yours', take_listing('11111111-0000-0000-0000-000000000001', 'Bo', 'bo@example.test')->>'error' = 'already_yours');
set role service_role;
set role authenticated; select set_config('request.jwt.claim.sub', 'ffffffff-0000-0000-0000-000000000006', false);
select pg_temp.ok('08 first take wins: F is told it''s taken', take_listing('11111111-0000-0000-0000-000000000001', 'Fran', 'fran@example.test')->>'error' = 'taken');
select pg_temp.ok('09 a card not in a live sale: not_in_live_sale', take_listing('11111111-0000-0000-0000-000000000003', 'Fran', 'fran@example.test')->>'error' = 'not_in_live_sale');
set role service_role;
set role authenticated; select set_config('request.jwt.claim.sub', 'aaaaaaaa-0000-0000-0000-000000000001', false);
select pg_temp.ok('10 a seller can''t take their own card', take_listing('11111111-0000-0000-0000-000000000002', 'A', 'a@example.test')->>'error' = 'own_listing');
set role service_role;
set role authenticated; select set_config('request.jwt.claim.sub', 'bbbbbbbb-0000-0000-0000-000000000002', false);
select pg_temp.ok('11 B takes card 2 (F has an offer on it)', take_listing('11111111-0000-0000-0000-000000000002', 'Bo', 'bo@example.test')->>'ok' = 'true');
set role service_role;
select pg_temp.ok('12 take beats offers: F''s offer is closed (taken), F emailed', (select status = 'closed' and end_reason = 'taken' from offers where id = :'off')
  and exists (select 1 from offer_events where offer_id = :'off' and kind = 'closed' and to_whom = 'buyer'));
update stack_events set max_takes_per_buyer = 2 where slug = 'thfstack26';
set role authenticated; select set_config('request.jwt.claim.sub', 'bbbbbbbb-0000-0000-0000-000000000002', false);
select pg_temp.ok('13 per-sale take cap', take_listing('22222222-0000-0000-0000-000000000001', 'Bo', 'bo@example.test')->>'error' = 'take_limit');
set role service_role;
update stack_events set max_takes_per_buyer = 50 where slug = 'thfstack26';
set role authenticated; select set_config('request.jwt.claim.sub', 'bbbbbbbb-0000-0000-0000-000000000002', false);
select take_listing('22222222-0000-0000-0000-000000000001', 'Bo', 'bo@example.test')->>'ok' as t14 \gset
select pg_temp.ok('14 a take from another seller starts a second stack', :'t14' = 'true' and jsonb_array_length(my_stacks()) = 2);
select my_stacks() as ms \gset
select pg_temp.ok('15 A''s stack: 2 cards, $55, shipping estimate from the rules ($5, 2 cards)', exists (select 1 from jsonb_array_elements(:'ms'::jsonb) s
  where s->'dealer'->>'handle' = 'dealer_a' and s->>'held_count' = '2' and s->>'subtotal_cents' = '5500' and s->>'shipping_estimate_cents' = '500'
    and s->'dealer'->'x'->>'handle' = 'dealer_a_x' and s->'event'->>'slug' = 'thfstack26'));
set role service_role;
-- ── Public state ──
set role anon; select set_config('request.jwt.claim.sub', '', false);
select listing_take_state(array['11111111-0000-0000-0000-000000000001','22222222-0000-0000-0000-000000000002','11111111-0000-0000-0000-000000000003']::uuid[]) as st \gset
select pg_temp.ok('16 public take state: taken / open / not in a sale', (:'st'::jsonb)->'11111111-0000-0000-0000-000000000001'->>'taken' = 'true'
  and (:'st'::jsonb)->'22222222-0000-0000-0000-000000000002'->>'taken' = 'false'
  and (:'st'::jsonb)->'22222222-0000-0000-0000-000000000002'->>'claim_word' = 'take'
  and not ((:'st'::jsonb) ? '11111111-0000-0000-0000-000000000003') and not ((:'st'::jsonb)->'11111111-0000-0000-0000-000000000001' ? 'mine'));
select pg_temp.ok('17 signed-out users can''t take or list stacks',
  pg_temp.raises($$select take_listing('22222222-0000-0000-0000-000000000002','x','xxx')$$) like '%permission denied%'
  and pg_temp.raises($$select my_stacks()$$) like '%permission denied%'
  and pg_temp.raises($$select count(*) from stacks$$) like '%permission denied%');
set role service_role;
set role authenticated; select set_config('request.jwt.claim.sub', 'bbbbbbbb-0000-0000-0000-000000000002', false);
select pg_temp.ok('18 the taker''s view says mine + stack id', (listing_take_state(array['11111111-0000-0000-0000-000000000001']::uuid[])->'11111111-0000-0000-0000-000000000001'->>'mine') = 'true'
  and (listing_take_state(array['11111111-0000-0000-0000-000000000001']::uuid[])->'11111111-0000-0000-0000-000000000001'->>'stack_id') is not null);
set role service_role;
set role authenticated; select set_config('request.jwt.claim.sub', 'ffffffff-0000-0000-0000-000000000006', false);
select pg_temp.ok('19 another user reads no stacks', (select count(*) from stacks) = 0 and (select count(*) from stack_items) = 0 and jsonb_array_length(my_stacks()) = 0);
set role service_role;
-- ── Seller view, release ──
set role authenticated; select set_config('request.jwt.claim.sub', 'aaaaaaaa-0000-0000-0000-000000000001', false);
select dealer_stacks() as ds \gset
select pg_temp.ok('20 the seller sees the buyer''s contact and X handle', (:'ds'::jsonb)->0->>'buyer_contact' = 'bo@example.test'
  and (:'ds'::jsonb)->0->>'buyer_x_handle' = 'Bo_Buys' and jsonb_array_length((:'ds'::jsonb)->0->'items') = 2);
select ((:'ds'::jsonb)->0->>'id') as sid, (select x->>'id' from jsonb_array_elements((:'ds'::jsonb)->0->'items') x
  where x->'card'->>'id' = '11111111-0000-0000-0000-000000000002') as item2 \gset
set role service_role;
set role authenticated; select set_config('request.jwt.claim.sub', 'ffffffff-0000-0000-0000-000000000006', false);
select pg_temp.ok('21 a stranger can''t release a take', release_stack_item(:'item2')->>'error' = 'not_found');
set role service_role;
set role authenticated; select set_config('request.jwt.claim.sub', 'bbbbbbbb-0000-0000-0000-000000000002', false);
select release_stack_item(:'item2')->>'ok' as r22 \gset
select pg_temp.ok('22 the buyer lets card 2 go: back on sale, seller told', :'r22' = 'true'
  and (select listing_status = 'active' from inventory where id = '11111111-0000-0000-0000-000000000002'));
set role service_role;
select pg_temp.ok('23 notices: takes and the release go to the seller', (select count(*) from stack_notices where stack_id = :'sid' and to_whom = 'dealer' and kind = 'take') = 2
  and exists (select 1 from stack_notices where stack_id = :'sid' and kind = 'released' and to_whom = 'dealer'));
set role authenticated; select set_config('request.jwt.claim.sub', 'bbbbbbbb-0000-0000-0000-000000000002', false);
select pg_temp.ok('24 taken again into the same stack', (take_listing('11111111-0000-0000-0000-000000000002', 'Bo', 'bo@example.test')->>'stack_id') = :'sid');
-- ── Invoice ──
select pg_temp.ok('25 a bad address is refused', request_stack_invoice(:'sid', '{"name":"Bo","line1":"1 Main"}')->>'error' = 'bad_address');
select pg_temp.ok('26 send me my total, with the address', request_stack_invoice(:'sid',
  '{"name":"Bo B","line1":"1 Main St","city":"Sacramento","state":"ca","postal":"95814"}')->'stack'->'ship_to'->>'state' = 'CA');
set role service_role;
select pg_temp.ok('27 the seller is told the buyer asked', exists (select 1 from stack_notices where stack_id = :'sid' and kind = 'invoice_requested' and to_whom = 'dealer'));
set role authenticated; select set_config('request.jwt.claim.sub', 'bbbbbbbb-0000-0000-0000-000000000002', false);
select pg_temp.ok('28 the buyer can''t send the invoice', send_stack_invoice(:'sid')->>'error' = 'not_found');
set role service_role;
set role authenticated; select set_config('request.jwt.claim.sub', 'aaaaaaaa-0000-0000-0000-000000000001', false);
select pg_temp.ok('29 bad shipping refused', send_stack_invoice(:'sid', -5)->>'error' = 'bad_shipping');
select send_stack_invoice(:'sid') as inv \gset
select pg_temp.ok('30 invoice: $55 + $5 shipping, 3% fee noted, pay within 24h', (:'inv'::jsonb)->>'total_cents' = '6000'
  and (:'inv'::jsonb)->>'payment_fee_cents' = '180' and (:'inv'::jsonb)->>'card_count' = '2'
  and abs(extract(epoch from ((:'inv'::jsonb)->>'pay_by')::timestamptz - (now() + interval '24 hours'))) < 120);
select (:'inv'::jsonb)->>'order_id' as oid \gset
select pg_temp.ok('31 sending twice: not_open with the order', send_stack_invoice(:'sid')->>'order_id' = :'oid');
select pg_temp.ok('32 the dealer''s order list shows it as an X stack', exists (select 1 from jsonb_array_elements(dealer_orders()) o
  where o->>'id' = :'oid' and o->>'source' = 'x_stack' and o->>'status' = 'awaiting_payment' and o->>'buyer_x_handle' = 'Bo_Buys'
    and o->'event'->>'slug' = 'thfstack26' and o->'ship_to'->>'postal' = '95814'));
set role service_role;
select pg_temp.ok('33 one stack reservation; the takes converted', (select reason = 'stack' and cardinality(listing_ids) = 2 and status = 'active'
    from listing_reservations where id = (select reservation_id from orders where id = :'oid'))
  and (select count(*) from listing_reservations where reason = 'take' and buyer_id = 'bbbbbbbb-0000-0000-0000-000000000002' and dealer_id = 'aaaaaaaa-0000-0000-0000-000000000001' and status = 'converted') = 2
  and exists (select 1 from order_events where order_id = :'oid' and kind = 'confirmed' and to_whom = 'buyer'));
select pg_temp.ok('34 nothing is sold yet (no ledger, cards reserved)', (select count(*) from show_floor_transactions) = 0
  and (select bool_and(status <> 'Sold' and listing_status = 'reserved') from inventory where id in ('11111111-0000-0000-0000-000000000001','11111111-0000-0000-0000-000000000002')));
set role authenticated; select set_config('request.jwt.claim.sub', 'bbbbbbbb-0000-0000-0000-000000000002', false);
select pg_temp.ok('35 the buyer''s order shows how to pay (only on their invoice)', exists (select 1 from jsonb_array_elements(my_orders()) o
  where o->>'id' = :'oid' and o->'payment'->'methods'->0->>'value' = 'secret-pay@example.com'));
select pg_temp.ok('36 an invoiced take can''t be released', release_stack_item(:'item2')->>'error' = 'not_open');
set role service_role;
set role anon;
select pg_temp.ok('37 public pages never carry payment handles', position('secret-pay' in coalesce(get_stack_event('thfstack26')::text, '') || listing_take_state(array['11111111-0000-0000-0000-000000000001']::uuid[])::text) = 0);
set role service_role;
-- ── Paid ──
set role authenticated; select set_config('request.jwt.claim.sub', 'aaaaaaaa-0000-0000-0000-000000000001', false);
select mark_order_paid(:'oid', 'PayPal')->>'status' as p38 \gset
select pg_temp.ok('38 marked paid: both cards sold on CardShow', :'p38' = 'paid'
  and (select bool_and(status = 'Sold' and sold_channel = 'cardshow') from inventory where id in ('11111111-0000-0000-0000-000000000001','11111111-0000-0000-0000-000000000002'))
  and (select sum(sold_price) from inventory where id in ('11111111-0000-0000-0000-000000000001','11111111-0000-0000-0000-000000000002')) = 55);
set role service_role;
set role authenticated; select set_config('request.jwt.claim.sub', 'bbbbbbbb-0000-0000-0000-000000000002', false);
select pg_temp.ok('39 the buyer''s stack shows the order as paid', exists (select 1 from jsonb_array_elements(my_stacks()) s where s->>'id' = :'sid' and s->'order'->>'status' = 'paid'));
set role service_role;
-- ── Sold at the table while taken ──
update inventory set status = 'Sold' where id = '22222222-0000-0000-0000-000000000001';
set role service_role;
select pg_temp.ok('40 sweep: the take comes off, the empty stack closes, the buyer is told', expire_stacks() = 1);
set role service_role;
select pg_temp.ok('41 …released as sold elsewhere', (select status = 'released' and end_reason = 'sold_elsewhere' from stack_items where listing_id = '22222222-0000-0000-0000-000000000001')
  and (select status = 'cancelled' from stacks where dealer_id = 'cccccccc-0000-0000-0000-000000000003')
  and exists (select 1 from stack_notices n join stacks s on s.id = n.stack_id where s.dealer_id = 'cccccccc-0000-0000-0000-000000000003' and n.kind = 'ended' and n.to_whom = 'buyer'));
set role service_role;
select pg_temp.ok('42 emails due carry the address to write to', exists (select 1 from jsonb_array_elements(stack_notices_due(200)) n
  where n->>'kind' = 'invoice_requested' and n->>'email' = 'a@example.test'));
set role service_role;
set role authenticated; select set_config('request.jwt.claim.sub', 'bbbbbbbb-0000-0000-0000-000000000002', false);
select pg_temp.ok('43 the job-only functions are refused to users', pg_temp.raises($$select expire_stacks()$$) like '%permission denied%'
  and pg_temp.raises($$select stack_notices_due(5)$$) like '%permission denied%');
set role service_role;
-- ── Sale over ──
update stack_events set ends_at = now() - interval '1 minute', starts_at = now() - interval '2 hours' where slug = 'thfstack26';
set role authenticated; select set_config('request.jwt.claim.sub', 'ffffffff-0000-0000-0000-000000000006', false);
select pg_temp.ok('44 after the sale ends: no more takes', take_listing('22222222-0000-0000-0000-000000000002', 'Fran', 'fran@example.test')->>'error' = 'not_in_live_sale');
select pg_temp.ok('45 …and Hold works again', place_hold('22222222-0000-0000-0000-000000000002', 'Fran', 'fran@example.test')->>'ok' = 'true');
set role service_role;
-- ── Seller rules: takes don't beat offers ──
update stack_events set ends_at = now() + interval '1 day' where slug = 'thfstack26';
update seller_house_rules set takes_beat_offers = false where seller_id = 'cccccccc-0000-0000-0000-000000000003';
insert into inventory (id, seller_id, card_title, player, price, status, item_type) values
  ('22222222-0000-0000-0000-000000000003', 'cccccccc-0000-0000-0000-000000000003', 'C Card Three', 'Cee', 20, 'Available', 'sealed');
set role authenticated; select set_config('request.jwt.claim.sub','cccccccc-0000-0000-0000-000000000003', false);
select publish_listings(array['22222222-0000-0000-0000-000000000003']::uuid[]) is not null as p \gset
set role service_role;
insert into stack_event_listings (event_id, inventory_id) select id, '22222222-0000-0000-0000-000000000003' from stack_events where slug = 'thfstack26';
-- (the offer was made before the sale went live again)
update stack_events set starts_at = now() + interval '1 hour' where slug = 'thfstack26';
set role authenticated; select set_config('request.jwt.claim.sub', 'ffffffff-0000-0000-0000-000000000006', false);
select make_offer('22222222-0000-0000-0000-000000000003', 1500, 'Fran', 'fran@example.test', null) is not null as o \gset
set role service_role;
update stack_events set starts_at = now() - interval '1 hour' where slug = 'thfstack26';
set role authenticated; select set_config('request.jwt.claim.sub', 'bbbbbbbb-0000-0000-0000-000000000002', false);
select pg_temp.ok('46 takes_beat_offers off: an open offer blocks the take', take_listing('22222222-0000-0000-0000-000000000003', 'Bo', 'bo@example.test')->>'error' = 'offer_pending');
set role service_role;
select pg_temp.ok('47 check query returns 9', (select count(*) = 9 from pg_proc where proname in ('take_listing','release_stack_item','request_stack_invoice',
  'send_stack_invoice','my_stacks','dealer_stacks','listing_take_state','expire_stacks','stack_notices_due')));
