-- Instagram posts to inventory and marketplace listings, Phase 3: turning a post into cards (2026-12-08).
-- Spec: "CardShow: Instagram Posts to Inventory and Marketplace Listings, Build Spec v1".
--
-- Run after 20261220120000_ig_listings_intake.sql. Re-runnable. Everything here is for the background job
-- (netlify/functions/ig-listing-import-background.js, service key); dealers get nothing new to call.
--
-- 1. listing_imports: next_attempt_at (retry backoff), caption_read (what the caption said, per post),
--    read_at. Settings: ig_import_max_attempts 5, ig_import_cardsight_monthly 250.
-- 2. ig_import_usage: CardSight cross-checks used by imports per month (the plan is 750 calls a month,
--    shared with comps and Show Mode, so imports get at most 250).
-- 3. Service-role functions: ig_import_claim_service (lock + claim), ig_import_finish_service (items in,
--    import ready / ignored), ig_import_fail_service (retry with backoff, failed after 5 tries),
--    ig_cardsight_claim_service (budget), ig_import_expire_uploads_service (MCP imports never finished),
--    ig_dealer_pickup_shows_service (shows a caption's "pickup at <show>" can match).
--
-- Nothing here adds cards to inventory (Phase 4) or lists them (Phase 5).

-- ── 1. Columns and settings ──────────────────────────────────────────────────
alter table public.listing_imports
  add column if not exists next_attempt_at timestamptz,
  add column if not exists caption_read jsonb,
  add column if not exists read_at timestamptz;

drop index if exists public.listing_imports_status_idx;
create index if not exists listing_imports_status_idx on public.listing_imports (status, updated_at)
  where status in ('uploading', 'received', 'processing');

insert into public.marketplace_settings (key, value) values
  ('ig_import_max_attempts', '5'::jsonb),
  ('ig_import_cardsight_monthly', '250'::jsonb)
on conflict (key) do nothing;

-- ── 2. CardSight budget for imports ──────────────────────────────────────────
create table if not exists public.ig_import_usage (
  month           date primary key,
  cardsight_calls integer not null default 0,
  claude_images   integer not null default 0,
  updated_at      timestamptz not null default now()
);
alter table public.ig_import_usage enable row level security;
revoke all on public.ig_import_usage from public, anon, authenticated;
grant all on public.ig_import_usage to service_role;

-- One CardSight cross-check for an import image, if this month's budget has room. Returns true when the job
-- may call CardSight. Months are Pacific calendar months.
create or replace function public.ig_cardsight_claim_service() returns boolean
language plpgsql security definer set search_path = public as $$
declare v_month date := date_trunc('month', public._ig_today())::date;
        v_cap int := public._ig_setting_int('ig_import_cardsight_monthly', 250);
        v_ok boolean;
begin
  if not public._listing_is_service() then raise exception 'service_role_only'; end if;
  insert into public.ig_import_usage (month) values (v_month) on conflict (month) do nothing;
  update public.ig_import_usage set cardsight_calls = cardsight_calls + 1, updated_at = now()
   where month = v_month and cardsight_calls < v_cap
  returning true into v_ok;
  return coalesce(v_ok, false);
end $$;
revoke all on function public.ig_cardsight_claim_service() from public, anon, authenticated;
grant execute on function public.ig_cardsight_claim_service() to service_role;

-- ── 3. Claim, finish, fail ───────────────────────────────────────────────────
-- Claims imports that are due: 'received', or 'processing' with a claim older than 15 minutes (a job that
-- died). Holds imports until their daily-limit day (not_before) and their retry time (next_attempt_at).
-- A stuck import that already used every try is failed instead of claimed. With p_import_id, only that one.
create or replace function public.ig_import_claim_service(p_import_id uuid default null, p_limit int default 3)
returns setof public.listing_imports language plpgsql security definer set search_path = public as $$
declare v_max int := public._ig_setting_int('ig_import_max_attempts', 5);
begin
  if not public._listing_is_service() then raise exception 'service_role_only'; end if;
  update public.listing_imports
     set status = 'failed', error = coalesce(error, 'Reading this post kept failing. Try adding it again.'),
         claimed_at = null, updated_at = now()
   where status = 'processing' and claimed_at < now() - interval '15 minutes' and attempts >= v_max
     and (p_import_id is null or id = p_import_id);
  return query
  with due as (
    select id from public.listing_imports
     where (status = 'received' or (status = 'processing' and claimed_at < now() - interval '15 minutes'))
       and coalesce(not_before, '-infinity'::timestamptz) <= now()
       and coalesce(next_attempt_at, '-infinity'::timestamptz) <= now()
       and (p_import_id is null or id = p_import_id)
     order by coalesce(next_attempt_at, created_at), created_at
     limit greatest(1, least(coalesce(p_limit, 3), 20))
     for update skip locked)
  update public.listing_imports l
     set status = 'processing', claimed_at = now(), attempts = l.attempts + 1, error = null, updated_at = now()
    from due where l.id = due.id
  returning l.*;
end $$;
revoke all on function public.ig_import_claim_service(uuid, int) from public, anon, authenticated;
grant execute on function public.ig_import_claim_service(uuid, int) to service_role;

-- The job's result for one claimed import. p_status 'ready' (items found) or 'ignored' (the caption says the
-- cards are sold: intent 'sale', no items). Items replace any earlier undecided items of this import, so a
-- second run never doubles them. The seller always comes from the import, never from p_items. A pickup show
-- is kept only when the dealer is in it.
create or replace function public.ig_import_finish_service(p_import_id uuid, p_status text, p_intent text,
  p_items jsonb, p_caption_read jsonb, p_error text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r public.listing_imports; it jsonb; n int := 0; v_show text;
begin
  if not public._listing_is_service() then raise exception 'service_role_only'; end if;
  if p_status not in ('ready', 'ignored') then raise exception 'bad_status'; end if;
  if p_intent is not null and p_intent not in ('listing', 'sale', 'other') then raise exception 'bad_intent'; end if;
  select * into r from public.listing_imports where id = p_import_id for update;
  if not found then return jsonb_build_object('error', 'not_found'); end if;
  if r.status <> 'processing' then return jsonb_build_object('error', 'not_processing', 'status', r.status); end if;

  delete from public.listing_import_items where import_id = r.id and status in ('pending', 'needs_look');
  if p_status = 'ready' then
    for it in select value from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) loop
      v_show := nullif(it->>'pickup_show_id', '');
      if v_show is not null and not exists (select 1 from public.show_sellers ss
                                              where ss.show_id = v_show and ss.seller_id = r.seller_id) then
        v_show := null;
      end if;
      insert into public.listing_import_items (import_id, seller_id, image_idx, box, crop_capture_id, identification,
             confidence, player, year, card_set, card_number, parallel, grader, grade, cert_number, catalog_card_id,
             price_cents, price_source, lot_group, accepts_offers, ship, pickup_show_id, caption_notes, status, reason)
      values (r.id, r.seller_id, nullif(it->>'image_idx', '')::int, it->'box', nullif(it->>'crop_capture_id', '')::uuid,
             it->'identification', nullif(it->>'confidence', '')::numeric,
             left(nullif(it->>'player', ''), 120), left(nullif(it->>'year', ''), 9), left(nullif(it->>'card_set', ''), 160),
             left(nullif(it->>'card_number', ''), 40), left(nullif(it->>'parallel', ''), 120),
             left(nullif(it->>'grader', ''), 40), left(nullif(it->>'grade', ''), 10), left(nullif(it->>'cert_number', ''), 40),
             left(nullif(it->>'catalog_card_id', ''), 80),
             case when (it->>'price_cents') ~ '^\d{1,9}$' and (it->>'price_cents')::int > 0 then (it->>'price_cents')::int end,
             case when it->>'price_source' in ('caption_card', 'caption_lot') then it->>'price_source' else 'none' end,
             nullif(it->>'lot_group', '')::int,
             case when it->>'accepts_offers' in ('true', 'false') then (it->>'accepts_offers')::boolean end,
             case when it->>'ship' in ('true', 'false') then (it->>'ship')::boolean end,
             v_show, it->'caption_notes',
             case when it->>'status' in ('pending', 'needs_look', 'rejected') then it->>'status' else 'needs_look' end,
             left(nullif(it->>'reason', ''), 200));
      n := n + 1;
    end loop;
  end if;

  update public.listing_imports
     set status = p_status, intent = coalesce(p_intent, intent), caption_read = p_caption_read,
         error = left(p_error, 300), read_at = now(), claimed_at = null, next_attempt_at = null, updated_at = now()
   where id = r.id;
  insert into public.ig_import_usage (month, claude_images)
  values (date_trunc('month', public._ig_today())::date, r.image_count)
  on conflict (month) do update set claude_images = public.ig_import_usage.claude_images + excluded.claude_images,
                                    updated_at = now();
  return jsonb_build_object('ok', true, 'items', n);
