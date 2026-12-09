-- Instagram posts to inventory and marketplace listings, Phase 1 (2026-12-04).
-- Spec: "CardShow: Instagram Posts to Inventory and Marketplace Listings, Build Spec v1".
-- Phase 0 report: docs/ig-listings-phase0.md.
--
-- Run after the marketplace migrations (uses marketplace_settings / _listing_setting) and the
-- Show Mode sales migration (card_captures). Re-runnable.
--
-- 1. dealer_social_accounts   a dealer's Instagram account, verified with a code in a tagged post
-- 2. dealer_listing_defaults  offer / delivery defaults on the server (were localStorage only)
-- 3. listing_imports, listing_import_images, listing_import_items  (filled from Phase 2)
-- 4. card_captures.entry_point gains 'instagram'
-- 5. Functions: ig_start_verification, ig_complete_verification_service (service role),
--    ig_set_listing_options, ig_revoke, ig_my_account, set_listing_defaults
--
-- Nothing here writes social_sales, show_floor_transactions or any listing status.

-- ── 1. Accounts ───────────────────────────────────────────────────────────────
create table if not exists public.dealer_social_accounts (
  id                      uuid primary key default gen_random_uuid(),
  seller_id               uuid not null references public.sellers(id) on delete cascade,
  platform                text not null default 'instagram' check (platform in ('instagram')),
  username                text not null check (username ~ '^[a-z0-9._]{1,30}$'),
  ig_user_id              text,
  verified_at             timestamptz,
  verify_method           text check (verify_method in ('code', 'oauth')),
  verify_code_hash        text,
  verify_code_expires_at  timestamptz,
  listing_opt_in          boolean not null default false,
  auto_list               boolean not null default false,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now(),
  revoked_at              timestamptz,
  check (not auto_list or listing_opt_in)
);
-- One active row per dealer per platform.
create unique index if not exists dealer_social_accounts_active_idx
  on public.dealer_social_accounts (seller_id, platform) where revoked_at is null;
-- An Instagram account can belong to only one dealer.
create unique index if not exists dealer_social_accounts_verified_idx
  on public.dealer_social_accounts (platform, username) where verified_at is not null and revoked_at is null;
create index if not exists dealer_social_accounts_username_idx
  on public.dealer_social_accounts (platform, username) where revoked_at is null;

alter table public.dealer_social_accounts enable row level security;
drop policy if exists dealer_social_accounts_read_own on public.dealer_social_accounts;
create policy dealer_social_accounts_read_own on public.dealer_social_accounts
  for select to authenticated using (seller_id = auth.uid());
revoke all on public.dealer_social_accounts from public, anon, authenticated;
-- The code hash is never readable by the app.
grant select (id, seller_id, platform, username, verified_at, verify_method, verify_code_expires_at,
              listing_opt_in, auto_list, created_at, updated_at, revoked_at)
  on public.dealer_social_accounts to authenticated;
grant all on public.dealer_social_accounts to service_role;

-- ── 2. Listing defaults ───────────────────────────────────────────────────────
create table if not exists public.dealer_listing_defaults (
  seller_id            uuid primary key references public.sellers(id) on delete cascade,
  accepts_offers       boolean not null default true,
  ship                 boolean not null default true,
  flat_shipping_cents  integer check (flat_shipping_cents is null or flat_shipping_cents between 0 and 100000),
  pickup               boolean not null default false,
  pickup_show_id       text references public.shows(id) on delete set null,
  updated_at           timestamptz not null default now(),
  check (ship or pickup)
);
alter table public.dealer_listing_defaults enable row level security;
drop policy if exists dealer_listing_defaults_read_own on public.dealer_listing_defaults;
create policy dealer_listing_defaults_read_own on public.dealer_listing_defaults
  for select to authenticated using (seller_id = auth.uid());
revoke all on public.dealer_listing_defaults from public, anon, authenticated;
grant select on public.dealer_listing_defaults to authenticated;
grant all on public.dealer_listing_defaults to service_role;

