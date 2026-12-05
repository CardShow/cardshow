-- Instagram posts to inventory and marketplace listings, Phase 2: getting posts in (2026-12-05).
-- Spec: "CardShow: Instagram Posts to Inventory and Marketplace Listings, Build Spec v1".
--
-- Run after 20261219120000_ig_listings.sql. The MCP part (section 5) needs the seller MCP migrations
-- (Phase 1–3b); without them it is skipped with a NOTICE. Re-runnable.
--
-- 1. listing_imports: 'uploading' status, list_when_ready, quota_day / not_before (daily limits);
--    listing_import_images: an image can be a link (source_url) that Phase 3's job fetches.
-- 2. Daily limits: per dealer 100 images, platform 1,000 images (marketplace_settings), 10 images an
--    import, 20 dealer-started imports a day. Over the limit, an import waits for the next day with room.
-- 3. Tagged posts (service role, called by ig-tags-collector.js): ig_listing_account_service,
--    ig_import_create_service.
-- 4. Upload / Android share (dealer): ig_import_upload (photos already in the dealer's folder of the
--    private card-captures bucket), ig_my_imports.
-- 5. Seller MCP: mcp_import_cards_from_photos (preview + confirm), mcp_import_submit, mcp_my_imports.
--
-- Reading the photos into cards is Phase 3: imports wait in 'received' until then.

-- ── 1. Columns ───────────────────────────────────────────────────────────────
alter table public.listing_imports
  add column if not exists list_when_ready boolean not null default false,
  add column if not exists quota_day date,
  add column if not exists not_before timestamptz;

do $$ declare c text; begin
  select conname into c from pg_constraint
   where conrelid = 'public.listing_imports'::regclass and contype = 'c' and pg_get_constraintdef(oid) ~ '''received''';
  if c is not null then execute format('alter table public.listing_imports drop constraint %I', c); end if;
  alter table public.listing_imports add constraint listing_imports_status_check
    check (status in ('uploading', 'received', 'processing', 'ready', 'failed', 'ignored', 'done'));
end $$;
create index if not exists listing_imports_quota_idx on public.listing_imports (quota_day, seller_id);

alter table public.listing_import_images
  add column if not exists source_url text,
  add column if not exists media_type text;
alter table public.listing_import_images alter column storage_path drop not null;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'listing_import_images_where_check') then
    alter table public.listing_import_images add constraint listing_import_images_where_check
      check (storage_path is not null or source_url is not null);
  end if;
end $$;

insert into public.marketplace_settings (key, value) values
  ('ig_import_dealer_daily_images', '100'::jsonb),
  ('ig_import_platform_daily_images', '1000'::jsonb),
  ('ig_import_max_images', '10'::jsonb),
  ('ig_import_dealer_daily_imports', '20'::jsonb)
on conflict (key) do nothing;

-- ── 2. Helpers ───────────────────────────────────────────────────────────────
create or replace function public._ig_setting_int(p_key text, p_default int) returns int
language sql stable security definer set search_path = public as $$
  select coalesce((public._listing_setting(p_key, to_jsonb(p_default)))::text::int, p_default)
$$;
revoke all on function public._ig_setting_int(text, int) from public, anon, authenticated;

create or replace function public._ig_today() returns date
language sql stable as $$ select (now() at time zone 'America/Los_Angeles')::date $$;

-- The first day (Pacific) from today that has room for p_n more images for this dealer and the platform.
create or replace function public._ig_import_quota_day(p_seller uuid, p_n int) returns date
language plpgsql security definer set search_path = public as $$
declare
  d date := public._ig_today();
  v_dealer int := public._ig_setting_int('ig_import_dealer_daily_images', 100);
  v_all int := public._ig_setting_int('ig_import_platform_daily_images', 1000);
  v_mine int; v_total int;
begin
  perform pg_advisory_xact_lock(hashtext('cardshow_ig_import_quota'));
  for i in 0..60 loop
    select coalesce(sum(image_count) filter (where seller_id = p_seller), 0), coalesce(sum(image_count), 0)
      into v_mine, v_total
      from public.listing_imports where quota_day = d and status <> 'failed';
    if v_mine + p_n <= v_dealer and v_total + p_n <= v_all then return d; end if;
    d := d + 1;
  end loop;
  return d;
end $$;
revoke all on function public._ig_import_quota_day(uuid, int) from public, anon, authenticated;

