-- Instagram listings, Phase 7. Run with ig-pilot.test.sh. PASS / FAIL per check.
\set ON_ERROR_STOP 1
reset role; reset session authorization;
alter table public.inventory add column if not exists listed_at timestamptz;
create table if not exists public.platform_admins (id uuid primary key);
create or replace function public.is_platform_admin() returns boolean language sql stable security definer
  set search_path = public as $$ select exists (select 1 from public.platform_admins where id = auth.uid()) $$;
insert into public.platform_admins values ('cccccccc-0000-0000-0000-000000000003') on conflict do nothing;
\i ../../supabase/migrations/20261227120000_ig_pilot_metrics.sql
\i ../../supabase/migrations/20261227120000_ig_pilot_metrics.sql
\set A '''aaaaaaaa-0000-0000-0000-000000000001'''
\set P1 '''77777777-0000-0000-0000-000000000001'''

insert into marketplace_settings (key, value) values ('ig_auto_list_gate_reviewed', '4'::jsonb), ('ig_auto_list_enabled', 'false'::jsonb)
on conflict (key) do update set value = excluded.value;

insert into listing_imports (id, seller_id, source, status, image_count, posted_at, created_at, quota_day) values
  (:P1, :A, 'ig_tag', 'done', 3, now() - interval '2 hours', now() - interval '90 minutes', public._ig_today());
insert into inventory (id, seller_id, card_title, grader, grade, cert_number, listed_at) values
  ('66666666-0000-0000-0000-000000000001', :A, 'Slab one', 'PSA', 10, '11111111', now() - interval '60 minutes'),
  ('66666666-0000-0000-0000-000000000002', :A, 'Slab two', 'PSA', 9, '99999999', now() - interval '30 minutes'),
  ('66666666-0000-0000-0000-000000000003', :A, 'Raw three', null, null, null, null);
insert into listing_import_items (id, import_id, seller_id, status, identification, player, year, card_set, grader, grade,
    cert_number, price_source, edited_fields, decided_by, inventory_id, reason) values
  -- matched, listed, unchanged, cert unchanged
  ('bb000000-0000-0000-0000-000000000001', :P1, :A, 'listed', '{"state":"matched"}', 'A', '2024', 'X', 'PSA', '10',
     '1111 1111', 'caption_card', '{}', 'dealer', '66666666-0000-0000-0000-000000000001', null),
  -- matched, listed, unchanged, cert now differs -> to check
  ('bb000000-0000-0000-0000-000000000002', :P1, :A, 'listed', '{"state":"matched"}', 'B', '2024', 'X', 'PSA', '9',
     '22222222', 'caption_card', '{price_cents}', 'dealer', '66666666-0000-0000-0000-000000000002', null),
  -- matched, added, player edited
  ('bb000000-0000-0000-0000-000000000003', :P1, :A, 'added', '{"state":"matched"}', 'C', '2024', 'X', null, null,
     null, 'none', '{player}', 'dealer', '66666666-0000-0000-0000-000000000003', null),
  -- matched, not a card
  ('bb000000-0000-0000-0000-000000000004', :P1, :A, 'rejected', '{"state":"matched"}', 'D', null, null, null, null,
     null, 'none', '{}', 'dealer', null, 'Not a card'),
  -- matched slab but no cert read -> counts as needs a look, not matched
  ('bb000000-0000-0000-0000-000000000005', :P1, :A, 'needs_look', '{"state":"matched"}', 'E', null, null, 'PSA', '10',
     null, 'none', '{}', null, null, 'Couldn''t read the cert number'),
  -- not matched, skipped
  ('bb000000-0000-0000-0000-000000000006', :P1, :A, 'rejected', '{"state":"review"}', 'F', null, null, null, null,
     null, 'none', '{}', 'dealer', null, 'Skipped');

\set ON_ERROR_STOP 0
create or replace function pg_temp.ok(p_name text, p_cond boolean) returns text language sql as $$
  select case when coalesce(p_cond, false) then 'PASS ' else 'FAIL ' end || p_name $$;
grant execute on function pg_temp.ok(text, boolean) to anon, authenticated;

select pg_temp.ok('01 anon cannot call; helpers are not callable from the app',
  not has_function_privilege('anon', 'ig_pilot_metrics(int)', 'execute')
  and not has_function_privilege('authenticated', '_ig_pilot_items()', 'execute')
  and not has_function_privilege('authenticated', '_ig_pilot_gate()', 'execute'));

