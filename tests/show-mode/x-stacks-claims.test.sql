-- X stack sales: Claimed on X (20270105120000_x_stacks_claims.sql). Run with x-stacks-claims.test.sh.
-- Setup copied from x-stacks-sync.test.sql. Prints PASS or FAIL per check. Synthetic data only.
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
\i ../../supabase/migrations/20270105120000_x_stacks_claims.sql
\i ../../supabase/migrations/20270105120000_x_stacks_claims.sql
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


-- F: a buyer who is also a seller with a verified X account (@fan_f).
insert into sellers (id, handle, display_name, email) values ('ffffffff-0000-0000-0000-000000000006', 'fan_f', 'Fan F', 'f@example.test');
insert into dealer_social_accounts (seller_id, platform, username, x_user_id, verified_at, verify_method) values
  ('ffffffff-0000-0000-0000-000000000006', 'x', 'fan_f', '106', now(), 'oauth');
set session authorization authenticator;

-- ── Recording a claim ──
set role authenticated; select pg_temp.as_user('aaaaaaaa-0000-0000-0000-000000000001');
select stack_claim_on_x(array['11111111-0000-0000-0000-000000000001']::uuid[], '@Bo_Buys') as c1 \gset
set role service_role;
select pg_temp.ok('01 claim for a handle with no account: held, stack waiting for its buyer, claim link',
  (:'c1'::jsonb)->>'ok' = 'true' and (:'c1'::jsonb)->>'buyer_linked' = 'false' and (:'c1'::jsonb)->>'claim_url' ~ '^/k/[a-z0-9]{16}$'
  and (select listing_status = 'reserved' and reserved_by is null from inventory where id = '11111111-0000-0000-0000-000000000001')
  and (select source = 'x_claim' and status = 'held' from stack_items where listing_id = '11111111-0000-0000-0000-000000000001')
  and (select buyer_id is null and buyer_x_handle = 'Bo_Buys' from stacks where id = ((:'c1'::jsonb)->>'stack_id')::uuid)
  and (select reason = 'x_claim' and buyer_id is null from listing_reservations
        where id = (select reservation_id from inventory where id = '11111111-0000-0000-0000-000000000001')));
select (:'c1'::jsonb)->>'stack_id' as s1, substr((:'c1'::jsonb)->>'claim_url', 4) as code \gset
set role authenticated; select pg_temp.as_user('bbbbbbbb-0000-0000-0000-000000000002');
select take_listing('11111111-0000-0000-0000-000000000001', 'Bo', 'bo@example.test')->>'error' as tk1 \gset
select take_listing('11111111-0000-0000-0000-000000000003', 'Bo', 'bo@example.test')->>'ok' as tk3 \gset
set role service_role;
select pg_temp.ok('02 a claimed card can''t be taken on CardShow', :'tk1' = 'taken');
set role authenticated; select pg_temp.as_user('aaaaaaaa-0000-0000-0000-000000000001');
select stack_claim_on_x(array['11111111-0000-0000-0000-000000000002']::uuid[], 'bo_buys') as c2 \gset
select stack_claim_on_x(array['11111111-0000-0000-0000-000000000003']::uuid[], 'someone') as c3 \gset
select stack_claim_on_x(array['22222222-0000-0000-0000-000000000001']::uuid[], 'someone') as c4 \gset
select stack_claim_on_x(array['11111111-0000-0000-0000-000000000004']::uuid[], 'not a handle!') ->>'error' as bad,
       stack_claim_on_x(array['11111111-0000-0000-0000-000000000004']::uuid[], 'dealer_a_x') ->>'error' as own \gset
set role service_role;
select pg_temp.ok('03 the same handle in another case goes into the same stack',
  (:'c2'::jsonb)->>'stack_id' = :'s1' and (select count(*) from stack_items where stack_id = :'s1') = 2);
select pg_temp.ok('04 a card already taken is skipped and says by whom',
  (:'c3'::jsonb)->>'error' = 'nothing_claimed' and (:'c3'::jsonb)->'skipped'->0->>'error' = 'taken'
  and (:'c3'::jsonb)->'skipped'->0->>'by' = 'Bo');
select pg_temp.ok('05 a seller can''t claim another seller''s card', (:'c4'::jsonb)->'skipped'->0->>'error' = 'not_found'
  and (select listing_status from inventory where id = '22222222-0000-0000-0000-000000000001') = 'active');