create or replace function public._ig_import_json(r public.listing_imports) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', r.id, 'source', r.source, 'status', r.status, 'intent', r.intent,
    'image_count', r.image_count, 'permalink', r.permalink,
    'caption_excerpt', left(regexp_replace(coalesce(r.caption, ''), '\s+', ' ', 'g'), 140),
    'list_when_ready', r.list_when_ready, 'error', r.error,
    'created_at', r.created_at, 'quota_day', r.quota_day, 'not_before', r.not_before,
    'waiting_for_limit', r.status in ('uploading', 'received') and r.not_before > now(),
    'items', (select jsonb_build_object('total', count(*),
                'pending', count(*) filter (where i.status in ('pending', 'needs_look')),
                'added', count(*) filter (where i.status in ('added', 'listed', 'duplicate')))
              from public.listing_import_items i where i.import_id = r.id))
$$;
revoke all on function public._ig_import_json(public.listing_imports) from public, anon, authenticated;

-- Creates an import and its image rows. Callers check who is asking. p_images: [{idx, path?, source_url?,
-- media_type?, width?, height?}]. p_image_count is the number of photos the import will have (an MCP import
-- is created before its photos are stored).
create or replace function public._ig_import_create(p_seller uuid, p_id uuid, p_source text, p_status text,
  p_caption text, p_permalink text, p_external_id text, p_posted_at timestamptz, p_images jsonb, p_image_count int,
  p_list_when_ready boolean)
returns public.listing_imports language plpgsql security definer set search_path = public as $$
declare d date; r public.listing_imports; im jsonb;
begin
  d := public._ig_import_quota_day(p_seller, p_image_count);
  insert into public.listing_imports (id, seller_id, source, external_id, permalink, caption, caption_hash, posted_at,
         status, intent, image_count, list_when_ready, quota_day, not_before)
  values (coalesce(p_id, gen_random_uuid()), p_seller, p_source, p_external_id, p_permalink, p_caption,
          case when p_caption is not null then encode(sha256(convert_to(p_caption, 'UTF8')), 'hex') end, p_posted_at,
          p_status, 'listing', p_image_count, coalesce(p_list_when_ready, false), d,
          (d::timestamp at time zone 'America/Los_Angeles'))
  returning * into r;
  for im in select value from jsonb_array_elements(coalesce(p_images, '[]'::jsonb)) loop
    insert into public.listing_import_images (import_id, idx, seller_id, storage_path, source_url, media_type, width, height)
    values (r.id, (im->>'idx')::int, p_seller, nullif(im->>'path', ''), nullif(im->>'source_url', ''),
            nullif(im->>'media_type', ''), nullif(im->>'width', '')::int, nullif(im->>'height', '')::int);
  end loop;
  return r;
end $$;
revoke all on function public._ig_import_create(uuid, uuid, text, text, text, text, text, timestamptz, jsonb, int, boolean)
  from public, anon, authenticated;

-- Shared checks on an Instagram post link and a caption. Returns an error key or null.
create or replace function public._ig_import_check_text(p_caption text, p_permalink text) returns text
language sql immutable as $$
  select case
    when length(coalesce(p_caption, '')) > 2200 then 'caption_too_long'
    when p_permalink is not null and (length(p_permalink) > 300
         or p_permalink !~ '^https://(www\.)?instagram\.com/[A-Za-z0-9_./?=&%-]+$') then 'bad_link'
    end
$$;

-- Dealer-started imports (upload, share, mcp) today. A day's count caps how many they start.
create or replace function public._ig_dealer_imports_today(p_seller uuid) returns int
language sql stable security definer set search_path = public as $$
  select count(*)::int from public.listing_imports
   where seller_id = p_seller and source in ('upload', 'share', 'mcp')
     and (created_at at time zone 'America/Los_Angeles')::date = public._ig_today()
$$;
revoke all on function public._ig_dealer_imports_today(uuid) from public, anon, authenticated;