set session authorization authenticator; set role authenticated; set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select ig_pilot_metrics() as d \gset
select ig_pilot_set_auto_list(true) as sd \gset
select ig_pilot_cert_check('bb000000-0000-0000-0000-000000000002', 'ok') as cd \gset
reset role; reset session authorization;
select pg_temp.ok('02 a dealer gets platform_owner_only for all three',
  (:'d'::jsonb)->>'error' = 'platform_owner_only' and (:'sd'::jsonb)->>'error' = 'platform_owner_only'
  and (:'cd'::jsonb)->>'error' = 'platform_owner_only');

set session authorization authenticator; set role authenticated; set request.jwt.claim.sub = 'cccccccc-0000-0000-0000-000000000003';
select ig_pilot_metrics() as m \gset
reset role; reset session authorization;
select pg_temp.ok('03 totals count this import''s items (matched, needs look, priced, reviewed, unchanged)',
  ((:'m'::jsonb)->'totals'->>'items')::int >= 6
  and exists (select 1 from jsonb_array_elements((:'m'::jsonb)->'dealers') d
               where d->>'seller_id' = 'aaaaaaaa-0000-0000-0000-000000000001'
                 and (d->>'imports')::int >= 1 and (d->>'images_today')::int >= 3));
select pg_temp.ok('04 per-item rules: matched / reviewed / unchanged / needs look',
  (select count(*) filter (where matched) = 4 and count(*) filter (where reviewed) = 4
          and count(*) filter (where unchanged) = 2 and count(*) filter (where needs_look) = 2
          and count(*) filter (where priced) = 2
     from public._ig_pilot_items() where import_id = '77777777-0000-0000-0000-000000000001'));
select pg_temp.ok('05 cert to check: only the slab whose cert changed (spaces ignored)',
  (select array_agg(item_id::text order by item_id) from public._ig_pilot_items() where cert_suspect)
    = array['bb000000-0000-0000-0000-000000000002']);
select pg_temp.ok('06 post to listing time: 60 and 90 minutes',
  (select array_agg(post_to_list_minutes order by post_to_list_minutes) from public._ig_pilot_items()
    where import_id = '77777777-0000-0000-0000-000000000001' and post_to_list_minutes is not null) = array[60.0, 90.0]);
select pg_temp.ok('07 cert check list and usage are returned',
  exists (select 1 from jsonb_array_elements((:'m'::jsonb)->'cert_checks') c
           where c->>'item_id' = 'bb000000-0000-0000-0000-000000000002' and c->>'cert_now' = '99999999')
  and (:'m'::jsonb)->'usage' ? 'cardsight_cap' and (:'m'::jsonb)->'usage' ? 'images_today');

select pg_temp.ok('08 gate not met: unchanged 50% and a cert to check',
  (public._ig_pilot_gate()->>'met')::boolean = false and (public._ig_pilot_gate()->>'cert_to_check')::int = 1);

set session authorization authenticator; set role authenticated; set request.jwt.claim.sub = 'cccccccc-0000-0000-0000-000000000003';
select ig_pilot_set_auto_list(true) as s1 \gset
reset role; reset session authorization;
select pg_temp.ok('09 the pilot switch refuses while the gate is not met',
  (:'s1'::jsonb)->>'error' = 'gate_not_met' and public._ig_auto_list_available() = false);

-- Make the gate pass: fix the edited card, the not-a-card, and earlier Phase 5 items, and mark the cert OK.
update listing_import_items set edited_fields = '{}' where id = 'bb000000-0000-0000-0000-000000000003';
update listing_import_items set status = 'added', reason = null where id = 'bb000000-0000-0000-0000-000000000004';
update listing_import_items set identification = '{"state":"review"}' where import_id <> '77777777-0000-0000-0000-000000000001';
set session authorization authenticator; set role authenticated; set request.jwt.claim.sub = 'cccccccc-0000-0000-0000-000000000003';
select ig_pilot_cert_check('bb000000-0000-0000-0000-000000000002', 'ok') as c1 \gset
select ig_pilot_cert_check('bb000000-0000-0000-0000-0000000000ff', 'ok') as c2 \gset
select ig_pilot_cert_check('bb000000-0000-0000-0000-000000000002', 'maybe') as c3 \gset
select ig_pilot_set_auto_list(true) as s2 \gset
reset role; reset session authorization;
select pg_temp.ok('10 cert marked OK; unknown item and bad answer refused; gate met',
  (:'c1'::jsonb)->>'ok' = 'true' and (:'c2'::jsonb)->>'error' = 'not_found' and (:'c3'::jsonb)->>'error' = 'bad_result'
  and ((:'c1'::jsonb)->'gate'->>'met')::boolean);
