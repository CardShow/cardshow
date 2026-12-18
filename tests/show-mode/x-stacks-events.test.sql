-- X stack sales Phase 2 (20261229120000_x_stacks_events.sql) + X handles (20261230120000_x_stacks_handles.sql). Run with x-stacks-events.test.sh.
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

set session authorization authenticator;
-- ── Creating events ──
set role authenticated; select set_config('request.jwt.claim.sub', 'aaaaaaaa-0000-0000-0000-000000000001', false);
select pg_temp.ok('01 a seller cannot create an event', stack_event_save('{"name":"Mine","hashtags":["mine"],"starts_at":"2030-01-01T00:00:00Z","ends_at":"2030-01-02T00:00:00Z"}')->>'error' = 'not_allowed');
reset role;
set role authenticated; select set_config('request.jwt.claim.sub', 'dddddddd-0000-0000-0000-000000000004', false);
select stack_event_save(jsonb_build_object('name', 'THF Stack 26', 'hashtags', '#THFstack26, #THFstacks', 'host_handle', '@chuy',
  'starts_at', now() - interval '1 hour', 'ends_at', now() + interval '2 days', 'raffle_note', 'Raffle run by the host on X.',
  'default_rules', '{"claim_word":"sold","pay_within_hours":48}'::jsonb, 'status', 'live')) as ev \gset
select pg_temp.ok('02 platform owner creates; slug from the hashtag, tags lowercase', (:'ev'::jsonb)->'event'->>'slug' = 'thfstack26'
  and (:'ev'::jsonb)->'event'->'hashtags' @> '["thfstack26","thfstacks"]' and (:'ev'::jsonb)->'event'->>'phase' = 'live'
  and (:'ev'::jsonb)->'event'->'host'->>'handle' = 'chuy');
select pg_temp.ok('03 bad times refused', stack_event_save('{"name":"Xx","hashtags":["abc"],"starts_at":"2030-01-02T00:00:00Z","ends_at":"2030-01-01T00:00:00Z"}')->>'field' = 'ends_at');
select pg_temp.ok('04 bad hashtag refused', stack_event_save('{"name":"Xx","hashtags":["a b!"],"starts_at":"2030-01-01T00:00:00Z","ends_at":"2030-01-02T00:00:00Z"}')->>'field' = 'hashtags');
select pg_temp.ok('05 unknown rule key refused', stack_event_save('{"name":"Xx","hashtags":["xyz"],"default_rules":{"paypal":"me"},"starts_at":"2030-01-01T00:00:00Z","ends_at":"2030-01-02T00:00:00Z"}')->>'field' = 'default_rules');
select pg_temp.ok('06 same hashtag in an overlapping window refused', stack_event_save(jsonb_build_object('name','Other','hashtags','thfstack26',
  'starts_at', now(), 'ends_at', now() + interval '1 day'))->>'error' = 'hashtag_overlap');
select pg_temp.ok('07 same hashtag a month later is fine', stack_event_save(jsonb_build_object('name','THF later','hashtags','thfstack26',
  'starts_at', now() + interval '30 days', 'ends_at', now() + interval '31 days', 'status', 'live'))->'event'->>'slug' = 'thfstack26-2');
select pg_temp.ok('08 taken slug refused', stack_event_save('{"name":"Xx","slug":"thfstack26","hashtags":["qqq"],"starts_at":"2030-01-01T00:00:00Z","ends_at":"2030-01-02T00:00:00Z"}')->>'error' = 'slug_taken');
select stack_event_save('{"name":"Draft sale","slug":"draft-sale","hashtags":["draftsale"],"starts_at":"2030-01-01T00:00:00Z","ends_at":"2030-01-02T00:00:00Z"}') as dr \gset
select pg_temp.ok('09 new events start as drafts', (:'dr'::jsonb)->'event'->>'status' = 'draft');
select pg_temp.ok('10 owner lists every event', jsonb_array_length(list_stack_events()->'events') = 3);
reset role;
-- host edits own event (name) but cannot change host
set role authenticated; select set_config('request.jwt.claim.sub', 'eeeeeeee-0000-0000-0000-000000000005', false);
select pg_temp.ok('11 host edits the name', stack_event_save(jsonb_build_object('id', (:'ev'::jsonb)->'event'->>'id', 'name', 'THF Stack Sale 26'))->'event'->>'name' = 'THF Stack Sale 26');
select pg_temp.ok('12 host cannot change the host (ignored)', stack_event_save(jsonb_build_object('id', (:'ev'::jsonb)->'event'->>'id', 'host_handle', 'dealer_a'))->'event'->'host'->>'handle' = 'chuy');
select pg_temp.ok('13 host lists only their events', jsonb_array_length(list_stack_events()->'events') = 1);
reset role;
set role authenticated; select set_config('request.jwt.claim.sub', 'cccccccc-0000-0000-0000-000000000003', false);
select pg_temp.ok('14 another seller cannot edit it', stack_event_save(jsonb_build_object('id', (:'ev'::jsonb)->'event'->>'id', 'name', 'Hijack'))->>'error' = 'not_allowed');
reset role;

