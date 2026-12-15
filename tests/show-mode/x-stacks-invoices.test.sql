-- X stack sales Phase 5 (20270103120000_x_stacks_invoices.sql): paying, shipping, record, host view. Run with x-stacks-invoices.test.sh.
-- Setup copied from x-stacks-take.test.sql. Prints PASS or FAIL per check. Synthetic data only.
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
reset role; reset session authorization;
\i ../../supabase/migrations/20270103120000_x_stacks_invoices.sql
\i ../../supabase/migrations/20270103120000_x_stacks_invoices.sql
grant execute on function pg_temp.ok(text, boolean) to anon, authenticated, service_role;
update auth.users set email = 'c@example.test' where id = 'cccccccc-0000-0000-0000-000000000003';
set session authorization authenticator;

-- ── Takes ──
set role authenticated; select set_config('request.jwt.claim.sub', 'bbbbbbbb-0000-0000-0000-000000000002', false);
select take_listing('11111111-0000-0000-0000-000000000001', 'Bo', 'bo@example.test', 'Bo_Buys')->>'ok' as t1 \gset
select take_listing('11111111-0000-0000-0000-000000000002', 'Bo', 'bo@example.test')->>'ok' as t2 \gset
set role service_role;
select pg_temp.ok('01 each take queues a take confirmation for the buyer and a take email for the seller',
  :'t1' = 'true' and :'t2' = 'true'
  and (select count(*) from stack_notices where kind = 'take_confirmed' and to_whom = 'buyer') = 2
  and (select count(*) from stack_notices where kind = 'take' and to_whom = 'dealer') = 2);
select stack_notices_due(100, null) as due \gset
select pg_temp.ok('02 the email job gets each notice''s time and the buyer''s email',
  exists (select 1 from jsonb_array_elements(:'due'::jsonb) n where n->>'kind' = 'take_confirmed' and n->>'email' = 'b@example.test' and n ? 'notice_at'));
reset role; reset session authorization;
insert into seller_house_rules (seller_id) values ('cccccccc-0000-0000-0000-000000000003') on conflict do nothing;
update seller_house_rules set shipping_rules = '[{"name":"PWE","max_cards":5,"cents":150},{"name":"BMWT","max_cards":null,"cents":550}]', free_over_cents = null
 where seller_id = 'cccccccc-0000-0000-0000-000000000003';
select pg_temp.ok('03 shipping tier changes at card 6 (PWE $1.50 up to 5, then BMWT $5.50)',
  _stack_shipping_cents('cccccccc-0000-0000-0000-000000000003', 5, 2500) = 150 and _stack_shipping_cents('cccccccc-0000-0000-0000-000000000003', 6, 3000) = 550);
set session authorization authenticator;

-- ── Invoice ──
set role authenticated; select set_config('request.jwt.claim.sub', 'aaaaaaaa-0000-0000-0000-000000000001', false);
select (dealer_stacks()->0->>'id') as sa \gset
select send_stack_invoice(:'sa') as inv \gset
select pg_temp.ok('04 invoice: $55 + $5 shipping; G&S fee 3% of $60 = $1.80', (:'inv'::jsonb)->>'total_cents' = '6000'
  and (:'inv'::jsonb)->>'payment_fee_cents' = '180');
select (:'inv'::jsonb)->>'order_id' as oa \gset
select pg_temp.ok('05 stage invoiced; the seller''s view has no payment handles', dealer_stacks()->0->>'stage' = 'invoiced'
  and dealer_orders()::text not like '%secret-pay%' and dealer_stacks()::text not like '%secret-pay%');