select pg_temp.ok('11 the pilot switch turns on once the gate is met',
  (:'s2'::jsonb)->>'ok' = 'true' and public._ig_auto_list_available());

update dealer_social_accounts set auto_list = true, listing_opt_in = true where seller_id = 'aaaaaaaa-0000-0000-0000-000000000001' and revoked_at is null;
set session authorization authenticator; set role authenticated; set request.jwt.claim.sub = 'cccccccc-0000-0000-0000-000000000003';
select ig_pilot_cert_check('bb000000-0000-0000-0000-000000000002', 'wrong') as c4 \gset
select ig_pilot_set_auto_list(false) as s3 \gset
reset role; reset session authorization;
select pg_temp.ok('12 a wrong cert closes the gate; turning off works and clears dealers'' auto_list',
  ((:'c4'::jsonb)->'gate'->>'met')::boolean = false and ((:'c4'::jsonb)->'gate'->>'wrong_cert')::int = 1
  and (:'s3'::jsonb)->>'ok' = 'true' and public._ig_auto_list_available() = false
  and not exists (select 1 from dealer_social_accounts where auto_list));

update listing_imports set created_at = now() - interval '10 days' where id = '77777777-0000-0000-0000-000000000001';
set session authorization authenticator; set role authenticated; set request.jwt.claim.sub = 'cccccccc-0000-0000-0000-000000000003';
select ig_pilot_metrics(7) as m7 \gset
select ig_pilot_metrics() as mall \gset
reset role; reset session authorization;
select pg_temp.ok('13 days filter: a 10-day-old import drops out of 7 days, stays in all time',
  ((:'mall'::jsonb)->'totals'->>'items')::int - ((:'m7'::jsonb)->'totals'->>'items')::int = 6);

-- Leave dealer A out: their items drop out of every number; counting again brings them back.
set session authorization authenticator; set role authenticated; set request.jwt.claim.sub = 'cccccccc-0000-0000-0000-000000000003';
select ig_pilot_metrics() as before_x \gset
select ig_pilot_exclude_seller('aaaaaaaa-0000-0000-0000-000000000001', true) as x1 \gset
select ig_pilot_exclude_seller('aaaaaaaa-0000-0000-0000-000000000001', true) as x1b \gset
select ig_pilot_metrics() as after_x \gset
select ig_pilot_exclude_seller('aaaaaaaa-0000-0000-0000-0000000000ff', true) as x2 \gset
reset role; reset session authorization;
select pg_temp.ok('14 leaving a dealer out removes their posts and cards; listed once; unknown seller refused',
  (:'x1'::jsonb)->>'ok' = 'true' and ((:'before_x'::jsonb)->'totals'->>'items')::int > 0
  and ((:'after_x'::jsonb)->'totals'->>'items')::int = 0
  and ((:'after_x'::jsonb)->'totals'->>'imports')::int = (select count(*) from listing_imports where seller_id <> 'aaaaaaaa-0000-0000-0000-000000000001')
  and jsonb_array_length((:'after_x'::jsonb)->'cert_checks') = 0
  and exists (select 1 from jsonb_array_elements((:'after_x'::jsonb)->'dealers') d
               where d->>'seller_id' = 'aaaaaaaa-0000-0000-0000-000000000001' and (d->>'excluded')::boolean)
  and jsonb_array_length(public._listing_setting('ig_pilot_excluded_sellers', '[]'::jsonb)) = 1
  and (:'x2'::jsonb)->>'error' = 'not_found');
set session authorization authenticator; set role authenticated; set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select ig_pilot_exclude_seller('aaaaaaaa-0000-0000-0000-000000000001', false) as x3 \gset
set request.jwt.claim.sub = 'cccccccc-0000-0000-0000-000000000003';
select ig_pilot_exclude_seller('aaaaaaaa-0000-0000-0000-000000000001', false) as x4 \gset
select ig_pilot_metrics() as back_x \gset
reset role; reset session authorization;
select pg_temp.ok('15 a dealer can''t change it; the platform owner counts them again',
  (:'x3'::jsonb)->>'error' = 'platform_owner_only'
  and ((:'back_x'::jsonb)->'totals'->>'items')::int = ((:'before_x'::jsonb)->'totals'->>'items')::int);