select pg_temp.ok('06 a bad handle and the seller''s own handle are refused', :'bad' = 'bad_x_handle' and :'own' = 'own_handle');
set role anon;
select pg_temp.ok('07 signed out: no claims', pg_temp.raises('select stack_claim_on_x(array[]::uuid[], ''x'')') <> 'no error');
set role service_role;
select pg_temp.ok('08 no emails to a buyer who has no account, and none to the seller about their own claim',
  not exists (select 1 from stack_notices where stack_id = :'s1'));

-- ── Before the buyer adds it ──
set role authenticated; select pg_temp.as_user('aaaaaaaa-0000-0000-0000-000000000001');
select send_stack_invoice(:'s1', 500) as inv0 \gset
set role authenticated; select pg_temp.as_user('cccccccc-0000-0000-0000-000000000003');
select release_stack_item((select id from stack_items where stack_id = :'s1' limit 1))->>'error' as strel \gset
select pg_temp.raises('select claim_code from stacks') as colerr \gset
set role authenticated; select pg_temp.as_user('bbbbbbbb-0000-0000-0000-000000000002');
select request_stack_invoice(:'s1', null)->>'error' as streq \gset
set role service_role;
select pg_temp.ok('09 no invoice until the buyer adds the stack', (:'inv0'::jsonb)->>'error' = 'buyer_not_linked'
  and (:'inv0'::jsonb)->>'claim_url' = '/k/' || :'code');
select pg_temp.ok('10 nobody else can let a card go or ask for the total on a stack with no buyer',
  :'strel' = 'not_found' and :'streq' = 'not_found');
select pg_temp.ok('11 the claim code can''t be read from the table', :'colerr' ~ 'permission denied');
set role anon;
select stack_claim_preview(:'code') as pv, stack_claim_preview('zzzzzzzzzzzzzzzz')->>'error' as pvbad \gset
set role service_role;
select pg_temp.ok('12 the link shows the cards to anyone with it; a wrong code finds nothing',
  jsonb_array_length((:'pv'::jsonb)->'stack'->'items') = 2 and (:'pv'::jsonb)->'stack'->>'subtotal_cents' = '3000'
  and (:'pv'::jsonb)->'stack'->'dealer'->>'handle' = 'dealer_a' and :'pvbad' = 'not_found');

-- ── The buyer adds it (they already took A Three, so the claimed cards join that stack) ──
set role authenticated; select pg_temp.as_user('aaaaaaaa-0000-0000-0000-000000000001');
select stack_claim_attach(:'code', 'Dealer A', 'a@x')->>'error' as ownatt \gset
set role authenticated; select pg_temp.as_user('bbbbbbbb-0000-0000-0000-000000000002');
select stack_claim_attach(:'code', '', 'bo@example.test')->>'error' as noname \gset
select stack_claim_attach(:'code', 'Bo', 'bo@example.test') as att \gset
select stack_claim_attach(:'code', 'Bo', 'bo@example.test')->>'error' as att2 \gset
select my_stacks() as mine \gset
set role service_role;
select pg_temp.ok('13 the seller can''t add their own stack; a name is needed', :'ownatt' = 'own_stack' and :'noname' = 'missing_name');
select pg_temp.ok('14 added: the claimed cards join the buyer''s stack, held for them',
  (:'att'::jsonb)->>'merged' = 'true'
  and (select count(*) from stack_items where stack_id = ((:'att'::jsonb)->>'stack_id')::uuid and status = 'held') = 3
  and (select status = 'cancelled' and claim_code is null from stacks where id = :'s1')
  and (select bool_and(reserved_by = 'bbbbbbbb-0000-0000-0000-000000000002') from inventory
        where id in ('11111111-0000-0000-0000-000000000001','11111111-0000-0000-0000-000000000002'))
  and (select bool_and(buyer_id = 'bbbbbbbb-0000-0000-0000-000000000002') from listing_reservations
        where id in (select reservation_id from inventory where id in ('11111111-0000-0000-0000-000000000001','11111111-0000-0000-0000-000000000002'))));
select pg_temp.ok('15 the link works once', :'att2' = 'not_found');
select pg_temp.ok('16 the buyer sees one stack of 3 cards',
  jsonb_array_length(:'mine'::jsonb) = 1 and (:'mine'::jsonb)->0->>'held_count' = '3');
select (:'att'::jsonb)->>'stack_id' as sb \gset