-- ── Joining ──
set role authenticated; select set_config('request.jwt.claim.sub', 'bbbbbbbb-0000-0000-0000-000000000002', false);
select pg_temp.ok('15 no X account: x_not_connected', stack_event_join('thfstack26')->>'error' = 'x_not_connected');
reset role;
set role authenticated; select set_config('request.jwt.claim.sub', 'cccccccc-0000-0000-0000-000000000003', false);
select pg_temp.ok('16 no rules: rules_needed with the suggested rules', stack_event_join('#THFstack26')->>'error' = 'rules_needed'
  and stack_event_join('thfstack26')->'default_rules'->>'claim_word' = 'sold');
select pg_temp.ok('17 joining with the event''s rules saves them', stack_event_join('thfstack26', true)->>'ok' = 'true');
select pg_temp.ok('18 the saved rules came from the event', (my_house_rules()->'rules'->>'claim_word') = 'sold');
select pg_temp.ok('19 drafts cannot be joined', stack_event_join('draft-sale')->>'error' = 'not_found');
select pg_temp.ok('20 my events: joined + open', (select count(*) = 2 from jsonb_array_elements(my_stack_events()->'events') x)
  and exists (select 1 from jsonb_array_elements(my_stack_events()->'events') x where x->>'slug' = 'thfstack26' and x->>'my_status' = 'joined'));
reset role;
set role authenticated; select set_config('request.jwt.claim.sub', 'aaaaaaaa-0000-0000-0000-000000000001', false);
select pg_temp.ok('21 dealer A joins with own rules', stack_event_join('thfstack26')->>'ok' = 'true');
select pg_temp.ok('22 add own listed cards; draft and other dealer''s card skipped', (select r->>'added' = '2'
    and jsonb_array_length(r->'skipped') = 2 from (select stack_event_add_listings('thfstack26',
    array['11111111-0000-0000-0000-000000000001','11111111-0000-0000-0000-000000000002','11111111-0000-0000-0000-000000000003','22222222-0000-0000-0000-000000000001']::uuid[]) r) x));
select pg_temp.ok('23 adding again adds nothing', stack_event_add_listings('thfstack26', array['11111111-0000-0000-0000-000000000001']::uuid[])->>'added' = '0');
select pg_temp.ok('24 not joined: cannot add to another event', stack_event_add_listings('thfstack26-2', array['11111111-0000-0000-0000-000000000001']::uuid[])->>'error' = 'not_joined');
reset role;
set role authenticated; select set_config('request.jwt.claim.sub', 'cccccccc-0000-0000-0000-000000000003', false);
select pg_temp.ok('25 dealer C adds their card', stack_event_add_listings('thfstack26', array['22222222-0000-0000-0000-000000000001']::uuid[])->>'added' = '1');
reset role;

-- ── Public hub ──
set role anon; select set_config('request.jwt.claim.sub', '', false);
select get_stack_event('thfstack26') as pub \gset
select pg_temp.ok('26 public event: phase, cards, sellers with counts', (:'pub'::jsonb)->>'phase' = 'live' and ((:'pub'::jsonb)->>'cards')::int = 3
  and jsonb_array_length((:'pub'::jsonb)->'sellers') = 2
  and ((:'pub'::jsonb)->'sellers'->0->>'handle') = 'dealer_a' and ((:'pub'::jsonb)->'sellers'->0->>'cards')::int = 2);
select pg_temp.ok('27 no payment handles on the public page', position('secret-pay' in :'pub') = 0
  and (:'pub'::jsonb)->'sellers'->0->'payment_kinds' = '["paypal"]');
select pg_temp.ok('28 found by hashtag too', get_stack_event('#THFstacks')->>'slug' = 'thfstack26');
select pg_temp.ok('29 drafts are hidden', get_stack_event('draft-sale')->>'error' = 'not_found');
select pg_temp.ok('30 search: event filter', (search_listings('{"event":"thfstack26"}')->>'total')::int = 3
  and (search_listings('{"event":"nope"}')->>'total')::int = 0);
