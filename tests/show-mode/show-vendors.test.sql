-- Show vendor directory, Phase 1 (20261228120000_show_vendors.sql). Run with show-vendors.test.sh.
-- Builds on the Card Shop Finder test database (shows, _csf_norm_name, platform_admins) + Instagram listings.
\set ON_ERROR_STOP 1
\i ../../supabase/migrations/20261228120000_show_vendors.sql
\i ../../supabase/migrations/20261228120000_show_vendors.sql
reset role; reset session authorization;
grant select on public.v_show_vendors_public to anon, authenticated;

create function pg_temp.ok(label text, cond boolean) returns void language plpgsql as $$
begin if coalesce(cond, false) then raise notice 'PASS  %', label; else raise notice 'FAIL  %', label; end if; end $$;

-- Owner, a seller, a dealer who verified their Instagram, shows.
insert into auth.users (id) values ('5f000000-0000-0000-0000-000000000001'), ('5f000000-0000-0000-0000-000000000002'),
  ('5f000000-0000-0000-0000-000000000003') on conflict do nothing;
insert into platform_admins (id) values ('5f000000-0000-0000-0000-000000000001') on conflict do nothing;
insert into sellers (id, handle) values ('5f000000-0000-0000-0000-000000000003', 'card_dealer_z') on conflict do nothing;
insert into dealer_social_accounts (seller_id, username, verified_at) values ('5f000000-0000-0000-0000-000000000003', 'zcards', now());
insert into shows (id, name, start_date, end_date, city, state, venue) values
  ('sv_socal', 'SoCal Card Con', current_date + 2, current_date + 4, 'Anaheim', 'CA', 'Anaheim Convention Center'),
  ('sv_wche',  'West Coast Hobby Expo', current_date + 2, current_date + 3, 'Lakewood', 'CA', 'Lakewood Center Mall'),
  ('sv_other', 'Texas Card Show', current_date + 2, current_date + 3, 'Dallas', 'TX', 'Hall A'),
  ('sv_twin1', 'Monster Card Show', current_date + 20, current_date + 21, 'Sacramento', 'CA', 'Cal Expo'),
  ('sv_twin2', 'Monster Card Show', current_date + 20, current_date + 21, 'Fresno', 'CA', 'Fairgrounds');

-- ── Access ─────────────────────────────────────────────────────────────────────────────────────────────────────
set session authorization authenticator; set role anon; set request.jwt.claim.sub = '';
do $$ begin perform public.show_vendors_intake('{"organizer":"socalcardcon","permalink":"https://www.instagram.com/p/ABCDE1/"}');
  perform pg_temp.ok('01 anon can''t call intake', false);
exception when insufficient_privilege then perform pg_temp.ok('01 anon can''t call intake', true); end $$;
do $$ begin perform 1 from public.organizer_posts;
  perform pg_temp.ok('02 anon can''t read organizer_posts', false);
exception when insufficient_privilege then perform pg_temp.ok('02 anon can''t read organizer_posts', true); end $$;
select pg_temp.ok('03 anon can read get_show_vendors', (public.get_show_vendors('sv_socal')->>'count')::int = 0);

set role authenticated; set request.jwt.claim.sub = '5f000000-0000-0000-0000-000000000002';
select pg_temp.ok('04 a seller can''t add posts',
  public.show_vendors_intake('{"organizer":"socalcardcon","permalink":"https://www.instagram.com/p/ABCDE1/"}')->>'error' = 'platform_owner_only');
select pg_temp.ok('05 a seller sees no raw rows', (select count(*) from public.organizer_accounts) = 0);
select pg_temp.ok('06 a seller can''t publish',
  public.show_vendors_publish(gen_random_uuid(), 'sv_socal', '[]')->>'error' = 'platform_owner_only');

-- ── Intake ─────────────────────────────────────────────────────────────────────────────────────────────────────
set request.jwt.claim.sub = '5f000000-0000-0000-0000-000000000001';
select set_config('sv.p1', public.show_vendors_intake(jsonb_build_object('id', 'a0000000-0000-0000-0000-000000000001',
  'organizer', '@SoCalCardCon', 'permalink', 'https://instagram.com/p/ABCDE1/?igsh=xyz', 'intake', 'link'))->>'post_id', false);
select pg_temp.ok('07 intake a link (handle cleaned, link normalized)',
  current_setting('sv.p1') = 'a0000000-0000-0000-0000-000000000001'
  and (select username from organizer_accounts) = 'socalcardcon'
  and (select permalink from organizer_posts) = 'https://www.instagram.com/p/ABCDE1/');