set role service_role;
set role authenticated; select set_config('request.jwt.claim.sub', 'bbbbbbbb-0000-0000-0000-000000000002', false);
select pg_temp.ok('06 the buyer''s invoice shows the seller''s payment handles', my_orders()::text like '%secret-pay@example.com%');
select pg_temp.ok('07 "I paid" needs ff or gs', order_buyer_paid(:'oa', 'cash')->>'error' = 'bad_how');
select order_buyer_paid(:'oa', 'gs', 'PayPal') as bp \gset
select pg_temp.ok('08 Goods & Services: $60 + $1.80 = $61.80', (:'bp'::jsonb)->>'amount_cents' = '6180');
select order_buyer_paid(:'oa', 'ff', 'PayPal') as bp2 \gset
select pg_temp.ok('09 changing to Friends & Family: $60', (:'bp2'::jsonb)->>'amount_cents' = '6000'
  and my_orders()->0->>'buyer_paid_how' = 'ff');
set role service_role;
select pg_temp.ok('10 the seller is emailed once when the buyer says they paid',
  (select count(*) from order_events where order_id = :'oa' and kind = 'buyer_paid' and to_whom = 'dealer') = 1);
set role authenticated; select set_config('request.jwt.claim.sub', 'ffffffff-0000-0000-0000-000000000006', false);
select pg_temp.ok('11 a stranger can''t say they paid', order_buyer_paid(:'oa', 'ff')->>'error' = 'not_found');
set role service_role;