-- ── A handle that belongs to a verified X account goes straight to that account ──
set role authenticated; select pg_temp.as_user('aaaaaaaa-0000-0000-0000-000000000001');
select stack_claim_on_x(array['11111111-0000-0000-0000-000000000004']::uuid[], 'FAN_F') as cf \gset
select dealer_stacks() as ds \gset
set role service_role;
select pg_temp.ok('17 a verified X handle: the stack is that account''s at once, no link, no take email',
  (:'cf'::jsonb)->>'buyer_linked' = 'true' and (:'cf'::jsonb)->>'claim_url' is null
  and (select buyer_id = 'ffffffff-0000-0000-0000-000000000006' from stacks where id = ((:'cf'::jsonb)->>'stack_id')::uuid)
  and not exists (select 1 from stack_notices where stack_id = ((:'cf'::jsonb)->>'stack_id')::uuid));
select pg_temp.ok('18 the seller''s list counts X claims and says who''s linked',
  (select (x->>'x_claims')::int = 2 and x->>'buyer_linked' = 'true' from jsonb_array_elements(:'ds'::jsonb) x where x->>'id' = :'sb'));
set role authenticated; select pg_temp.as_user('aaaaaaaa-0000-0000-0000-000000000001');
select send_stack_invoice(:'sb', 500)->>'ok' as inv1 \gset
set role service_role;
select pg_temp.ok('19 once added, the invoice goes out as for any stack', :'inv1' = 'true');

-- ── Letting a claimed card go before the buyer adds it ──
set role authenticated; select pg_temp.as_user('cccccccc-0000-0000-0000-000000000003');
select stack_claim_on_x(array['22222222-0000-0000-0000-000000000001']::uuid[], 'zed') as cz \gset
select release_stack_item((select id from stack_items where stack_id = ((:'cz'::jsonb)->>'stack_id')::uuid limit 1)) as rz \gset
set role service_role;
select pg_temp.ok('20 the seller can let a claimed card go: back on sale, stack closed, no buyer email',
  (:'rz'::jsonb)->>'ok' = 'true'
  and (select listing_status from inventory where id = '22222222-0000-0000-0000-000000000001') = 'active'
  and (select status from stacks where id = ((:'cz'::jsonb)->>'stack_id')::uuid) = 'cancelled'
  and not exists (select 1 from stack_notices where stack_id = ((:'cz'::jsonb)->>'stack_id')::uuid and to_whom = 'buyer'));

-- ── Host view and sale end ──
set role authenticated; select pg_temp.as_user('cccccccc-0000-0000-0000-000000000003');
select stack_claim_on_x(array['22222222-0000-0000-0000-000000000002']::uuid[], 'quinn') as cq \gset
set role authenticated; select pg_temp.as_user('dddddddd-0000-0000-0000-000000000004');
select stack_event_host_report('thfstack26') as hr \gset
set role service_role;
select pg_temp.ok('21 host view: unlinked buyers counted by handle, X claims counted',
  ((:'hr'::jsonb)->'totals'->>'x_claims')::int = 4
  and ((:'hr'::jsonb)->'totals'->>'buyers')::int = 4
  and jsonb_array_length((:'hr'::jsonb)->'buyers') = 4
  and exists (select 1 from jsonb_array_elements((:'hr'::jsonb)->'buyers') b where b->>'x_handle' = 'quinn'));
reset role; reset session authorization;
update stack_events set ends_at = now() - interval '1 minute', grace_hours = 24 where slug = 'thfstack26';
set session authorization authenticator; set role service_role;
select stack_events_end_service() as endr \gset
select pg_temp.ok('22 sale end: the seller gets a reminder for the unlinked stack, the buyer with no account none',
  exists (select 1 from stack_notices where stack_id = ((:'cq'::jsonb)->>'stack_id')::uuid and kind = 'end_reminder' and to_whom = 'dealer')
  and not exists (select 1 from stack_notices where stack_id = ((:'cq'::jsonb)->>'stack_id')::uuid and to_whom = 'buyer'));
reset role; reset session authorization;
update listing_reservations set expires_at = now() - interval '1 minute'
 where id = (select reservation_id from inventory where id = '22222222-0000-0000-0000-000000000002');
set session authorization authenticator; set role service_role;
select expire_listing_reservations() is not null as ex1 \gset
select expire_stacks() as ex2 \gset
select pg_temp.ok('23 after the grace hours an unlinked claim ends like a take: card back on sale, stack closed',
  (select listing_status from inventory where id = '22222222-0000-0000-0000-000000000002') = 'active'
  and (select status from stacks where id = ((:'cq'::jsonb)->>'stack_id')::uuid) = 'cancelled');
select pg_temp.ok('24 check query: 4 functions', (select count(*) from pg_proc where proname in
  ('stack_claim_on_x','stack_claim_preview','stack_claim_attach','_stack_claim_code')) = 4);
