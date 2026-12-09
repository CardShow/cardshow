-- Dealer storefront (20261226120000_dealer_storefront.sql). Run with dealer-storefront.test.sh.
-- Setup copied from csf-events.test.sql. Prints PASS or FAIL per check.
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
\i ../../supabase/migrations/20261226120000_dealer_storefront.sql
grant select, insert, update, delete on storage.objects to authenticated;
create function pg_temp.ok(label text, cond boolean) returns void language plpgsql as $$
begin if coalesce(cond, false) then raise notice 'PASS  %', label; else raise notice 'FAIL  %', label; end if; end $$;

insert into auth.users (id, email) values ('aaaaaaaa-0000-0000-0000-000000000001', 'a@example.test'),
  ('bbbbbbbb-0000-0000-0000-000000000002', 'b@example.test');
insert into sellers (id, handle, display_name, instagram, whatsapp, email) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'dealer_a', 'Dealer A', '@dealer.a', '+1 (555) 010-2000', 'a@example.test'),
  ('bbbbbbbb-0000-0000-0000-000000000002', 'dealer_b', null, null, null, null);
insert into shows (id, name, start_date, end_date, venue, city, state, listed, slug) values
  ('s_soon', 'Soon Show', current_date + 3, current_date + 4, 'Hall', 'Sacramento', 'CA', true, 'soon-show'),
  ('s_today', 'Today Show', current_date, current_date, 'Mall', 'Dallas', 'TX', true, null),
  ('s_past', 'Past Show', current_date - 5, current_date - 4, 'Hall', 'Austin', 'TX', true, null),
  ('s_hidden', 'Hidden Show', current_date + 6, current_date + 6, 'Hall', 'Reno', 'NV', false, null);
insert into show_sellers (show_id, seller_id, table_number) values
  ('s_soon', 'aaaaaaaa-0000-0000-0000-000000000001', '12'), ('s_today', 'aaaaaaaa-0000-0000-0000-000000000001', null),
  ('s_past', 'aaaaaaaa-0000-0000-0000-000000000001', '3'), ('s_hidden', 'aaaaaaaa-0000-0000-0000-000000000001', '4');
insert into inventory (id, seller_id, card_title, player, price, status, item_type) values
  ('11111111-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', '2024 Topps Card', 'Player One', 50, 'Available', 'sealed');
select publish_listings(array['11111111-0000-0000-0000-000000000001']::uuid[]) from (select set_config('request.jwt.claim.sub','aaaaaaaa-0000-0000-0000-000000000001', false)) z;
insert into show_inventory (show_id, card_id) values ('s_soon', '11111111-0000-0000-0000-000000000001');

-- ── As a signed-in seller: own bio and logo ──
set role authenticated;
select set_config('request.jwt.claim.sub', 'aaaaaaaa-0000-0000-0000-000000000001', false);
update sellers set store_bio = 'Vintage baseball and Pokemon slabs.', store_logo_path = 'aaaaaaaa-0000-0000-0000-000000000001/logo-1.jpg'
 where id = 'aaaaaaaa-0000-0000-0000-000000000001';
select pg_temp.ok('1 seller saves own bio and logo path',
  (select store_bio = 'Vintage baseball and Pokemon slabs.' from sellers where handle = 'dealer_a'));
do $$ begin
  update sellers set store_bio = repeat('x', 201) where id = 'aaaaaaaa-0000-0000-0000-000000000001';
  raise notice 'FAIL  2 bio over 200 refused';
exception when check_violation then raise notice 'PASS  2 bio over 200 refused'; end $$;
do $$ begin
  update sellers set store_logo_path = 'bbbbbbbb-0000-0000-0000-000000000002/logo.jpg' where id = 'aaaaaaaa-0000-0000-0000-000000000001';
  raise notice 'FAIL  3 logo path in another seller''s folder refused';
exception when check_violation then raise notice 'PASS  3 logo path in another seller''s folder refused'; end $$;
update sellers set store_bio = 'hijack' where id = 'bbbbbbbb-0000-0000-0000-000000000002';
reset role;
select pg_temp.ok('4 other seller''s bio unchanged by an update', (select store_bio is null from sellers where handle = 'dealer_b'));
set role authenticated;
-- Storage: own folder only
insert into storage.objects (bucket_id, name) values ('store-logos', 'aaaaaaaa-0000-0000-0000-000000000001/logo-2.jpg');
select pg_temp.ok('5 upload into own logo folder', exists (select 1 from storage.objects where name = 'aaaaaaaa-0000-0000-0000-000000000001/logo-2.jpg'));
do $$ begin
  insert into storage.objects (bucket_id, name) values ('store-logos', 'bbbbbbbb-0000-0000-0000-000000000002/logo.jpg');
  raise notice 'FAIL  6 upload into another seller''s folder refused';
exception when insufficient_privilege then raise notice 'PASS  6 upload into another seller''s folder refused'; end $$;
reset role;

-- ── Signed out: the storefront ──
set role anon;
select get_dealer_storefront('DEALER_A') as sf \gset
select pg_temp.ok('7 handle, name, bio, logo, listings', (:'sf'::jsonb)->>'handle' = 'dealer_a' and (:'sf'::jsonb)->>'display_name' = 'Dealer A'
  and (:'sf'::jsonb)->>'bio' like 'Vintage%' and (:'sf'::jsonb)->>'logo_path' like 'aaaaaaaa-%/logo-1.jpg' and ((:'sf'::jsonb)->>'listings')::int = 1);
select pg_temp.ok('8 WhatsApp as digits, Instagram without @', (:'sf'::jsonb)->>'whatsapp' = '15550102000' and (:'sf'::jsonb)->>'instagram' = 'dealer.a');
select pg_temp.ok('9 upcoming listed shows only, today first', jsonb_array_length((:'sf'::jsonb)->'shows') = 2
  and (:'sf'::jsonb)->'shows'->0->>'id' = 's_today' and (:'sf'::jsonb)->'shows'->1->>'id' = 's_soon');
select pg_temp.ok('10 table number, slug link, card count', (:'sf'::jsonb)->'shows'->1->>'table_number' = '12'
  and (:'sf'::jsonb)->'shows'->1->>'url' = '/s/soon-show' and ((:'sf'::jsonb)->'shows'->1->>'cards')::int = 1
  and (:'sf'::jsonb)->'shows'->0->>'url' = '/s/s_today' and (:'sf'::jsonb)->'shows'->0->'table_number' is null);
select pg_temp.ok('11 email never returned', (:'sf'::jsonb)::text not like '%example.test%');
select pg_temp.ok('12 empty dealer: no bio, no contact, no shows', (select r->>'bio' is null and r->>'whatsapp' is null and r->'shows' = '[]'::jsonb
  and r->>'display_name' = 'dealer_b' from (select get_dealer_storefront('dealer_b') r) z));
select pg_temp.ok('13 unknown handle', get_dealer_storefront('nobody')->>'error' = 'not_found');
select pg_temp.ok('14 anon reads bio and logo columns', (select store_bio is not null from sellers where handle = 'dealer_a'));
do $$ begin
  perform email from sellers limit 1;
  raise notice 'FAIL  15 anon still can''t read email';
exception when insufficient_privilege then raise notice 'PASS  15 anon still can''t read email'; end $$;
reset role;