-- ── Overdue and release (F's stack from C) ──
set role authenticated; select set_config('request.jwt.claim.sub', 'ffffffff-0000-0000-0000-000000000006', false);
select take_listing('22222222-0000-0000-0000-000000000001', 'Fran', 'fran@example.test')->>'ok' as tf \gset
set role service_role;
set role authenticated; select set_config('request.jwt.claim.sub', 'cccccccc-0000-0000-0000-000000000003', false);
select (dealer_stacks()->0->>'id') as sc \gset
select send_stack_invoice(:'sc')->>'order_id' as oc \gset
set role service_role;
reset role; reset session authorization;
update orders set pay_by = now() - interval '2 hours' where id in (:'oa', :'oc');
set session authorization authenticator;
set role service_role;
select expire_orders() as ex \gset
select expire_listing_reservations() as er \gset
select pg_temp.ok('12 an overdue stack invoice is not cancelled on its own (cards still held)',
  (select status from orders where id = :'oc') = 'awaiting_payment'
  and (select listing_status from inventory where id = '22222222-0000-0000-0000-000000000001') = 'reserved'
  and (select lr.status from listing_reservations lr join orders o on o.reservation_id = lr.id where o.id = :'oc') = 'active');
set role authenticated; select set_config('request.jwt.claim.sub', 'cccccccc-0000-0000-0000-000000000003', false);
select pg_temp.ok('13 the seller sees it overdue', (dealer_stacks()->0->'order'->>'overdue') = 'true' and dealer_stacks()->0->>'stage' = 'invoiced');
select dealer_cancel_order(:'oc', 'not_paid') as rel \gset
select pg_temp.ok('14 the seller releases the cards: back on sale, stage cancelled', (:'rel'::jsonb)->>'ok' = 'true'
  and (select listing_status from inventory where id = '22222222-0000-0000-0000-000000000001') = 'active'
  and dealer_stacks()->0->>'stage' = 'cancelled');
set role service_role;
select pg_temp.ok('15 the buyer gets the release notice', exists (select 1 from order_events where order_id = :'oc' and kind = 'cancelled' and to_whom = 'buyer'));
reset role; reset session authorization;
set session authorization authenticator;

-- ── Paid, shipped, delivered ──
set role authenticated; select set_config('request.jwt.claim.sub', 'aaaaaaaa-0000-0000-0000-000000000001', false);
select mark_order_paid(:'oa', 'PayPal')->>'status' as mp \gset
select pg_temp.ok('16 marked paid: cards sold, stage paid', :'mp' = 'paid' and dealer_stacks()->0->>'stage' = 'paid'
  and (select count(*) from inventory where id in ('11111111-0000-0000-0000-000000000001','11111111-0000-0000-0000-000000000002') and status = 'Sold') = 2);
select pg_temp.ok('17 shipping needs a tracking number', ship_order(:'oa', 'USPS', '')->>'error' = 'missing_tracking');
select ship_order(:'oa', 'USPS', '9400111899223')->>'status' as sh \gset
select pg_temp.ok('18 shipped with tracking: stage shipped', :'sh' = 'shipped' and dealer_stacks()->0->>'stage' = 'shipped');
select pg_temp.ok('19 envelope photo: a path outside the seller''s ship folder is refused',
  set_order_ship_photo(:'oa', 'bbbbbbbb-0000-0000-0000-000000000002/ship/' || :'oa' || '/e.jpg')->>'error' = 'bad_path');
select pg_temp.ok('20 envelope photo: not uploaded yet is refused',
  set_order_ship_photo(:'oa', 'aaaaaaaa-0000-0000-0000-000000000001/ship/' || :'oa' || '/envelope.jpg')->>'error' = 'photo_missing');
set role service_role;
reset role; reset session authorization;
insert into storage.objects (bucket_id, name) values ('card-captures', 'aaaaaaaa-0000-0000-0000-000000000001/ship/' || :'oa' || '/envelope.jpg');
set session authorization authenticator;
set role authenticated; select set_config('request.jwt.claim.sub', 'aaaaaaaa-0000-0000-0000-000000000001', false);
select pg_temp.ok('21 envelope photo saved', set_order_ship_photo(:'oa', 'aaaaaaaa-0000-0000-0000-000000000001/ship/' || :'oa' || '/envelope.jpg')->>'ok' = 'true');
set role service_role;
select pg_temp.ok('22 the photo path goes to that order''s buyer only',
  order_ship_photo_service(:'oa', 'bbbbbbbb-0000-0000-0000-000000000002') like '%/envelope.jpg'
  and order_ship_photo_service(:'oa', 'ffffffff-0000-0000-0000-000000000006') is null);
set role authenticated; select set_config('request.jwt.claim.sub', 'bbbbbbbb-0000-0000-0000-000000000002', false);
select pg_temp.ok('23 the buyer sees there is a photo, not where it is', my_orders()->0->>'has_ship_photo' = 'true'
  and my_orders()::text not like '%/ship/%' and my_orders()->0->>'tracking_number' = '9400111899223');
select pg_temp.ok('24 signed-in users can''t read the photo path directly',
  pg_temp.raises($$select order_ship_photo_service('00000000-0000-0000-0000-000000000000', auth.uid())$$) like '%permission denied%');
select order_received(:'oa')->>'status' as got \gset
select pg_temp.ok('25 Got it: stage delivered', :'got' = 'completed' and (select s->>'stage' from jsonb_array_elements(my_stacks()) s where s->'dealer'->>'handle' = 'dealer_a') = 'delivered');
set role service_role;

-- ── Seller record ──
set role anon; select set_config('request.jwt.claim.sub', '', false);
select pg_temp.ok('26 no record shown under 5 shipped stacks', get_seller_stack_records(array['dealer_a']) = '{}'::jsonb);
set role service_role;
reset role; reset session authorization;
insert into orders (buyer_id, dealer_id, listing_ids, fulfillment, subtotal_cents, shipping_cents, status, buyer_name, buyer_contact,
                    confirm_by, confirmed_at, paid_at, shipped_at, tracking_number, source)
select 'ffffffff-0000-0000-0000-000000000006', 'aaaaaaaa-0000-0000-0000-000000000001', array['11111111-0000-0000-0000-000000000003']::uuid[],
       'ship', 500, 100, 'shipped', 'Fran', 'f', now(), now() - interval '10 days', now() - interval '10 days', now() - interval '10 days' + make_interval(days => g),
       case when g = 4 then null else 'TRACK' || g end, 'x_stack'
  from generate_series(1, 4) g;
set session authorization authenticator;
set role anon;
select get_seller_stack_records(array['dealer_a','dealer_c']) as rec \gset
select pg_temp.ok('27 at 5 shipped stacks the record shows: 4 of 5 tracked, usual 2 days', (:'rec'::jsonb)->'dealer_a'->>'shipped' = '5'
  and (:'rec'::jsonb)->'dealer_a'->>'tracked' = '4' and (:'rec'::jsonb)->'dealer_a'->>'usual_days' = '2'
  and not ((:'rec'::jsonb) ? 'dealer_c'));
set role service_role;

-- ── Host view ──
reset role; reset session authorization;
update stack_events set host_seller_id = 'eeeeeeee-0000-0000-0000-000000000005' where slug = 'thfstack26';
set session authorization authenticator;
set role authenticated; select set_config('request.jwt.claim.sub', 'eeeeeeee-0000-0000-0000-000000000005', false);
select stack_event_host_report('thfstack26') as hr \gset
select pg_temp.ok('28 host view: Bo paid $55 for 2 cards; Fran paid nothing', exists (select 1 from jsonb_array_elements((:'hr'::jsonb)->'buyers') b
    where b->>'name' = 'Bo' and b->>'x_handle' = 'Bo_Buys' and b->>'paid_cents' = '5500' and b->>'cards' = '2')
  and exists (select 1 from jsonb_array_elements((:'hr'::jsonb)->'buyers') b where b->>'name' = 'Fran' and b->>'paid_cents' = '0'));
select pg_temp.ok('29 host view: sellers'' takes and paid stacks', exists (select 1 from jsonb_array_elements((:'hr'::jsonb)->'sellers') s
    where s->>'handle' = 'dealer_a' and s->>'takes' = '2' and s->>'paid_stacks' = '1' and s->>'paid_cents' = '5500')
  and (:'hr'::jsonb)->'totals'->>'paid_cents' = '5500');
select pg_temp.ok('30 host view never shows buyer contact or email', (:'hr'::jsonb)::text not like '%@example.test%');
set role service_role;
set role authenticated; select set_config('request.jwt.claim.sub', 'aaaaaaaa-0000-0000-0000-000000000001', false);
select pg_temp.ok('31 a seller who isn''t the host: not_allowed', stack_event_host_report('thfstack26')->>'error' = 'not_allowed');
set role service_role;
set role authenticated; select set_config('request.jwt.claim.sub', 'dddddddd-0000-0000-0000-000000000004', false);
select pg_temp.ok('32 the platform owner can open it', stack_event_host_report('thfstack26') ? 'buyers');
set role service_role;
set role anon;
select pg_temp.ok('33 signed out: no host view', pg_temp.raises($$select stack_event_host_report('thfstack26')$$) like '%permission denied%');
set role service_role;

-- ── Past the overdue days ──
reset role; reset session authorization;
set role authenticated; select set_config('request.jwt.claim.sub', 'bbbbbbbb-0000-0000-0000-000000000002', false);
select take_listing('22222222-0000-0000-0000-000000000002', 'Bo', 'bo@example.test')->>'ok' as t9 \gset
reset role;
select set_config('request.jwt.claim.sub', 'cccccccc-0000-0000-0000-000000000003', false);
set role authenticated;
select send_stack_invoice((select (s->>'id')::uuid from jsonb_array_elements(dealer_stacks()) s where s->>'status' = 'open' limit 1))->>'order_id' as o9 \gset
reset role;
update orders set pay_by = now() - interval '8 days' where id = :'o9';
set role service_role;
select expire_orders() as ex2 \gset
select pg_temp.ok('34 past pay-by + 7 days it ends on its own and the cards go back on sale',
  (select status from orders where id = :'o9') = 'expired'
  and (select listing_status from inventory where id = '22222222-0000-0000-0000-000000000002') = 'active');
reset role;
select pg_temp.ok('35 check query returns 6', (select count(*) from pg_proc where proname in ('order_buyer_paid','set_order_ship_photo','order_ship_photo_service',
  'get_seller_stack_records','stack_event_host_report','_stack_stage')) = 6);
