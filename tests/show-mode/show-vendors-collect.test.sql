-- Show vendor directory, Phase 2 (20261229120000_show_vendors_collect.sql). Run with show-vendors.test.sh, after
-- show-vendors.test.sql (uses its shows, owner and posts).
\set ON_ERROR_STOP 1
\i ../../supabase/migrations/20261229120000_show_vendors_collect.sql
\i ../../supabase/migrations/20261229120000_show_vendors_collect.sql
reset role; reset session authorization;
create table if not exists public.integration_health (id uuid primary key default gen_random_uuid(), integration text not null,
  status text not null, detail text, created_at timestamptz default now());
insert into integration_health (integration, status, detail) values ('show_vendors_collector', 'ok', '{"stored":1}');

create function pg_temp.ok(label text, cond boolean) returns void language plpgsql as $$
begin if coalesce(cond, false) then raise notice 'PASS  %', label; else raise notice 'FAIL  %', label; end if; end $$;

-- Who may call what.
set session authorization authenticator; set role anon; set request.jwt.claim.sub = '';
select pg_temp.ok('c01 anon can''t list or add organizers', (select count(*) = 0 from pg_proc p
  where proname in ('show_vendors_organizers', 'show_vendors_set_organizer', 'show_vendors_collect_post')
    and has_function_privilege('anon', p.oid, 'execute')));
reset role; reset session authorization;
set session authorization authenticator; set role authenticated; set request.jwt.claim.sub = '5f000000-0000-0000-0000-000000000002';
select pg_temp.ok('c02 a seller can''t add organizers or see the list',
  public.show_vendors_set_organizer('wche', true)->>'error' = 'platform_owner_only'
  and public.show_vendors_organizers()->>'error' = 'platform_owner_only');
select pg_temp.ok('c03 signed-in users can''t store collected posts',
  not has_function_privilege('authenticated', 'public.show_vendors_collect_post(jsonb)', 'execute'));

-- The owner manages the list.
set request.jwt.claim.sub = '5f000000-0000-0000-0000-000000000001';
select pg_temp.ok('c04 add an organizer by @handle or link',
  public.show_vendors_set_organizer('https://www.instagram.com/WestCoastHobbyExpo/', true)->>'username' = 'westcoasthobbyexpo');
select pg_temp.ok('c05 bad handles and cardshow.io refused',
  public.show_vendors_set_organizer('two words', true)->>'error' = 'bad_organizer'
  and public.show_vendors_set_organizer('@cardshow.io', true)->>'error' = 'bad_organizer');
select set_config('c.pause', public.show_vendors_set_organizer('westcoasthobbyexpo', false)::text, false);
select pg_temp.ok('c06 pause an organizer', current_setting('c.pause')::jsonb->>'active' = 'false'
  and (select not active from organizer_accounts where username = 'westcoasthobbyexpo'));

-- The collector (service role) stores posts.
reset role; reset session authorization;
set session authorization authenticator; set role service_role; set request.jwt.claim.sub = '';
select set_config('c.org', (select id::text from organizer_accounts where username = 'westcoasthobbyexpo'), false);
select set_config('c.r1', public.show_vendors_collect_post(jsonb_build_object('organizer_id', current_setting('c.org'),
  'external_id', 'ig_9001', 'permalink', 'https://www.instagram.com/p/WCHE77/', 'caption', 'Vendor spotlight: zcards_ca',
  'posted_at', now() - interval '1 day', 'media_urls', '["https://scontent.cdninstagram.com/a.jpg","http://bad/x.jpg"]'::jsonb))::text, false);
select pg_temp.ok('c07 a collected post is stored as intake collector, https photo links only',
  (current_setting('c.r1')::jsonb->>'duplicate') = 'false'
  and (select intake = 'collector' and shortcode = 'WCHE77' and status = 'new' and media_urls = array['https://scontent.cdninstagram.com/a.jpg']
         from organizer_posts where id = (current_setting('c.r1')::jsonb->>'post_id')::uuid));
select pg_temp.ok('c08 the same post again (media id, or the same link) is a duplicate',
  public.show_vendors_collect_post(jsonb_build_object('organizer_id', current_setting('c.org'), 'external_id', 'ig_9001'))->>'duplicate' = 'true'
  and public.show_vendors_collect_post(jsonb_build_object('organizer_id', current_setting('c.org'), 'external_id', 'ig_other',
        'permalink', 'https://www.instagram.com/p/WCHE77/'))->>'post_id' = current_setting('c.r1')::jsonb->>'post_id');
select pg_temp.ok('c09 a media id is required, organizer must exist',
  public.show_vendors_collect_post(jsonb_build_object('organizer_id', current_setting('c.org')))->>'error' = 'external_id_required'
  and public.show_vendors_collect_post(jsonb_build_object('organizer_id', gen_random_uuid(), 'external_id', 'x'))->>'error' = 'organizer_not_found');

-- Auto-published post, then one vendor removed: the gate counts it.
reset role; reset session authorization;
update organizer_posts set status = 'review' where id = (current_setting('c.r1')::jsonb->>'post_id')::uuid;
set session authorization authenticator; set role service_role; set request.jwt.claim.sub = '';
select set_config('c.pub', public.show_vendors_publish((current_setting('c.r1')::jsonb->>'post_id')::uuid, 'sv_wche',
  '[{"username":"wche_vendor_a","status":"confirmed"},{"username":"wche_vendor_b","status":"confirmed"}]')::text, false);
reset role; reset session authorization;
update organizer_posts set auto_published_at = now(), is_vendor_announcement = true where id = (current_setting('c.r1')::jsonb->>'post_id')::uuid;
set session authorization authenticator; set role authenticated; set request.jwt.claim.sub = '5f000000-0000-0000-0000-000000000001';
select public.show_vendors_set((select sv.id from show_vendors sv join vendor_profiles vp on vp.id = sv.vendor_id where vp.username = 'wche_vendor_b'), 'remove');
select set_config('c.list', public.show_vendors_organizers()::text, false);
select pg_temp.ok('c10 organizer list: counts per organizer',
  (select (o->>'collected')::int = 1 and (o->>'published')::int >= 1 and (o->>'auto_published')::int = 1 and (o->>'announcements')::int >= 1
     and (o->>'active')::boolean = false
     from jsonb_array_elements(current_setting('c.list')::jsonb->'organizers') o where o->>'username' = 'westcoasthobbyexpo'));
select pg_temp.ok('c11 the gate: auto-published vendors and how many were removed',
  (current_setting('c.list')::jsonb->'auto'->>'vendors')::int = 2 and (current_setting('c.list')::jsonb->'auto'->>'removed')::int = 1);
select pg_temp.ok('c12 last collector run included', current_setting('c.list')::jsonb->'last_run'->>'status' = 'ok');
reset role; reset session authorization;

-- Check query.
select pg_temp.ok('c13 check query returns 3', (select count(*) = 3 from pg_proc where proname in
  ('show_vendors_organizers','show_vendors_set_organizer','show_vendors_collect_post')));
