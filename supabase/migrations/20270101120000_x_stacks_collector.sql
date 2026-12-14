-- X stack sales, Phase 3: getting posts in from X (2026-12-14).
-- Spec: "CardShow: X Instant Listing for Stack Sales, Build Spec v1", Phase 3. Phase 0: docs/x-stacks-phase0.md.
--
-- Run after 20261231120000_x_stacks_take.sql and the Instagram listings migrations (20261220 intake at least;
-- the automatic-listing guard in section 7 needs 20261223 review and is skipped with a NOTICE without it).
-- Re-runnable. Check query at the bottom returns 8.
--
-- 1. listing_imports.x_post_id: one import per X post, whatever brought it in (collector or the "From X" upload).
-- 2. Cursors: stack_event_sellers.x_since_id (hashtag search per seller), x_threads (the seller's own thread replies).
-- 3. x_collector_runs: one row per collector run (reads, cost, imports, why it stopped). Platform owner reads.
-- 4. Daily photo caps for X: 300 per joined seller, 3,000 for the platform (marketplace_settings).
-- 5. Service role (x-stack-collector.js): x_collector_targets_service, x_imported_ids_service, x_import_create_service,
--    x_cursor_update_service, x_collector_log_service, x_budget_alert_claim_service.
-- 6. Dealer: x_import_upload (the import screen's "From X": post link + text + photos + the sale).
-- 7. Instagram's automatic listing never lists an X import (Phase 4 adds the X rules).
--
-- Nothing here reads cards, lists anything or writes a sale. Imports wait in 'received' for the import job.

-- ── 1. One import per X post ────────────────────────────────────────────────
alter table public.listing_imports add column if not exists x_post_id text
  check (x_post_id is null or x_post_id ~ '^[0-9]{1,25}$');
create unique index if not exists listing_imports_x_post_idx on public.listing_imports (x_post_id) where x_post_id is not null;

-- ── 2. Cursors ──────────────────────────────────────────────────────────────
alter table public.stack_event_sellers
  add column if not exists x_since_id text check (x_since_id is null or x_since_id ~ '^[0-9]{1,25}$'),
  add column if not exists x_checked_at timestamptz;

create table if not exists public.x_threads (
  event_id        uuid not null references public.stack_events(id) on delete cascade,
  conversation_id text not null check (conversation_id ~ '^[0-9]{1,25}$'),
  seller_id       uuid not null references public.sellers(id) on delete cascade,
  root_import_id  uuid references public.listing_imports(id) on delete set null,
  since_id        text check (since_id is null or since_id ~ '^[0-9]{1,25}$'),
  checked_at      timestamptz,
  created_at      timestamptz not null default now(),
  primary key (event_id, conversation_id)
);
create index if not exists x_threads_seller_idx on public.x_threads (seller_id);
alter table public.x_threads enable row level security;
drop policy if exists x_threads_read on public.x_threads;
create policy x_threads_read on public.x_threads for select to authenticated
  using (seller_id = auth.uid() or public._xs_is_platform_admin());
revoke all on public.x_threads from public, anon, authenticated;
grant select on public.x_threads to authenticated;
grant all on public.x_threads to service_role;

-- ── 3. Run log ──────────────────────────────────────────────────────────────
create table if not exists public.x_collector_runs (
  id             uuid primary key default gen_random_uuid(),
  trigger        text not null default 'schedule' check (trigger in ('schedule', 'manual')),
  started_at     timestamptz not null default now(),
  finished_at    timestamptz,
  events         integer not null default 0,
  requests       integer not null default 0,
  posts_read     integer not null default 0,
  imported       integer not null default 0,
  thread_imports integer not null default 0,
  skipped        jsonb not null default '{}'::jsonb,
  cost_cents     integer not null default 0,
  day_cost_cents integer,
  budget_cents   integer,
  stopped        text,
  error          text
);
create index if not exists x_collector_runs_started_idx on public.x_collector_runs (started_at desc);
alter table public.x_collector_runs enable row level security;
drop policy if exists x_collector_runs_read on public.x_collector_runs;
create policy x_collector_runs_read on public.x_collector_runs for select to authenticated
  using (public._xs_is_platform_admin());
revoke all on public.x_collector_runs from public, anon, authenticated;
grant select on public.x_collector_runs to authenticated;
grant all on public.x_collector_runs to service_role;

-- ── 4. Daily photo caps ─────────────────────────────────────────────────────
insert into public.marketplace_settings (key, value) values
  ('x_import_dealer_daily_images', '300'::jsonb),
  ('x_import_platform_daily_images', '3000'::jsonb),
  ('x_import_max_images', '10'::jsonb)
on conflict (key) do nothing;

-- The first day (Pacific) from today with room for p_n more photos: X imports use the X caps (300 per dealer,
-- 3,000 for the platform), counted over every import that day (Instagram ones too).
create or replace function public._xs_import_quota_day(p_seller uuid, p_n int) returns date
language plpgsql security definer set search_path = public as $$
declare
  d date := public._ig_today();
  v_dealer int := public._ig_setting_int('x_import_dealer_daily_images', 300);
  v_all int := public._ig_setting_int('x_import_platform_daily_images', 3000);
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
revoke all on function public._xs_import_quota_day(uuid, int) from public, anon, authenticated;

-- "Stack #16" from a post's text, if it has one.
create or replace function public._xs_post_label(p_text text) returns text
language sql immutable as $$
  select 'Stack #' || (regexp_match(coalesce(p_text, ''), '(?i)\mstack\s*#?\s*([0-9]{1,4})\M'))[1]
$$;

-- An X post link, cleaned to https://x.com/<user>/status/<id>; null when it isn't one.
create or replace function public._xs_post_link(p_link text) returns text
language sql immutable as $$
  select case when m is null then null else 'https://x.com/' || m[1] || '/status/' || m[2] end
  from (select regexp_match(trim(coalesce(p_link, '')),
    '^https://(?:www\.|mobile\.)?(?:x|twitter)\.com/([A-Za-z0-9_]{1,15})/status(?:es)?/([0-9]{1,25})(?:[/?#].*)?$') as m) s
$$;

create or replace function public._xs_import_json(r public.listing_imports) returns jsonb
language sql stable security definer set search_path = public as $$
  select public._ig_import_json(r) || jsonb_build_object('x_post_id', r.x_post_id, 'post_label', r.post_label,
    'event', (select jsonb_build_object('slug', e.slug, 'name', e.name, 'hashtags', e.hashtags)
                from public.stack_events e where e.id = r.event_id))
$$;
revoke all on function public._xs_import_json(public.listing_imports) from public, anon, authenticated;

-- Creates an X import and its image rows. Callers check who is asking.
create or replace function public._xs_import_create(p_seller uuid, p_id uuid, p_source text, p_caption text,
  p_permalink text, p_post_id text, p_author text, p_conversation text, p_posted_at timestamptz, p_images jsonb,
  p_event uuid) returns public.listing_imports
language plpgsql security definer set search_path = public as $$
declare d date; r public.listing_imports; im jsonb; n int := jsonb_array_length(coalesce(p_images, '[]'::jsonb));
begin
  d := case when p_event is null then public._ig_import_quota_day(p_seller, n) else public._xs_import_quota_day(p_seller, n) end;
  insert into public.listing_imports (id, seller_id, source, external_id, permalink, caption, caption_hash, posted_at,
         status, intent, image_count, list_when_ready, quota_day, not_before, event_id, external_author_id,
         conversation_id, post_label, x_post_id)
  values (coalesce(p_id, gen_random_uuid()), p_seller, p_source, case when p_source like 'x\_%' then p_post_id end,
          p_permalink, p_caption,
          case when p_caption is not null then encode(sha256(convert_to(p_caption, 'UTF8')), 'hex') end, p_posted_at,
          'received', 'listing', n, false, d, (d::timestamp at time zone 'America/Los_Angeles'), p_event, p_author,
          p_conversation, public._xs_post_label(p_caption), p_post_id)
  returning * into r;
  for im in select value from jsonb_array_elements(coalesce(p_images, '[]'::jsonb)) loop
    insert into public.listing_import_images (import_id, idx, seller_id, storage_path, source_url, media_type, width, height)
    values (r.id, (im->>'idx')::int, p_seller, nullif(im->>'path', ''), nullif(im->>'source_url', ''),
            nullif(im->>'media_type', ''), nullif(im->>'width', '')::int, nullif(im->>'height', '')::int);
  end loop;
  return r;
end $$;
revoke all on function public._xs_import_create(uuid, uuid, text, text, text, text, text, text, timestamptz, jsonb, uuid)
  from public, anon, authenticated;

-- ── 5. Collector (service role) ─────────────────────────────────────────────
-- Sales to read now: published, from a day before the start until an hour after the end. Each with its joined
-- sellers that have a connected X account (and their cursor), and the threads to follow.
create or replace function public.x_collector_targets_service() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public._xs_is_service() then raise exception 'service_only'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
      'event_id', e.id, 'slug', e.slug, 'name', e.name, 'hashtags', to_jsonb(e.hashtags),
      'starts_at', e.starts_at, 'ends_at', e.ends_at,
      'sellers', coalesce((select jsonb_agg(jsonb_build_object('seller_id', s.seller_id, 'username', a.username,
                    'x_user_id', a.x_user_id, 'since_id', s.x_since_id) order by a.username)
                  from public.stack_event_sellers s
                  join public.dealer_social_accounts a on a.seller_id = s.seller_id and a.platform = 'x'
                   and a.revoked_at is null and a.verified_at is not null and a.x_user_id is not null
                 where s.event_id = e.id and s.status = 'joined'), '[]'::jsonb),
      'threads', coalesce((select jsonb_agg(jsonb_build_object('conversation_id', t.conversation_id,
                    'seller_id', t.seller_id, 'since_id', t.since_id, 'created_at', t.created_at) order by t.created_at)
                  from public.x_threads t
                  join public.stack_event_sellers s on s.event_id = t.event_id and s.seller_id = t.seller_id and s.status = 'joined'
                 where t.event_id = e.id), '[]'::jsonb)) order by e.starts_at)
    from public.stack_events e
   where e.status = 'live' and now() >= e.starts_at - interval '1 day' and now() <= e.ends_at + interval '1 hour'), '[]'::jsonb);