end $$;
revoke all on function public.ig_import_finish_service(uuid, text, text, jsonb, jsonb, text) from public, anon, authenticated;
grant execute on function public.ig_import_finish_service(uuid, text, text, jsonb, jsonb, text) to service_role;

-- A try that didn't work. p_retry: back to 'received' after 1, 2, 4, 8 minutes; after the last try (or with
-- p_retry false) the import is failed with p_error, which the dealer sees.
create or replace function public.ig_import_fail_service(p_import_id uuid, p_error text, p_retry boolean default true)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r public.listing_imports; v_max int := public._ig_setting_int('ig_import_max_attempts', 5);
begin
  if not public._listing_is_service() then raise exception 'service_role_only'; end if;
  select * into r from public.listing_imports where id = p_import_id for update;
  if not found then return jsonb_build_object('error', 'not_found'); end if;
  if r.status <> 'processing' then return jsonb_build_object('error', 'not_processing', 'status', r.status); end if;
  if coalesce(p_retry, true) and r.attempts < v_max then
    update public.listing_imports
       set status = 'received', claimed_at = null, error = left(p_error, 300), updated_at = now(),
           next_attempt_at = now() + make_interval(mins => power(2, greatest(r.attempts, 1) - 1)::int)
     where id = r.id;
    return jsonb_build_object('ok', true, 'status', 'received', 'attempts', r.attempts);
  end if;
  update public.listing_imports
     set status = 'failed', claimed_at = null, next_attempt_at = null, error = left(p_error, 300), updated_at = now()
   where id = r.id;
  return jsonb_build_object('ok', true, 'status', 'failed', 'attempts', r.attempts);