select pg_temp.ok('31 search: event + dealer', (search_listings('{"event":"thfstack26","dealer":"dealer_c"}')->>'total')::int = 1);
select pg_temp.ok('32 search: numbered and auto', (search_listings('{"event":"thfstack26","numbered":true}')->>'total')::int = 1
  and (search_listings('{"event":"thfstack26","auto":true}')->'results'->0->>'title') ~ 'Wemby');
select pg_temp.ok('33 search without event unchanged', (search_listings('{}')->>'total')::int = 3);
select pg_temp.ok('34 storefront chip', dealer_stack_events('DEALER_A')->0->>'slug' = 'thfstack26' and (dealer_stack_events('dealer_a')->0->>'cards')::int = 2
  and dealer_stack_events('dealer_b') = '[]'::jsonb);
select pg_temp.ok('35 the public can''t call seller functions', (select count(*) = 0 from (select 1) z
  where has_function_privilege('anon', 'stack_event_join(text,boolean)', 'execute') or has_function_privilege('anon', 'stack_event_save(jsonb)', 'execute')));
reset role;

-- ── Leaving, ending ──
set role authenticated; select set_config('request.jwt.claim.sub', 'aaaaaaaa-0000-0000-0000-000000000001', false);
select stack_event_leave('thfstack26') as lv \gset
select pg_temp.ok('36 leaving removes my cards from the sale', (:'lv'::jsonb)->>'cards_removed' = '2');
reset role; reset session authorization;
select pg_temp.ok('37 cards stay listed after leaving', (select count(*) = 2 from inventory where seller_id = 'aaaaaaaa-0000-0000-0000-000000000001' and listing_status = 'active'));
set session authorization authenticator;
set role anon;
select pg_temp.ok('38 hub: dealer A gone, card count 1', jsonb_array_length(get_stack_event('thfstack26')->'sellers') = 1
  and (get_stack_event('thfstack26')->>'cards')::int = 1 and dealer_stack_events('dealer_a') = '[]'::jsonb);
reset role;
set role authenticated; select set_config('request.jwt.claim.sub', 'dddddddd-0000-0000-0000-000000000004', false);
select pg_temp.ok('39 owner ends the event', stack_event_save(jsonb_build_object('id', (:'ev'::jsonb)->'event'->>'id', 'status', 'ended'))->'event'->>'phase' = 'ended');
reset role;
set role authenticated; select set_config('request.jwt.claim.sub', 'aaaaaaaa-0000-0000-0000-000000000001', false);
select pg_temp.ok('40 an ended event cannot be joined', stack_event_join('thfstack26')->>'error' = 'ended');
reset role;
set role anon;
select pg_temp.ok('41 ended events stay public', get_stack_event('thfstack26')->>'phase' = 'ended');
reset role; reset session authorization;
select pg_temp.ok('42 check query returns 9', (select count(*) = 9 from pg_proc where proname in ('stack_event_save', 'list_stack_events', 'stack_event_join',
  'stack_event_leave', 'stack_event_add_listings', 'stack_event_remove_listings', 'get_stack_event', 'my_stack_events', 'dealer_stack_events')));

-- ── X handles on public pages (20261230120000) ──
set session authorization authenticator;
set role anon;
select pg_temp.ok('43 public X accounts by handle: linked sellers only', get_seller_x_accounts(array['dealer_a','dealer_b','dealer_c','nobody'])->'dealer_a'->>'handle' = 'dealer_a_x'
  and get_seller_x_accounts(array['dealer_a','dealer_b','dealer_c','nobody'])->'dealer_c'->>'url' = 'https://x.com/dealer_c_x'
  and not (get_seller_x_accounts(array['dealer_b','nobody']) ? 'dealer_b'));
select pg_temp.ok('44 message link uses the X user id', get_seller_x_accounts(array['dealer_a'])->'dealer_a'->>'dm_url' = 'https://x.com/messages/compose?recipient_id=101');
select pg_temp.ok('45 sale page dealers carry their X handle', get_stack_event('thfstack26')->'sellers'->0->'x'->>'handle' = 'dealer_c_x');
select pg_temp.ok('46 the helper is not public', not has_function_privilege('anon', '_xs_seller_x(uuid)', 'execute'));
reset role; reset session authorization;
update dealer_social_accounts set revoked_at = now() where seller_id = 'cccccccc-0000-0000-0000-000000000003';
set session authorization authenticator;
set role anon;
select pg_temp.ok('47 a disconnected X account is no longer shown', get_seller_x_accounts(array['dealer_c']) = '{}'::jsonb
  and coalesce(get_stack_event('thfstack26')->'sellers'->0->'x', 'null'::jsonb) = 'null'::jsonb);
reset role; reset session authorization;