select pg_temp.ok('08 same post as a reel link → duplicate',
  (select (r->>'duplicate')::boolean and r->>'post_id' = current_setting('sv.p1')
     from (select public.show_vendors_intake('{"organizer":"socalcardcon","permalink":"https://www.instagram.com/reel/ABCDE1"}') r) x)
  and (select count(*) from organizer_posts) = 1);
select pg_temp.ok('09 a non-Instagram link is refused',
  public.show_vendors_intake('{"organizer":"socalcardcon","permalink":"https://example.com/p/ABCDE2/"}')->>'error' = 'bad_link');
select pg_temp.ok('10 a bad organizer handle is refused',
  public.show_vendors_intake('{"organizer":"not a handle!","permalink":"https://www.instagram.com/p/ABCDE2/"}')->>'error' = 'bad_organizer');
select pg_temp.ok('11 screenshot paths must be in the post''s own folder',
  public.show_vendors_intake('{"id":"a0000000-0000-0000-0000-000000000009","organizer":"socalcardcon","intake":"screenshot","image_paths":["other/0.jpg"]}')->>'error' = 'bad_image_path');
select pg_temp.ok('12 screenshots + caption intake',
  public.show_vendors_intake('{"id":"a0000000-0000-0000-0000-000000000002","organizer":"westcoasthobbyexpo","intake":"screenshot","caption":"Vendor spotlight","image_paths":["a0000000-0000-0000-0000-000000000002/0.jpg"]}')->>'ok' = 'true');

-- ── Matching ───────────────────────────────────────────────────────────────────────────────────────────────────
select pg_temp.ok('13 name + dates + city → matched',
  (select r->>'show_id' = 'sv_socal' and r->>'method' = 'name' from (select public.show_vendors_match_show(jsonb_build_object(
     'name', 'SoCal Card Con 2026', 'date_from', current_date + 2, 'date_to', current_date + 4, 'city', 'Anaheim', 'state', 'CA')) r) x));
select pg_temp.ok('14 no dates: show starting soon after the post still matches',
  public.show_vendors_match_show(jsonb_build_object('name', 'West Coast Hobby Expo', 'state', 'CA'))->>'show_id' = 'sv_wche');
select pg_temp.ok('15 same name in two cities, no city given → review (no match, both candidates)',
  (select r->>'show_id' is null and jsonb_array_length(r->'candidates') >= 2 from (select public.show_vendors_match_show(
     jsonb_build_object('name', 'Monster Card Show', 'date_from', current_date + 20, 'state', 'CA')) r) x));
select pg_temp.ok('16 same name, right city → match',
  public.show_vendors_match_show(jsonb_build_object('name', 'Monster Card Show', 'date_from', current_date + 20,
    'city', 'Fresno', 'state', 'CA'))->>'show_id' = 'sv_twin2');
select pg_temp.ok('17 wrong city → no match',
  public.show_vendors_match_show(jsonb_build_object('name', 'SoCal Card Con', 'date_from', current_date + 2,
    'city', 'Dallas', 'state', 'TX'))->>'show_id' is null);

select pg_temp.ok('17b long post name with the venue in it → matched (Dec 10 WCHE post)',
  (select r->>'show_id' = 'sv_wche' and r->>'method' = 'name' from (select public.show_vendors_match_show(jsonb_build_object(
     'name', 'West Coast Hobby Expo – Lakewood Center Card & Collectibles Show', 'date_from', current_date + 2,
     'venue', 'Lakewood Center Mall', 'city', 'Lakewood', 'state', 'CA')) r) x));
select pg_temp.ok('17c a short generic name doesn''t match inside a long one',
  public.show_vendors_match_show(jsonb_build_object('name', 'Card Show', 'date_from', current_date + 2,
    'city', 'Lakewood', 'state', 'CA'))->>'method' is distinct from 'name');

-- ── Publishing ─────────────────────────────────────────────────────────────────────────────────────────────────
select pg_temp.ok('18 a post not read yet can''t be published',
  public.show_vendors_publish(current_setting('sv.p1')::uuid, 'sv_socal', '[]')->>'error' = 'not_read_yet');