create or replace function public._ig_list_when_ready_ok(p_seller uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public._ig_auto_list_available() and exists (select 1 from public.dealer_social_accounts
    where seller_id = p_seller and platform = 'instagram' and revoked_at is null and verified_at is not null
      and listing_opt_in and auto_list)
$$;
revoke all on function public._ig_list_when_ready_ok(uuid) from public, anon, authenticated;

-- ── 3. Tagged posts (service role) ──────────────────────────────────────────
-- The dealer behind an Instagram username, if that account is verified, opted in and not revoked.
create or replace function public.ig_listing_account_service(p_username text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare r public.dealer_social_accounts;
begin
  if not public._listing_is_service() and current_user in ('anon', 'authenticated') then raise exception 'service_only'; end if;
  select * into r from public.dealer_social_accounts
   where platform = 'instagram' and username = public._ig_norm_username(p_username)
     and verified_at is not null and revoked_at is null and listing_opt_in;
  if r.id is null then return jsonb_build_object('error', 'no_account'); end if;
  return jsonb_build_object('ok', true, 'seller_id', r.seller_id, 'auto_list', r.auto_list and public._ig_auto_list_available());
end $$;
revoke all on function public.ig_listing_account_service(text) from public, anon, authenticated;
grant execute on function public.ig_listing_account_service(text) to service_role;

-- p_args: {seller_id, import_id, external_id, permalink, caption, posted_at, social_post_id, images: [{idx, path, media_type}]}
-- Idempotent on the Instagram media id.
create or replace function public.ig_import_create_service(p_args jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_seller uuid := (p_args->>'seller_id')::uuid;
  v_ext text := nullif(p_args->>'external_id', '');
  v_images jsonb := coalesce(p_args->'images', '[]'::jsonb);
  v_max int := public._ig_setting_int('ig_import_max_images', 10);
  r public.listing_imports; v_err text;
begin
  if not public._listing_is_service() and current_user in ('anon', 'authenticated') then raise exception 'service_only'; end if;
  if v_ext is null then return jsonb_build_object('error', 'bad_input', 'message', 'external_id is required'); end if;
  select * into r from public.listing_imports where source = 'ig_tag' and external_id = v_ext;
  if r.id is not null then return jsonb_build_object('ok', true, 'already', true, 'import', public._ig_import_json(r)); end if;
  if not exists (select 1 from public.dealer_social_accounts where seller_id = v_seller and platform = 'instagram'
                  and verified_at is not null and revoked_at is null and listing_opt_in) then
    return jsonb_build_object('error', 'not_opted_in');
  end if;
  if jsonb_typeof(v_images) <> 'array' or jsonb_array_length(v_images) > v_max then
    return jsonb_build_object('error', 'too_many_photos');
  end if;
  v_err := public._ig_import_check_text(p_args->>'caption', nullif(p_args->>'permalink', ''));
  if v_err = 'caption_too_long' then return jsonb_build_object('error', v_err); end if;
  r := public._ig_import_create(v_seller, nullif(p_args->>'import_id', '')::uuid, 'ig_tag', 'received',
         p_args->>'caption', nullif(p_args->>'permalink', ''), v_ext, nullif(p_args->>'posted_at', '')::timestamptz,
         v_images, jsonb_array_length(v_images), public._ig_list_when_ready_ok(v_seller));
  if nullif(p_args->>'social_post_id', '') is not null then
    update public.listing_imports set social_post_id = (p_args->>'social_post_id')::uuid where id = r.id returning * into r;
  end if;
  return jsonb_build_object('ok', true, 'import', public._ig_import_json(r));
end $$;
revoke all on function public.ig_import_create_service(jsonb) from public, anon, authenticated;
grant execute on function public.ig_import_create_service(jsonb) to service_role;

-- ── 4. Upload screen and Android share (dealer) ─────────────────────────────
-- The photos are uploaded first to card-captures/<uid>/imports/<import id>/<n>.jpg, then this records the
-- import. Idempotent on p_import_id (the phone's id), so a retry from the outbox adds nothing.
create or replace function public.ig_import_upload(p_import_id uuid, p_source text, p_caption text, p_permalink text,
  p_images jsonb, p_list_when_ready boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_max int := public._ig_setting_int('ig_import_max_images', 10);
  v_n int; v_err text; im jsonb; v_idx int; v_seen int[] := '{}'; v_path text;
  v_caption text := nullif(trim(coalesce(p_caption, '')), '');
  v_link text := nullif(trim(coalesce(p_permalink, '')), '');
  v_lwr boolean; r public.listing_imports;
begin
  if not public._ig_is_seller() then return jsonb_build_object('error', 'not_a_seller'); end if;
  if p_import_id is null then return jsonb_build_object('error', 'bad_input'); end if;
  select * into r from public.listing_imports where id = p_import_id;
  if r.id is not null then
    if r.seller_id <> v_uid then return jsonb_build_object('error', 'bad_input'); end if;
    return jsonb_build_object('ok', true, 'already', true, 'import', public._ig_import_json(r));
  end if;
  if p_source not in ('upload', 'share') then return jsonb_build_object('error', 'bad_input'); end if;
  if jsonb_typeof(p_images) <> 'array' then return jsonb_build_object('error', 'no_photos'); end if;
  v_n := jsonb_array_length(p_images);
  if v_n = 0 then return jsonb_build_object('error', 'no_photos'); end if;
  if v_n > v_max then return jsonb_build_object('error', 'too_many_photos', 'max', v_max); end if;
  v_err := public._ig_import_check_text(v_caption, v_link);
  if v_err is not null then return jsonb_build_object('error', v_err); end if;
  if public._ig_dealer_imports_today(v_uid) >= public._ig_setting_int('ig_import_dealer_daily_imports', 20) then
    return jsonb_build_object('error', 'too_many_imports');
  end if;
  for im in select value from jsonb_array_elements(p_images) loop
    v_idx := (im->>'idx')::int;
    v_path := im->>'path';
    if v_idx is null or v_idx < 0 or v_idx >= v_max or v_idx = any(v_seen) then return jsonb_build_object('error', 'bad_input'); end if;
    v_seen := v_seen || v_idx;
    if v_path is null or v_path !~ ('^' || v_uid::text || '/imports/' || p_import_id::text || '/[0-9]+\.(jpg|png|webp)$') then
      return jsonb_build_object('error', 'bad_path');
    end if;
    if not exists (select 1 from storage.objects where bucket_id = 'card-captures' and name = v_path) then
      return jsonb_build_object('error', 'photo_missing', 'idx', v_idx);
    end if;
  end loop;
  v_lwr := coalesce(p_list_when_ready, false) and public._ig_list_when_ready_ok(v_uid);
  r := public._ig_import_create(v_uid, p_import_id, p_source, 'received', v_caption, v_link, null, null,
         p_images, v_n, v_lwr);
  return jsonb_build_object('ok', true, 'import', public._ig_import_json(r),
    'list_when_ready_off', coalesce(p_list_when_ready, false) and not v_lwr);
end $$;
revoke all on function public.ig_import_upload(uuid, text, text, text, jsonb, boolean) from public, anon;
grant execute on function public.ig_import_upload(uuid, text, text, text, jsonb, boolean) to authenticated;

create or replace function public.ig_my_imports(p_limit int default 20) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_today date := public._ig_today();
begin
  if not public._ig_is_seller() then return jsonb_build_object('error', 'not_a_seller'); end if;
  return jsonb_build_object('ok', true,
    'imports', coalesce((select jsonb_agg(public._ig_import_json(r) order by r.created_at desc)
                         from (select * from public.listing_imports where seller_id = v_uid
                                order by created_at desc limit least(greatest(coalesce(p_limit, 20), 1), 50)) r), '[]'::jsonb),
    'limits', jsonb_build_object(
      'max_images', public._ig_setting_int('ig_import_max_images', 10),
      'daily_images', public._ig_setting_int('ig_import_dealer_daily_images', 100),
      'images_today', (select coalesce(sum(image_count), 0) from public.listing_imports
                        where seller_id = v_uid and quota_day = v_today and status <> 'failed'),
      'daily_imports', public._ig_setting_int('ig_import_dealer_daily_imports', 20),
      'imports_today', public._ig_dealer_imports_today(v_uid)),
    'list_when_ready_available', public._ig_list_when_ready_ok(v_uid));
end $$;
revoke all on function public.ig_my_imports(int) from public, anon;
grant execute on function public.ig_my_imports(int) to authenticated;

-- ── 5. Seller MCP (needs the seller MCP migrations) ─────────────────────────
do $mcp$ begin
if to_regproc('public._mcp_require') is null or to_regproc('public._mcp_confirm_issue') is null then
  raise notice 'Seller MCP migrations not run: import_cards_from_photos skipped (run this file again after them).';
  return;
end if;

-- p_args (built by mcp-seller.js, never the photo bytes): {images: [{source:'upload', media_type, sha256, bytes} |
-- {source:'url', url}], caption, permalink}. Preview → confirm creates the import as 'uploading' and returns where
-- each uploaded photo goes; the server stores them and calls mcp_import_submit.
execute $f$
create or replace function public.mcp_import_cards_from_photos(p_args jsonb, p_confirm_token text default null,
  p_client_request_id uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $b$
declare
  v_uid uuid := public._mcp_require('inventory:write');
  v_images jsonb := p_args->'images';
  v_caption text := nullif(trim(coalesce(p_args->>'caption', '')), '');
  v_link text := nullif(trim(coalesce(p_args->>'permalink', '')), '');
  v_max int := public._ig_setting_int('ig_import_max_images', 10);
  v_n int; v_err text; v_replay jsonb; v_take text; v_state text; v_day date; v_ups int := 0; v_urls int := 0;
  im jsonb; i int := 0; v_rows jsonb := '[]'::jsonb; v_keys jsonb := '[]'::jsonb; v_id uuid := gen_random_uuid();
  v_ext text; r public.listing_imports; v_res jsonb;
begin
  if p_client_request_id is null then
    return jsonb_build_object('error', 'bad_input', 'message', 'client_request_id is required: a new UUID for this import, reused if you retry.');
  end if;
  v_replay := public._mcp_replay(p_client_request_id);
  if v_replay is not null then
    select * into r from public.listing_imports where id = (v_replay->>'import_id')::uuid and seller_id = v_uid;
    return jsonb_build_object('stage', 'applied', 'replayed', true,
      'result', v_replay || jsonb_build_object('import_status', coalesce(r.status, 'failed')));
  end if;
  if public._mcp_token_used(p_confirm_token) then return jsonb_build_object('error', 'token_used'); end if;
  if jsonb_typeof(v_images) <> 'array' or jsonb_array_length(v_images) = 0 then
    return jsonb_build_object('error', 'bad_input', 'message', format('Send 1 to %s photos of the post.', v_max));
  end if;
  v_n := jsonb_array_length(v_images);
  if v_n > v_max then return jsonb_build_object('error', 'bad_input', 'message', format('At most %s photos per import.', v_max)); end if;
  v_err := public._ig_import_check_text(v_caption, v_link);
  if v_err = 'caption_too_long' then return jsonb_build_object('error', 'bad_input', 'message', 'The caption is longer than Instagram allows (2,200 characters).'); end if;
  if v_err = 'bad_link' then return jsonb_build_object('error', 'bad_input', 'message', 'permalink must be an https://www.instagram.com/ link to the post.'); end if;
  for im in select value from jsonb_array_elements(v_images) loop
    if im->>'source' = 'upload' and im->>'media_type' in ('image/jpeg', 'image/png', 'image/webp') then v_ups := v_ups + 1;
    elsif im->>'source' = 'url' and coalesce(im->>'url', '') ~ '^https://' then v_urls := v_urls + 1;
    else return jsonb_build_object('error', 'bad_input', 'message', format('Photo %s: send base64 (JPEG, PNG or WebP) or an https url.', i + 1));
    end if;
    i := i + 1;
  end loop;
  if public._ig_dealer_imports_today(v_uid) >= public._ig_setting_int('ig_import_dealer_daily_imports', 20) then
    return jsonb_build_object('error', 'too_many_imports', 'message', 'The dealer has started the most imports allowed today. Try again tomorrow.');
  end if;
  v_day := public._ig_today();
  if (select coalesce(sum(image_count), 0) from public.listing_imports where seller_id = v_uid and quota_day = v_day and status <> 'failed') + v_n
     > public._ig_setting_int('ig_import_dealer_daily_images', 100) then v_day := null; end if;

  v_state := md5(v_uid::text);
  if p_confirm_token is null then
    return public._mcp_confirm_issue('import_cards_from_photos', p_args, v_state, jsonb_strip_nulls(jsonb_build_object(
      'action', 'Import cards from an Instagram post', 'photos', v_n, 'uploaded_photos', v_ups, 'photo_links', v_urls,
      'caption', left(v_caption, 300), 'post_link', v_link,
      'when', case when v_day is null then 'Daily limit reached: the photos are read tomorrow.' else 'The photos are read within a few minutes.' end,
      'note', 'CardShow finds every card in the photos and reads prices from the caption. The cards wait in the dealer''s review list in the CardShow app; nothing is added to inventory or listed until the dealer approves it there.')));
  end if;
  v_take := public._mcp_confirm_take('import_cards_from_photos', p_args, p_confirm_token, v_state);
  if v_take <> 'ok' then return jsonb_build_object('error', v_take); end if;

  i := 0;
  for im in select value from jsonb_array_elements(v_images) loop
    if im->>'source' = 'url' then
      v_rows := v_rows || jsonb_build_array(jsonb_build_object('idx', i, 'source_url', im->>'url'));
    else
      v_ext := case im->>'media_type' when 'image/png' then 'png' when 'image/webp' then 'webp' else 'jpg' end;
      v_keys := v_keys || jsonb_build_array(jsonb_build_object('idx', i,
                  'key', v_uid::text || '/imports/' || v_id::text || '/' || i || '.' || v_ext));
    end if;
    i := i + 1;
  end loop;
  r := public._ig_import_create(v_uid, v_id, 'mcp', case when v_ups = 0 then 'received' else 'uploading' end,
         v_caption, v_link, null, null, v_rows, v_n, false);
  v_res := jsonb_build_object('import_id', r.id, 'photos', v_n, 'upload_keys', v_keys,
    'waiting_for_limit', r.not_before > now(),
    'next', 'The cards appear in the dealer''s review list in the CardShow app (Instagram imports) once the photos are read.');
  perform public._mcp_store_result('import_cards_from_photos', p_client_request_id, p_args, v_res);
  return jsonb_build_object('stage', 'applied', 'result', v_res || jsonb_build_object('import_status', r.status));
end $b$
$f$;
execute 'revoke all on function public.mcp_import_cards_from_photos(jsonb, text, uuid) from public, anon';
execute 'grant execute on function public.mcp_import_cards_from_photos(jsonb, text, uuid) to authenticated';

-- After the server stored the uploaded photos: p_args {import_id, stored: [idx, ...]}. Records the photos that
-- arrived and hands the import to the reader. Repeats are harmless.
execute $f$
create or replace function public.mcp_import_submit(p_args jsonb) returns jsonb
language plpgsql security definer set search_path = public as $b$
declare
  v_uid uuid := public._mcp_require('inventory:write');
  r public.listing_imports; v_idx int; v_key text; v_obj text; n int;
begin
  select * into r from public.listing_imports where id = nullif(p_args->>'import_id', '')::uuid and seller_id = v_uid for update;
  if r.id is null then return jsonb_build_object('error', 'not_found'); end if;
  if r.status <> 'uploading' then return jsonb_build_object('ok', true, 'import', public._ig_import_json(r)); end if;
  for v_idx in select (value)::text::int from jsonb_array_elements(coalesce(p_args->'stored', '[]'::jsonb)) loop
    v_key := v_uid::text || '/imports/' || r.id::text || '/' || v_idx || '.';
    select name into v_obj from storage.objects where bucket_id = 'card-captures' and name in (v_key || 'jpg', v_key || 'png', v_key || 'webp') limit 1;
    if v_obj is not null then
      insert into public.listing_import_images (import_id, idx, seller_id, storage_path)
      values (r.id, v_idx, v_uid, v_obj) on conflict (import_id, idx) do nothing;
    end if;
  end loop;
  select count(*) into n from public.listing_import_images where import_id = r.id;
  update public.listing_imports set status = case when n > 0 then 'received' else 'failed' end, image_count = n,
         error = case when n = 0 then 'No photos arrived' end, updated_at = now()
   where id = r.id returning * into r;
  return jsonb_build_object('ok', true, 'import', public._ig_import_json(r));
end $b$
$f$;
execute 'revoke all on function public.mcp_import_submit(jsonb) from public, anon';
execute 'grant execute on function public.mcp_import_submit(jsonb) to authenticated';

execute $f$
create or replace function public.mcp_my_imports(p jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer set search_path = public as $b$
declare v_uid uuid := public._mcp_require('inventory:read');
begin
  return jsonb_build_object('imports', coalesce((select jsonb_agg(public._ig_import_json(r) order by r.created_at desc)
          from (select * from public.listing_imports where seller_id = v_uid order by created_at desc
                 limit least(greatest(coalesce((p->>'limit')::int, 10), 1), 50)) r), '[]'::jsonb));
end $b$
$f$;
execute 'revoke all on function public.mcp_my_imports(jsonb) from public, anon';
execute 'grant execute on function public.mcp_my_imports(jsonb) to authenticated';
end $mcp$;

-- Check: select proname from pg_proc where proname in ('ig_import_upload','ig_my_imports','ig_import_create_service',
--   'ig_listing_account_service','mcp_import_cards_from_photos','mcp_import_submit','mcp_my_imports');   -- 7 rows