end $$;
revoke all on function public.ig_import_fail_service(uuid, text, boolean) from public, anon, authenticated;
grant execute on function public.ig_import_fail_service(uuid, text, boolean) to service_role;

-- MCP imports whose photos never arrived (the assistant stopped after the confirm): failed after 24 hours.
create or replace function public.ig_import_expire_uploads_service() returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not public._listing_is_service() then raise exception 'service_role_only'; end if;
  update public.listing_imports
     set status = 'failed', error = 'The photos never finished uploading. Send them again.', updated_at = now()
   where status = 'uploading' and created_at < now() - interval '24 hours';
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.ig_import_expire_uploads_service() from public, anon, authenticated;
grant execute on function public.ig_import_expire_uploads_service() to service_role;

-- Shows a caption's "pickup at <show>" can match: shows the dealer is in that haven't ended.
create or replace function public.ig_dealer_pickup_shows_service(p_seller uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v jsonb;
begin
  if not public._listing_is_service() then raise exception 'service_role_only'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'city', s.city, 'venue', s.venue,
           'start_date', s.start_date, 'end_date', s.end_date, 'table_number', ss.table_number)
           order by s.start_date nulls last), '[]'::jsonb)
    into v
    from public.show_sellers ss join public.shows s on s.id = ss.show_id
   where ss.seller_id = p_seller
     and coalesce(s.end_date, s.start_date, public._ig_today()) >= public._ig_today()
     and coalesce(s.status, '') <> 'past';
  return v;
end $$;
revoke all on function public.ig_dealer_pickup_shows_service(uuid) from public, anon, authenticated;
grant execute on function public.ig_dealer_pickup_shows_service(uuid) to service_role;

-- Check: select count(*) from pg_proc where proname in ('ig_cardsight_claim_service', 'ig_import_claim_service',
--   'ig_import_finish_service', 'ig_import_fail_service', 'ig_import_expire_uploads_service',
--   'ig_dealer_pickup_shows_service');  -- 6