reset role; reset session authorization;
update organizer_posts set status = 'review', posted_at = now() - interval '1 day' where id = current_setting('sv.p1')::uuid;
set session authorization authenticator; set role authenticated; set request.jwt.claim.sub = '5f000000-0000-0000-0000-000000000001';
select set_config('sv.r1', public.show_vendors_publish(current_setting('sv.p1')::uuid, 'sv_socal', '[
  {"username":"@ZCards","display_name":"Z Cards","categories":["sports","tcg"],"status":"confirmed","evidence":"caption","is_professional":true},
  {"username":"pokepals","display_name":"Poke Pals","categories":["tcg"],"status":"likely","evidence":"image"},
  {"username":"not valid!!","status":"confirmed"},
  {"username":"vintagevault","display_name":"Vintage Vault","categories":["sports","bogus"],"status":"confirmed","evidence":"caption"}
]')::text, false);
select pg_temp.ok('19 publish: 3 added, bad username skipped',
  (current_setting('sv.r1')::jsonb->>'added')::int = 3 and current_setting('sv.r1')::jsonb->'skipped'->0->>'reason' = 'bad_username');
select pg_temp.ok('20 unknown categories dropped',
  (select categories from vendor_profiles where username = 'vintagevault') = array['sports']);
select pg_temp.ok('21 post published, show remembered for the organizer',
  (select status = 'published' and matched_show_id = 'sv_socal' from organizer_posts where id = current_setting('sv.p1')::uuid)
  and exists (select 1 from organizer_shows where show_id = 'sv_socal'));

set role anon; set request.jwt.claim.sub = '';
select pg_temp.ok('22 public list: only confirmed (likely hidden)',
  (select (r->>'count')::int = 2 and r->'vendors'->0->>'username' = 'vintagevault' and r->'vendors'->1->>'username' = 'zcards'
     from (select public.get_show_vendors('sv_socal') r) x));
select pg_temp.ok('23 public list: CardShow dealer handle for a verified account',
  (select v->>'dealer_handle' from jsonb_array_elements(public.get_show_vendors('sv_socal')->'vendors') v where v->>'username' = 'zcards') = 'card_dealer_z');
reset role; reset session authorization;
insert into sellers (id, handle, instagram) values ('5f000000-0000-0000-0000-000000000002', 'vault_seller', '@VintageVault') on conflict (id) do update set instagram = excluded.instagram;
insert into show_sellers (show_id, seller_id) values ('sv_socal', '5f000000-0000-0000-0000-000000000002');
set session authorization authenticator; set role anon; set request.jwt.claim.sub = '';
select pg_temp.ok('23b public list: a seller in the show whose profile Instagram is the vendor (shown once)',
  (select v->>'dealer_handle' from jsonb_array_elements(public.get_show_vendors('sv_socal')->'vendors') v where v->>'username' = 'vintagevault') = 'vault_seller');
select pg_temp.ok('23c ...but not for a show they aren''t in',
  not exists (select 1 from show_sellers where show_id = 'sv_wche' and seller_id = '5f000000-0000-0000-0000-000000000002'));
reset role; reset session authorization;
insert into inventory (id, seller_id, card_title, price, status, listing_status, category, subcategory) values
  ('5f100000-0000-0000-0000-000000000001', '5f000000-0000-0000-0000-000000000002', 'Charizard PSA 9', 100, 'Available', 'active', 'TCG', 'Pokémon'),
  ('5f100000-0000-0000-0000-000000000002', '5f000000-0000-0000-0000-000000000002', 'Wemby RC', 50, 'Available', 'active', null, 'Basketball'),
  ('5f100000-0000-0000-0000-000000000003', '5f000000-0000-0000-0000-000000000002', 'Draft card', 50, 'Available', 'draft', 'Non-Sport', null);
insert into show_inventory (show_id, card_id) select 'sv_socal', id from inventory where id::text like '5f100000-%';
set session authorization authenticator; set role anon; set request.jwt.claim.sub = '';
select pg_temp.ok('23d dealer categories from public listings at the show (category, else subcategory; drafts left out)',
  public.get_show_vendors('sv_socal')->'dealer_categories'->'vault_seller' @> '["tcg","sports"]'::jsonb
  and jsonb_array_length(public.get_show_vendors('sv_socal')->'dealer_categories'->'vault_seller') = 2
  and public.get_show_vendors('sv_wche')->'dealer_categories' = '{}'::jsonb);
select pg_temp.ok('24 public list: source credit',
  (select s->>'organizer' = 'socalcardcon' and s->>'permalink' = 'https://www.instagram.com/p/ABCDE1/'
     from jsonb_array_elements(public.get_show_vendors('sv_socal')->'sources') s));
select pg_temp.ok('25 public view matches', (select count(*) from v_show_vendors_public where show_id = 'sv_socal') = 2);
select pg_temp.ok('26 no bio / website / ids in the public list',
  not exists (select 1 from jsonb_array_elements(public.get_show_vendors('sv_socal')->'vendors') v
               where v ? 'bio' or v ? 'website' or v ? 'vendor_id'));

set role authenticated; set request.jwt.claim.sub = '5f000000-0000-0000-0000-000000000001';
select set_config('sv.r2', public.show_vendors_publish(current_setting('sv.p1')::uuid, 'sv_socal', '[
  {"username":"zcards","status":"likely","evidence":"caption"},
  {"username":"pokepals","status":"confirmed","evidence":"caption"}]')::text, false);
select pg_temp.ok('27 publish again: nothing added, confirmed never downgraded, likely upgraded',
  (current_setting('sv.r2')::jsonb->>'added')::int = 0
  and (select count(*) from show_vendors where show_id = 'sv_socal') = 3
  and (select sv.status from show_vendors sv join vendor_profiles v on v.id = sv.vendor_id where v.username = 'zcards') = 'confirmed'
  and (select sv.status from show_vendors sv join vendor_profiles v on v.id = sv.vendor_id where v.username = 'pokepals') = 'confirmed'
  and (select sv.sources from show_vendors sv join vendor_profiles v on v.id = sv.vendor_id where v.username = 'pokepals') @> array['image','caption']);

-- Remove sticks.
select public.show_vendors_set((select sv.id from show_vendors sv join vendor_profiles v on v.id = sv.vendor_id where v.username = 'pokepals'), 'remove');
select set_config('sv.r3', public.show_vendors_publish(current_setting('sv.p1')::uuid, 'sv_socal',
  '[{"username":"pokepals","status":"confirmed"}]')::text, false);
select pg_temp.ok('28 a removed vendor stays removed when the post is published again',
  current_setting('sv.r3')::jsonb->'skipped'->0->>'reason' = 'removed'
  and (public.get_show_vendors('sv_socal')->>'count')::int = 2);

-- Organizer memory: a later post with dates only.
select pg_temp.ok('29 organizer memory: dates alone match the remembered show',
  (select r->>'show_id' = 'sv_socal' and r->>'method' = 'organizer' from (select public.show_vendors_match_show(jsonb_build_object(
     'organizer_id', (select id from organizer_accounts where username = 'socalcardcon'),
     'date_from', current_date + 3)) r) x));

-- Hidden everywhere.
select public.show_vendors_suppress_vendor((select id from vendor_profiles where username = 'zcards'), true);
reset role; reset session authorization;
update organizer_posts set status = 'review' where id = 'a0000000-0000-0000-0000-000000000002';
set session authorization authenticator; set role authenticated; set request.jwt.claim.sub = '5f000000-0000-0000-0000-000000000001';
select set_config('sv.r4', public.show_vendors_publish('a0000000-0000-0000-0000-000000000002', 'sv_wche',
  '[{"username":"zcards","status":"confirmed"},{"username":"vintagevault","status":"confirmed"}]')::text, false);
select pg_temp.ok('30 a vendor hidden everywhere isn''t added or shown',
  current_setting('sv.r4')::jsonb->'skipped'->0->>'reason' = 'suppressed'
  and (public.get_show_vendors('sv_socal')->>'count')::int = 1
  and (public.get_show_vendors('sv_wche')->>'count')::int = 1);

select pg_temp.ok('31 admin list for the owner',
  (select jsonb_array_length(r->'posts') = 2 and jsonb_array_length(r->'shows') = 2 from (select public.show_vendors_admin_list(50) r) x));
select pg_temp.ok('32 publish to a show that doesn''t exist',
  public.show_vendors_publish(current_setting('sv.p1')::uuid, 'nope', '[]')->>'error' = 'show_not_found');
select pg_temp.ok('33 ignore a published post is refused',
  public.show_vendors_ignore(current_setting('sv.p1')::uuid)->>'error' = 'not_found_or_published');
set request.jwt.claim.sub = '5f000000-0000-0000-0000-000000000002';
select pg_temp.ok('34 a seller can''t remove vendors',
  public.show_vendors_set((select id from show_vendors limit 1), 'remove')->>'error' = 'platform_owner_only');
select pg_temp.ok('35 a seller gets no admin list', public.show_vendors_admin_list(50)->>'error' = 'platform_owner_only');

-- Service role (the parse job).
reset role; reset session authorization;
set session authorization authenticator; set role service_role; set request.jwt.claim.sub = '';
select pg_temp.ok('36 the service role can add posts and match',
  public.show_vendors_intake('{"organizer":"lacs","permalink":"https://www.instagram.com/p/LACS01/"}')->>'ok' = 'true'
  and public.show_vendors_match_show(jsonb_build_object('name', 'SoCal Card Con', 'date_from', current_date + 2, 'city', 'Anaheim'))->>'show_id' = 'sv_socal');
reset role; reset session authorization;