-- ── 3. Imports ────────────────────────────────────────────────────────────────
create table if not exists public.listing_imports (
  id                 uuid primary key default gen_random_uuid(),
  seller_id          uuid not null references public.sellers(id) on delete cascade,
  source             text not null check (source in ('ig_tag', 'ig_connected', 'share', 'upload', 'mcp')),
  external_id        text,
  permalink          text,
  caption            text,
  caption_hash       text,
  posted_at          timestamptz,
  social_post_id     uuid,
  status             text not null default 'received'
                     check (status in ('received', 'processing', 'ready', 'failed', 'ignored', 'done')),
  intent             text check (intent in ('listing', 'sale', 'other')),
  error              text,
  attempts           integer not null default 0,
  image_count        integer not null default 0,
  claimed_at         timestamptz,
  source_checked_at  timestamptz,
  source_deleted_at  timestamptz,
  sold_marked_at     timestamptz,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
create unique index if not exists listing_imports_external_idx
  on public.listing_imports (source, external_id) where external_id is not null;
create index if not exists listing_imports_seller_idx on public.listing_imports (seller_id, created_at desc);
create index if not exists listing_imports_status_idx on public.listing_imports (status, updated_at)
  where status in ('received', 'processing');

create table if not exists public.listing_import_images (
  import_id     uuid not null references public.listing_imports(id) on delete cascade,
  idx           integer not null check (idx between 0 and 19),
  seller_id     uuid not null references public.sellers(id) on delete cascade,
  storage_path  text not null,
  width         integer,
  height        integer,
  purge_after   timestamptz,
  created_at    timestamptz not null default now(),
  primary key (import_id, idx)
);

create table if not exists public.listing_import_items (
  id                uuid primary key default gen_random_uuid(),
  import_id         uuid not null references public.listing_imports(id) on delete cascade,
  seller_id         uuid not null references public.sellers(id) on delete cascade,
  image_idx         integer,
  box               jsonb,
  crop_capture_id   uuid,
  identification    jsonb,
  confidence        numeric,
  player            text,
  year              text,
  card_set          text,
  card_number       text,
  parallel          text,
  grader            text,
  grade             text,
  cert_number       text,
  catalog_card_id   text,
  price_cents       integer check (price_cents is null or price_cents > 0),
  price_source      text not null default 'none' check (price_source in ('caption_card', 'caption_lot', 'none')),
  lot_group         integer,
  accepts_offers    boolean,
  ship              boolean,
  pickup_show_id    text,
  caption_notes     jsonb,
  status            text not null default 'pending'
                    check (status in ('pending', 'needs_look', 'duplicate', 'flagged', 'added', 'listed', 'rejected')),
  inventory_id      uuid references public.inventory(id) on delete set null,
  reason            text,
  edited_fields     text[] not null default '{}',
  decided_at        timestamptz,
  decided_by        text check (decided_by in ('dealer', 'auto')),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create index if not exists listing_import_items_import_idx on public.listing_import_items (import_id);
create index if not exists listing_import_items_seller_idx on public.listing_import_items (seller_id, status);

do $$ declare t text; begin
  foreach t in array array['listing_imports', 'listing_import_images', 'listing_import_items'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_read_own', t);
    execute format('create policy %I on public.%I for select to authenticated using (seller_id = auth.uid())', t || '_read_own', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;

-- ── 4. card_captures.entry_point gains 'instagram' ────────────────────────────
do $$ declare c record; begin
  if to_regclass('public.card_captures') is null then return; end if;
  for c in select conname from pg_constraint
            where conrelid = 'public.card_captures'::regclass and contype = 'c'
              and pg_get_constraintdef(oid) ~ '\mentry_point\M' and pg_get_constraintdef(oid) !~ 'instagram' loop
    execute format('alter table public.card_captures drop constraint %I', c.conname);
  end loop;
  if not exists (select 1 from pg_constraint where conrelid = 'public.card_captures'::regclass
                  and conname = 'card_captures_entry_point_check') then
    alter table public.card_captures add constraint card_captures_entry_point_check
      check (entry_point in ('sell_card', 'manual_sale', 'case_scan', 'instagram'));
  end if;
end $$;

-- inventory.source was made in the dashboard. If production has a check on it, Phase 4 adds
-- 'instagram' the same way the seller MCP handles 'agent'. Here we only report it.
do $$ begin
  if exists (select 1 from pg_constraint where conrelid = 'public.inventory'::regclass and contype = 'c'
              and pg_get_constraintdef(oid) ~ '\msource\M' and pg_get_constraintdef(oid) !~ 'instagram') then
    raise notice 'inventory.source has a check without ''instagram''; Phase 4 must add it';
  end if;
end $$;

-- Pilot switch for automatic listing (also needs IG_AUTO_LIST_ENABLED=true in Netlify for the job).
insert into public.marketplace_settings (key, value) values ('ig_auto_list_enabled', 'false'::jsonb)
on conflict (key) do nothing;

-- ── 5. Functions ──────────────────────────────────────────────────────────────
create or replace function public._ig_norm_username(p text) returns text
language sql immutable as $$
  select nullif(lower(regexp_replace(trim(coalesce(p, '')), '^@+', '')), '')
$$;

create or replace function public._ig_code_hash(p text) returns text
language sql immutable as $$
  select encode(sha256(convert_to(upper(trim(coalesce(p, ''))), 'UTF8')), 'hex')
$$;

create or replace function public._ig_is_seller() returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and exists (select 1 from public.sellers where id = auth.uid())
$$;
revoke all on function public._ig_is_seller() from public, anon;
grant execute on function public._ig_is_seller() to authenticated;

-- What the app shows: the dealer's account, without the code hash.
create or replace function public._ig_account_json(p_row public.dealer_social_accounts) returns jsonb
language sql stable security definer set search_path = public as $$
  select case when p_row.id is null then null else jsonb_build_object(
    'username', p_row.username,
    'verified', p_row.verified_at is not null,
    'verified_at', p_row.verified_at,
    'verify_method', p_row.verify_method,
    'code_pending', p_row.verified_at is null and p_row.verify_code_hash is not null and p_row.verify_code_expires_at > now(),
    'code_expires_at', case when p_row.verified_at is null then p_row.verify_code_expires_at end,
    'listing_opt_in', p_row.listing_opt_in,
    'auto_list', p_row.auto_list) end
$$;
revoke all on function public._ig_account_json(public.dealer_social_accounts) from public, anon, authenticated;

create or replace function public._ig_auto_list_available() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((public._listing_setting('ig_auto_list_enabled', 'false'::jsonb))::text = 'true', false)
$$;
revoke all on function public._ig_auto_list_available() from public, anon, authenticated;

create or replace function public.ig_my_account() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare r public.dealer_social_accounts;
begin
  if not public._ig_is_seller() then return jsonb_build_object('error', 'not_a_seller'); end if;
  select * into r from public.dealer_social_accounts
   where seller_id = auth.uid() and platform = 'instagram' and revoked_at is null;
  return jsonb_build_object('ok', true, 'account', public._ig_account_json(r),
                            'auto_list_available', public._ig_auto_list_available());
end $$;
revoke all on function public.ig_my_account() from public, anon;
grant execute on function public.ig_my_account() to authenticated;

-- Start (or restart) verification: a new code, valid 48 hours. The code is returned once;
-- only its hash is stored.
create or replace function public.ig_start_verification(p_username text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_user text := public._ig_norm_username(p_username);
  v_abc constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  v_bytes bytea := decode(md5(gen_random_uuid()::text || clock_timestamp()::text || random()::text), 'hex');
  v_code text := 'CS-'; i int;
  v_exp timestamptz := now() + interval '48 hours';
  r public.dealer_social_accounts;
begin
  if not public._ig_is_seller() then return jsonb_build_object('error', 'not_a_seller'); end if;
  if v_user is null or v_user !~ '^[a-z0-9._]{1,30}$' then return jsonb_build_object('error', 'bad_username'); end if;
  if exists (select 1 from public.dealer_social_accounts where platform = 'instagram' and username = v_user
              and verified_at is not null and revoked_at is null and seller_id <> v_uid) then
    return jsonb_build_object('error', 'username_taken');
  end if;
  -- At most 10 codes a day per dealer.
  if (select count(*) from public.dealer_social_accounts where seller_id = v_uid and created_at > now() - interval '1 day') >= 10 then
    return jsonb_build_object('error', 'too_many_codes');
  end if;
  for i in 0..4 loop v_code := v_code || substr(v_abc, 1 + (get_byte(v_bytes, i) % length(v_abc)), 1); end loop;

  select * into r from public.dealer_social_accounts
   where seller_id = v_uid and platform = 'instagram' and revoked_at is null for update;
  if r.id is not null and r.username = v_user and r.verified_at is not null then
    return jsonb_build_object('ok', true, 'already_verified', true, 'account', public._ig_account_json(r));
  end if;
  if r.id is not null and r.username <> v_user then
    -- A different account: the old one stops (its listings stay).
    update public.dealer_social_accounts set revoked_at = now(), listing_opt_in = false, auto_list = false,
           verify_code_hash = null, updated_at = now() where id = r.id;
    r := null;
  end if;
  if r.id is null then
    insert into public.dealer_social_accounts (seller_id, platform, username, verify_code_hash, verify_code_expires_at)
    values (v_uid, 'instagram', v_user, public._ig_code_hash(v_code), v_exp) returning * into r;
  else
    update public.dealer_social_accounts set verify_code_hash = public._ig_code_hash(v_code),
           verify_code_expires_at = v_exp, updated_at = now() where id = r.id returning * into r;
  end if;
  return jsonb_build_object('ok', true, 'code', v_code, 'expires_at', v_exp, 'account', public._ig_account_json(r));
end $$;
revoke all on function public.ig_start_verification(text) from public, anon;
grant execute on function public.ig_start_verification(text) to authenticated;

-- Called by the tag collector (service key) when a post from p_username tagging @cardshow.io
-- has p_code in its caption.
create or replace function public.ig_complete_verification_service(p_username text, p_code text, p_ig_user_id text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_user text := public._ig_norm_username(p_username); r public.dealer_social_accounts;
begin
  if not public._listing_is_service() and current_user in ('anon', 'authenticated') then raise exception 'service_only'; end if;
  if v_user is null or nullif(trim(coalesce(p_code, '')), '') is null then return jsonb_build_object('error', 'no_match'); end if;
  select * into r from public.dealer_social_accounts
   where platform = 'instagram' and username = v_user and revoked_at is null and verified_at is null
     and verify_code_hash = public._ig_code_hash(p_code) and verify_code_expires_at > now()
   for update;
  if r.id is null then
    if exists (select 1 from public.dealer_social_accounts where platform = 'instagram' and username = v_user
                and revoked_at is null and verify_code_hash = public._ig_code_hash(p_code) and verified_at is null) then
      return jsonb_build_object('error', 'code_expired');
    end if;
    return jsonb_build_object('error', 'no_match');
  end if;
  if exists (select 1 from public.dealer_social_accounts where platform = 'instagram' and username = v_user
              and verified_at is not null and revoked_at is null and id <> r.id) then
    return jsonb_build_object('error', 'username_taken');
  end if;
  update public.dealer_social_accounts set verified_at = now(), verify_method = 'code', ig_user_id = coalesce(p_ig_user_id, ig_user_id),
         verify_code_hash = null, verify_code_expires_at = null, updated_at = now()
   where id = r.id;
  return jsonb_build_object('ok', true, 'seller_id', r.seller_id, 'username', v_user);
end $$;
revoke all on function public.ig_complete_verification_service(text, text, text) from public, anon, authenticated;
grant execute on function public.ig_complete_verification_service(text, text, text) to service_role;

create or replace function public.ig_set_listing_options(p_opt_in boolean, p_auto_list boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r public.dealer_social_accounts; v_auto boolean := coalesce(p_auto_list, false);
begin
  if not public._ig_is_seller() then return jsonb_build_object('error', 'not_a_seller'); end if;
  select * into r from public.dealer_social_accounts
   where seller_id = auth.uid() and platform = 'instagram' and revoked_at is null for update;
  if r.id is null then return jsonb_build_object('error', 'no_account'); end if;
  if v_auto then
    if not coalesce(p_opt_in, false) then return jsonb_build_object('error', 'auto_list_needs_opt_in'); end if;
    if r.verified_at is null then return jsonb_build_object('error', 'not_verified'); end if;
    if not public._ig_auto_list_available() then return jsonb_build_object('error', 'auto_list_unavailable'); end if;
  end if;
  update public.dealer_social_accounts set listing_opt_in = coalesce(p_opt_in, false), auto_list = v_auto, updated_at = now()
   where id = r.id returning * into r;
  return jsonb_build_object('ok', true, 'account', public._ig_account_json(r));
end $$;
revoke all on function public.ig_set_listing_options(boolean, boolean) from public, anon;
grant execute on function public.ig_set_listing_options(boolean, boolean) to authenticated;

create or replace function public.ig_revoke() returns jsonb
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not public._ig_is_seller() then return jsonb_build_object('error', 'not_a_seller'); end if;
  update public.dealer_social_accounts set revoked_at = now(), listing_opt_in = false, auto_list = false,
         verify_code_hash = null, updated_at = now()
   where seller_id = auth.uid() and platform = 'instagram' and revoked_at is null;
  get diagnostics n = row_count;
  return jsonb_build_object('ok', true, 'revoked', n > 0);
end $$;
revoke all on function public.ig_revoke() from public, anon;
grant execute on function public.ig_revoke() to authenticated;

-- Same rules as the Marketplace panel: at least one delivery mode, shipping $0–$1,000,
-- a pickup show the dealer joined.
create or replace function public.set_listing_defaults(p_accepts_offers boolean, p_ship boolean,
  p_flat_shipping_cents integer, p_pickup boolean, p_pickup_show_id text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_show text := nullif(trim(coalesce(p_pickup_show_id, '')), ''); r public.dealer_listing_defaults;
begin
  if not public._ig_is_seller() then return jsonb_build_object('error', 'not_a_seller'); end if;
  if not coalesce(p_ship, false) and not coalesce(p_pickup, false) then return jsonb_build_object('error', 'no_delivery'); end if;
  if p_flat_shipping_cents is not null and (p_flat_shipping_cents < 0 or p_flat_shipping_cents > 100000) then
    return jsonb_build_object('error', 'bad_shipping');
  end if;
  if v_show is not null and not coalesce(p_pickup, false) then v_show := null; end if;
  if v_show is not null and not exists (select 1 from public.show_sellers where show_id = v_show and seller_id = v_uid) then
    return jsonb_build_object('error', 'pickup_show_not_joined');
  end if;
  insert into public.dealer_listing_defaults as d (seller_id, accepts_offers, ship, flat_shipping_cents, pickup, pickup_show_id, updated_at)
  values (v_uid, coalesce(p_accepts_offers, true), coalesce(p_ship, false),
          case when coalesce(p_ship, false) then p_flat_shipping_cents end, coalesce(p_pickup, false), v_show, now())
  on conflict (seller_id) do update set accepts_offers = excluded.accepts_offers, ship = excluded.ship,
     flat_shipping_cents = excluded.flat_shipping_cents, pickup = excluded.pickup,
     pickup_show_id = excluded.pickup_show_id, updated_at = now()
  returning * into r;
  return jsonb_build_object('ok', true, 'defaults', to_jsonb(r) - 'seller_id');
end $$;
revoke all on function public.set_listing_defaults(boolean, boolean, integer, boolean, text) from public, anon;
grant execute on function public.set_listing_defaults(boolean, boolean, integer, boolean, text) to authenticated;