end $$;
revoke all on function public.x_collector_targets_service() from public, anon, authenticated;
grant execute on function public.x_collector_targets_service() to service_role;

-- Which of these X post ids are already imported (so the collector doesn't download their photos again).
create or replace function public.x_imported_ids_service(p_ids text[]) returns text[]
language plpgsql stable security definer set search_path = public as $$
begin
  if not public._xs_is_service() then raise exception 'service_only'; end if;
  return coalesce((select array_agg(x_post_id) from public.listing_imports where x_post_id = any(coalesce(p_ids, '{}'))), '{}');
end $$;
revoke all on function public.x_imported_ids_service(text[]) from public, anon, authenticated;
grant execute on function public.x_imported_ids_service(text[]) to service_role;

-- p: {event_id, seller_id, import_id, source x_hashtag|x_thread, post_id, author_id, conversation_id, permalink,
-- caption, posted_at, images: [{idx, path, media_type, width, height}]}. Idempotent on the post id.
-- The author must be the seller's connected X account, and the seller must be in the sale. A thread reply needs a
-- followed thread of the same seller. A hashtag post that starts its own thread starts a followed thread.
create or replace function public.x_import_create_service(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_seller uuid := nullif(p->>'seller_id', '')::uuid;
  v_event uuid := nullif(p->>'event_id', '')::uuid;
  v_source text := p->>'source';
  v_post text := nullif(p->>'post_id', '');
  v_conv text := nullif(p->>'conversation_id', '');
  v_images jsonb := coalesce(p->'images', '[]'::jsonb);
  v_max int := public._ig_setting_int('x_import_max_images', 10);
  v_link text := public._xs_post_link(p->>'permalink');
  r public.listing_imports; v_thread boolean := false;
begin
  if not public._xs_is_service() then raise exception 'service_only'; end if;
  if v_post is null or v_post !~ '^[0-9]{1,25}$' or v_source not in ('x_hashtag', 'x_thread')
     or (v_conv is not null and v_conv !~ '^[0-9]{1,25}$') then
    return jsonb_build_object('error', 'bad_input');
  end if;
  select * into r from public.listing_imports where x_post_id = v_post;
  if r.id is not null then return jsonb_build_object('ok', true, 'already', true, 'import', public._xs_import_json(r)); end if;
  if not exists (select 1 from public.stack_event_sellers s
                  join public.dealer_social_accounts a on a.seller_id = s.seller_id and a.platform = 'x'
                   and a.revoked_at is null and a.verified_at is not null
                 where s.event_id = v_event and s.seller_id = v_seller and s.status = 'joined'
                   and a.x_user_id = p->>'author_id') then
    return jsonb_build_object('error', 'not_joined');
  end if;
  if v_source = 'x_thread' and not exists (select 1 from public.x_threads
       where event_id = v_event and conversation_id = v_conv and seller_id = v_seller) then
    return jsonb_build_object('error', 'not_a_followed_thread');
  end if;
  if jsonb_typeof(v_images) <> 'array' or jsonb_array_length(v_images) = 0 then return jsonb_build_object('error', 'no_photos'); end if;
  if jsonb_array_length(v_images) > v_max then return jsonb_build_object('error', 'too_many_photos'); end if;
  if length(coalesce(p->>'caption', '')) > 10000 then return jsonb_build_object('error', 'caption_too_long'); end if;
  r := public._xs_import_create(v_seller, nullif(p->>'import_id', '')::uuid, v_source,
         nullif(p->>'caption', ''), v_link, v_post, p->>'author_id', v_conv,
         nullif(p->>'posted_at', '')::timestamptz, v_images, v_event);
  if v_source = 'x_hashtag' and v_conv = v_post then
    insert into public.x_threads (event_id, conversation_id, seller_id, root_import_id, since_id)
    values (v_event, v_conv, v_seller, r.id, v_post)
    on conflict (event_id, conversation_id) do nothing;
    v_thread := found;
  end if;
  return jsonb_build_object('ok', true, 'import', public._xs_import_json(r), 'thread_started', v_thread);
end $$;
revoke all on function public.x_import_create_service(jsonb) from public, anon, authenticated;
grant execute on function public.x_import_create_service(jsonb) to service_role;

-- A post id newer than another (ids are increasing numbers; compared as numbers).
create or replace function public._xs_newer_id(a text, b text) returns text
language sql immutable as $$
  select case when a is null then b when b is null then a when a::numeric >= b::numeric then a else b end
$$;

-- p: {sellers: [{event_id, seller_id, since_id}], threads: [{event_id, conversation_id, since_id}]}.
-- A cursor only moves forward. checked_at is set on every row named, with or without a new id.
create or replace function public.x_cursor_update_service(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare x jsonb; n int := 0; m int;
begin
  if not public._xs_is_service() then raise exception 'service_only'; end if;
  for x in select value from jsonb_array_elements(coalesce(p->'sellers', '[]'::jsonb)) loop
    if nullif(x->>'since_id', '') is not null and x->>'since_id' !~ '^[0-9]{1,25}$' then continue; end if;
    update public.stack_event_sellers set x_since_id = public._xs_newer_id(x_since_id, nullif(x->>'since_id', '')),
           x_checked_at = now(), updated_at = now()
     where event_id = (x->>'event_id')::uuid and seller_id = (x->>'seller_id')::uuid;
    get diagnostics m = row_count; n := n + m;
  end loop;
  for x in select value from jsonb_array_elements(coalesce(p->'threads', '[]'::jsonb)) loop
    if nullif(x->>'since_id', '') is not null and x->>'since_id' !~ '^[0-9]{1,25}$' then continue; end if;
    update public.x_threads set since_id = public._xs_newer_id(since_id, nullif(x->>'since_id', '')), checked_at = now()
     where event_id = (x->>'event_id')::uuid and conversation_id = x->>'conversation_id';
    get diagnostics m = row_count; n := n + m;
  end loop;
  return jsonb_build_object('ok', true, 'updated', n);
end $$;
revoke all on function public.x_cursor_update_service(jsonb) from public, anon, authenticated;
grant execute on function public.x_cursor_update_service(jsonb) to service_role;

create or replace function public.x_collector_log_service(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if not public._xs_is_service() then raise exception 'service_only'; end if;
  insert into public.x_collector_runs (trigger, started_at, finished_at, events, requests, posts_read, imported,
         thread_imports, skipped, cost_cents, day_cost_cents, budget_cents, stopped, error)
  values (case when p->>'trigger' = 'manual' then 'manual' else 'schedule' end,
          coalesce(nullif(p->>'started_at', '')::timestamptz, now()), now(),
          coalesce((p->>'events')::int, 0), coalesce((p->>'requests')::int, 0), coalesce((p->>'posts_read')::int, 0),
          coalesce((p->>'imported')::int, 0), coalesce((p->>'thread_imports')::int, 0),
          case when jsonb_typeof(p->'skipped') = 'object' then p->'skipped' else '{}'::jsonb end,
          coalesce((p->>'cost_cents')::int, 0), nullif(p->>'day_cost_cents', '')::int, nullif(p->>'budget_cents', '')::int,
          left(nullif(p->>'stopped', ''), 60), left(nullif(p->>'error', ''), 500))
  returning id into v_id;
  delete from public.x_collector_runs where started_at < now() - interval '30 days';
  return v_id;
end $$;
revoke all on function public.x_collector_log_service(jsonb) from public, anon, authenticated;
grant execute on function public.x_collector_log_service(jsonb) to service_role;

-- True once a day: the collector hit the daily budget and should send the alert.
create or replace function public.x_budget_alert_claim_service() returns boolean
language plpgsql security definer set search_path = public as $$
declare v boolean;
begin
  if not public._xs_is_service() then raise exception 'service_only'; end if;
  insert into public.x_api_usage (day) values (public._xs_today()) on conflict (day) do nothing;
  update public.x_api_usage set alert_sent_at = now(), updated_at = now()
   where day = public._xs_today() and alert_sent_at is null;
  get diagnostics v = row_count;
  return v;
end $$;
revoke all on function public.x_budget_alert_claim_service() from public, anon, authenticated;
grant execute on function public.x_budget_alert_claim_service() to service_role;

-- ── 6. "From X" on the import screen (dealer) ───────────────────────────────
-- Photos go first to card-captures/<uid>/imports/<import id>/<n>.jpg, then this records the import. The post link
-- is optional; when given it must be an X post link and that post can't already be imported. The sale is optional;
-- when given the dealer must be in it and it can't be over. Idempotent on p_import_id.
create or replace function public.x_import_upload(p_import_id uuid, p_caption text, p_permalink text, p_images jsonb,
  p_event_slug text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_max int := public._ig_setting_int('x_import_max_images', 10);
  v_caption text := nullif(trim(coalesce(p_caption, '')), '');
  v_raw text := nullif(trim(coalesce(p_permalink, '')), '');
  v_link text; v_post text; v_event uuid; e public.stack_events;
  v_n int; im jsonb; v_idx int; v_seen int[] := '{}'; v_path text; r public.listing_imports;
begin
  if not public._ig_is_seller() then return jsonb_build_object('error', 'not_a_seller'); end if;
  if p_import_id is null then return jsonb_build_object('error', 'bad_input'); end if;
  select * into r from public.listing_imports where id = p_import_id;
  if r.id is not null then
    if r.seller_id <> v_uid then return jsonb_build_object('error', 'bad_input'); end if;
    return jsonb_build_object('ok', true, 'already', true, 'import', public._xs_import_json(r));
  end if;
  if v_raw is not null then
    v_link := public._xs_post_link(v_raw);
    if v_link is null then return jsonb_build_object('error', 'bad_link'); end if;
    v_post := substring(v_link from '([0-9]+)$');
    if exists (select 1 from public.listing_imports where x_post_id = v_post) then
      return jsonb_build_object('error', 'already_imported');
    end if;
  end if;
  if length(coalesce(v_caption, '')) > 10000 then return jsonb_build_object('error', 'caption_too_long'); end if;
  if nullif(trim(coalesce(p_event_slug, '')), '') is not null then
    select * into e from public.stack_events where slug = lower(trim(p_event_slug));
    if e.id is null or e.status <> 'live' then return jsonb_build_object('error', 'sale_not_found'); end if;
    if not exists (select 1 from public.stack_event_sellers where event_id = e.id and seller_id = v_uid and status = 'joined') then
      return jsonb_build_object('error', 'not_joined');
    end if;
    if now() > e.ends_at + make_interval(hours => coalesce(e.grace_hours, 24)) then return jsonb_build_object('error', 'sale_over'); end if;
    v_event := e.id;
  end if;
  if jsonb_typeof(p_images) <> 'array' then return jsonb_build_object('error', 'no_photos'); end if;
  v_n := jsonb_array_length(p_images);
  if v_n = 0 then return jsonb_build_object('error', 'no_photos'); end if;
  if v_n > v_max then return jsonb_build_object('error', 'too_many_photos', 'max', v_max); end if;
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
  r := public._xs_import_create(v_uid, p_import_id, 'upload', v_caption, v_link, v_post, null, null, null, p_images, v_event);
  return jsonb_build_object('ok', true, 'import', public._xs_import_json(r));
end $$;
revoke all on function public.x_import_upload(uuid, text, text, jsonb, text) from public, anon;
grant execute on function public.x_import_upload(uuid, text, text, jsonb, text) to authenticated;

-- ── 7. Instagram's automatic listing skips X imports ────────────────────────
do $guard$ begin
if to_regproc('public._ig_list_when_ready_ok') is null or to_regclass('public.listing_import_items') is null
   or not exists (select 1 from information_schema.columns where table_schema = 'public'
                   and table_name = 'listing_imports' and column_name = 'auto_listed_at') then
  raise notice 'Instagram review migration (20261223120000) not run: automatic-listing guard skipped (run this file again after it).';
  return;
end if;
execute $f$
create or replace function public.ig_import_auto_list_ok_service(p_import_id uuid) returns boolean
language plpgsql stable security definer set search_path = public as $b$
declare r public.listing_imports;
begin
  if not public._listing_is_service() and current_user in ('anon', 'authenticated') then raise exception 'service_only'; end if;
  select * into r from public.listing_imports where id = p_import_id;
  if r.id is null or r.status <> 'ready' or r.auto_listed_at is not null then return false; end if;
  -- X stack sale posts (and "From X" uploads) follow their own rules, added in X stack sales Phase 4.
  if r.source in ('x_hashtag', 'x_thread') or r.event_id is not null or r.x_post_id is not null then return false; end if;
  if not public._ig_list_when_ready_ok(r.seller_id) then return false; end if;
  if r.source in ('upload', 'share', 'mcp') and not r.list_when_ready then return false; end if;
  return true;
end $b$;
$f$;
execute 'revoke all on function public.ig_import_auto_list_ok_service(uuid) from public, anon, authenticated';
execute 'grant execute on function public.ig_import_auto_list_ok_service(uuid) to service_role';
end $guard$;

-- Check: returns 8.
-- select count(*) from pg_proc where proname in ('_xs_import_quota_day', '_xs_import_create', 'x_collector_targets_service',
--   'x_imported_ids_service', 'x_import_create_service', 'x_cursor_update_service', 'x_collector_log_service', 'x_import_upload');
