-- X stack sales, Phase 4: turning X posts into listings, plus B/S/T threads (docs/x-stacks-phase0.md section 12).
-- Run after 20270101120000_x_stacks_collector.sql. Re-runnable.
--
-- 1. B/S/T threads are stack_events with kind 'bst_thread': a root post on X (root_post_id), its host, an optional
--    series name, and no hashtags needed. The collector reads opted-in sellers' quote posts of the root and their
--    replies in its thread for 7 days at most, and stops after 3 days with no new post. No Take in threads.
-- 2. Sellers opt in once (dealer_social_accounts.x_bst_opt_in) or paste a thread link (x_bst_thread_add).
-- 3. Imports from threads: sources x_bst_quote / x_bst_reply. A seller's first post in a thread joins them to it.
-- 4. Card intent from the post (sale / trade / sale_or_trade) rides in listing_import_items.caption_notes.intent,
--    with the grid label ("B2") in caption_notes.position. A card only for trade goes to inventory as open_to_trade
--    and is never listed (decided 2026-12-14). "Looking for" posts are never imported.
-- 5. ig_import_list_items: cards from X are listed with the seller's stack sale rules (offers, shipping) and are
--    added to the sale (stack_event_listings) while it's on.
-- 6. Automatic listing for X: platform switch (marketplace_settings.x_auto_list_enabled, plus X_AUTO_LIST_ENABLED
--    in Netlify) and the seller's per-sale toggle (stack_event_set_auto_list). Off by default.
-- Nothing here writes sales.

begin;

-- ── 1. Threads on stack_events ───────────────────────────────────────────────
alter table public.stack_events
  add column if not exists kind text not null default 'stack',
  add column if not exists root_post_id text,
  add column if not exists host_x_username text,
  add column if not exists host_x_user_id text,
  add column if not exists series_key text,
  add column if not exists last_activity_at timestamptz;

do $$
declare c text;
begin
  if not exists (select 1 from pg_constraint where conname = 'stack_events_kind_check') then
    alter table public.stack_events add constraint stack_events_kind_check check (kind in ('stack', 'bst_thread'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'stack_events_root_check') then
    alter table public.stack_events add constraint stack_events_root_check
      check ((kind = 'stack' and root_post_id is null)
          or (kind = 'bst_thread' and root_post_id ~ '^[0-9]{1,25}$'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'stack_events_series_check') then
    alter table public.stack_events add constraint stack_events_series_check
      check (series_key is null or series_key ~ '^[a-z0-9][a-z0-9-]{1,59}$');
  end if;
  if not exists (select 1 from pg_constraint where conname = 'stack_events_host_x_check') then
    alter table public.stack_events add constraint stack_events_host_x_check
      check ((host_x_username is null or host_x_username ~ '^[A-Za-z0-9_]{1,15}$')
         and (host_x_user_id is null or host_x_user_id ~ '^[0-9]{1,25}$'));
  end if;
  -- Hashtags: 1 to 5 for a stack sale, 0 to 5 for a thread.
  for c in select conname from pg_constraint
            where conrelid = 'public.stack_events'::regclass and contype = 'c'
              and pg_get_constraintdef(oid) ~ 'cardinality\(hashtags\) >= 1'
              and conname <> 'stack_events_hashtags_kind_check' loop
    execute format('alter table public.stack_events drop constraint %I', c);
  end loop;
  if not exists (select 1 from pg_constraint where conname = 'stack_events_hashtags_kind_check') then
    alter table public.stack_events add constraint stack_events_hashtags_kind_check
      check (cardinality(hashtags) <= 5 and (kind = 'bst_thread' or cardinality(hashtags) >= 1));
  end if;
  if exists (select 1 from pg_constraint where conname = 'stack_events_hashtags_check2'
               and pg_get_constraintdef(oid) !~ 'cardinality') then
    alter table public.stack_events drop constraint stack_events_hashtags_check2;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'stack_events_hashtags_check2') then
    alter table public.stack_events add constraint stack_events_hashtags_check2
      check (cardinality(hashtags) = 0 or public._xs_hashtags_ok(hashtags));
  end if;
end $$;

create unique index if not exists stack_events_root_post_idx on public.stack_events (root_post_id) where root_post_id is not null;
create index if not exists stack_events_series_idx on public.stack_events (series_key) where series_key is not null;

-- An empty hashtag list stays empty (array_agg of nothing is null).
create or replace function public._xs_event_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  new.hashtags := coalesce((select array_agg(distinct lower(regexp_replace(h, '^#+', ''))) from unnest(new.hashtags) h), '{}');
  new.updated_at := now();
  if tg_op = 'UPDATE' and coalesce(current_setting('role', true), '') = 'authenticated' and not public._xs_is_platform_admin()
     and (new.host_seller_id is distinct from old.host_seller_id or new.slug is distinct from old.slug
          or new.created_by is distinct from old.created_by or new.kind is distinct from old.kind
          or new.root_post_id is distinct from old.root_post_id) then
    raise exception 'only_platform_owner';
  end if;
  return new;
end $$;

-- When an X post was made, from its id (X ids carry their time: milliseconds since 2010-11-04 01:42:54.657 UTC).
create or replace function public._xs_post_time(p_id text) returns timestamptz
language sql immutable as $$
  select case when p_id ~ '^[0-9]{6,25}$'
              then to_timestamp((floor(p_id::numeric / 4194304) + 1288834974657) / 1000.0) end
$$;

-- An X post link (or a bare id) → {id, username}; null when it isn't one.
create or replace function public._xs_parse_post_link(p text) returns jsonb
language plpgsql immutable as $$
declare m text[]; v text := btrim(coalesce(p, ''));
begin
  if v ~ '^[0-9]{6,25}$' then return jsonb_build_object('id', v); end if;
  m := regexp_match(v, '^(?:https?://)?(?:www\.|mobile\.)?(?:x|twitter)\.com/([A-Za-z0-9_]{1,15})/status(?:es)?/([0-9]{6,25})(?:[/?#].*)?$', 'i');
  if m is null then return null; end if;
  return jsonb_build_object('id', m[2], 'username', m[1]);
end $$;

-- ── 2. Seller opt-in for threads ────────────────────────────────────────────
alter table public.dealer_social_accounts
  add column if not exists x_bst_opt_in boolean not null default false,
  add column if not exists x_bst_opt_in_at timestamptz;

create or replace function public._xs_account_json(p_row public.dealer_social_accounts) returns jsonb
language sql stable as $$
  select case when p_row.id is null then null else jsonb_build_object(
    'username', p_row.username, 'x_user_id', p_row.x_user_id, 'verified_at', p_row.verified_at,
    'connected', p_row.revoked_at is null, 'bst_opt_in', coalesce(p_row.x_bst_opt_in, false)) end
$$;

-- "Read my posts in B/S/T threads": the seller's quote posts and replies with photos in the threads CardShow
-- follows come in for review, like their stack sale posts.
create or replace function public.x_set_bst_opt_in(p_on boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare a public.dealer_social_accounts;
begin
  if not public._xs_is_seller() then return jsonb_build_object('error', 'not_a_seller'); end if;
  select * into a from public.dealer_social_accounts
   where seller_id = auth.uid() and platform = 'x' and revoked_at is null and verified_at is not null for update;
  if a.id is null then return jsonb_build_object('error', 'x_not_connected'); end if;
  update public.dealer_social_accounts
     set x_bst_opt_in = coalesce(p_on, false),
         x_bst_opt_in_at = case when coalesce(p_on, false) and not a.x_bst_opt_in then now()
                                when coalesce(p_on, false) then x_bst_opt_in_at end,
         updated_at = now()
   where id = a.id returning * into a;
  return jsonb_build_object('ok', true, 'account', public._xs_account_json(a));
end $$;
revoke all on function public.x_set_bst_opt_in(boolean) from public, anon;
grant execute on function public.x_set_bst_opt_in(boolean) to authenticated;

-- ── 3. Import sources, card intent, open to trade ───────────────────────────
do $$
declare c text;
begin
  select conname into c from pg_constraint
   where conrelid = 'public.listing_imports'::regclass and contype = 'c' and pg_get_constraintdef(oid) ~ '''x_thread''';
  if c is not null and not exists (select 1 from pg_constraint where conname = c and pg_get_constraintdef(oid) ~ 'x_bst_quote') then
    execute format('alter table public.listing_imports drop constraint %I', c);
    alter table public.listing_imports add constraint listing_imports_source_check
      check (source in ('ig_tag', 'ig_connected', 'share', 'upload', 'mcp', 'x_hashtag', 'x_thread', 'x_bst_quote', 'x_bst_reply'));
  end if;
end $$;

alter table public.inventory add column if not exists open_to_trade boolean not null default false;

-- A card the post offers only for trade (or for trade too) is marked open to trade once it's in inventory, and a
-- new card from an X post gets inventory.source 'x' where that column exists and allows it.
create or replace function public._xs_item_trade_flag() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_x boolean;
begin
  if new.inventory_id is null or new.status not in ('added', 'duplicate', 'listed')
     or not (tg_op = 'INSERT' or old.inventory_id is distinct from new.inventory_id or old.status is distinct from new.status) then
    return new;
  end if;
  if coalesce(new.caption_notes->>'intent', 'sale') in ('trade', 'sale_or_trade') then
    update public.inventory set open_to_trade = true where id = new.inventory_id and not open_to_trade;
  end if;
  if new.status = 'added' then
    select (source like 'x\_%' or event_id is not null or x_post_id is not null) into v_x
      from public.listing_imports where id = new.import_id;
    if coalesce(v_x, false) and exists (select 1 from information_schema.columns
                                          where table_schema = 'public' and table_name = 'inventory' and column_name = 'source') then
      begin
        execute 'update public.inventory set source = ''x'' where id = $1 and source is distinct from ''x''' using new.inventory_id;
      exception when others then null;   -- a check on inventory.source that doesn't allow 'x' yet
      end;
    end if;
  end if;
  return new;
end $$;
revoke all on function public._xs_item_trade_flag() from public, anon, authenticated;
drop trigger if exists listing_import_items_trade_flag on public.listing_import_items;
create trigger listing_import_items_trade_flag after insert or update of status, inventory_id on public.listing_import_items
  for each row execute function public._xs_item_trade_flag();

-- ── 4. Settings and per-sale automatic listing ──────────────────────────────
insert into public.marketplace_settings (key, value) values
  ('x_auto_list_enabled', 'false'::jsonb),
  ('x_bst_quiet_days', '3'::jsonb),
  ('x_bst_max_days', '7'::jsonb)
on conflict (key) do nothing;

create or replace function public._xs_auto_list_available() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select value = 'true'::jsonb from public.marketplace_settings where key = 'x_auto_list_enabled'), false)
$$;
revoke all on function public._xs_auto_list_available() from public, anon, authenticated;

create or replace function public.stack_event_set_auto_list(p_slug text, p_on boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare e public.stack_events; n int;
begin
  if not public._xs_is_seller() then return jsonb_build_object('error', 'not_a_seller'); end if;
  select * into e from public.stack_events where slug = lower(btrim(coalesce(p_slug, '')));
  if e.id is null then return jsonb_build_object('error', 'not_found'); end if;
  if coalesce(p_on, false) and not public._xs_auto_list_available() then return jsonb_build_object('error', 'not_available'); end if;
  update public.stack_event_sellers set auto_list = coalesce(p_on, false), updated_at = now()
   where event_id = e.id and seller_id = auth.uid() and status = 'joined';
  get diagnostics n = row_count;
  if n = 0 then return jsonb_build_object('error', 'not_joined'); end if;
  return jsonb_build_object('ok', true, 'auto_list', coalesce(p_on, false));
end $$;
revoke all on function public.stack_event_set_auto_list(text, boolean) from public, anon;
grant execute on function public.stack_event_set_auto_list(text, boolean) to authenticated;

-- ── 5. Take is for stack sales only ─────────────────────────────────────────
create or replace function public._stack_live_event(p_listing uuid) returns public.stack_events
language sql stable security definer set search_path = public as $$
  select e.* from public.stack_event_listings sel
    join public.stack_events e on e.id = sel.event_id
    join public.inventory i on i.id = sel.inventory_id
    join public.stack_event_sellers ss on ss.event_id = e.id and ss.seller_id = i.seller_id and ss.status = 'joined'
   where sel.inventory_id = p_listing and e.kind = 'stack' and e.status = 'live' and now() >= e.starts_at and now() < e.ends_at
   order by e.ends_at desc limit 1 $$;
revoke all on function public._stack_live_event(uuid) from public, anon, authenticated;

-- ── 6. Event JSON with the thread fields ────────────────────────────────────
create or replace function public._xs_event_json(e public.stack_events, p_detail boolean default false) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v jsonb;
begin
  v := jsonb_build_object(
    'id', e.id, 'slug', e.slug, 'name', e.name, 'hashtags', to_jsonb(e.hashtags), 'kind', e.kind,
    'starts_at', e.starts_at, 'ends_at', e.ends_at, 'grace_hours', e.grace_hours,
    'status', e.status, 'phase', public._xs_event_phase(e.status, e.starts_at, e.ends_at),
    'raffle_note', e.raffle_note, 'url', '/e/' || e.slug,
    'host', case when e.host_seller_id is not null then public._xs_seller_brief(e.host_seller_id)
                 when e.host_name is not null or e.host_x_username is not null then jsonb_strip_nulls(jsonb_build_object(
                   'display_name', coalesce(e.host_name, '@' || e.host_x_username),
                   'x', case when e.host_x_username is not null then jsonb_build_object('handle', e.host_x_username,
                          'url', 'https://x.com/' || e.host_x_username) end)) end,
    'thread_url', case when e.kind = 'bst_thread' then
                    'https://x.com/' || coalesce(e.host_x_username, 'i/web') || '/status/' || e.root_post_id end,
    'series_key', e.series_key,
    'default_rules', e.default_rules,
    'cards', public._xs_event_card_count(e.id),
    'sellers_count', (select count(*)::int from public.stack_event_sellers where event_id = e.id and status = 'joined'));
  if p_detail then
    v := v || jsonb_build_object('sellers', coalesce((
      select jsonb_agg(public._xs_seller_brief(es.seller_id)
                       || jsonb_build_object('cards', public._xs_event_card_count(e.id, es.seller_id),
                                             'joined_at', es.joined_at,
                                             'rules', public._xs_rules_json(r),
                                             'payment_kinds', public._xs_payment_kinds(es.seller_id))
                       order by public._xs_event_card_count(e.id, es.seller_id) desc, es.joined_at)
        from public.stack_event_sellers es
        left join public.seller_house_rules r on r.seller_id = es.seller_id
       where es.event_id = e.id and es.status = 'joined'), '[]'::jsonb));
  end if;
  return jsonb_strip_nulls(v);
end $$;
revoke all on function public._xs_event_json(public.stack_events, boolean) from public, anon, authenticated;

-- Stack sales a seller is in or can join; threads only when they're in them. auto_list fields for the toggle.
create or replace function public.my_stack_events() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_avail boolean := public._xs_auto_list_available();
begin
  if not public._xs_is_seller() then return jsonb_build_object('error', 'not_a_seller'); end if;
  return jsonb_build_object('auto_list_available', v_avail, 'events', coalesce((
    select jsonb_agg(public._xs_event_json(e, false)
                     || jsonb_build_object('my_status', es.status, 'my_cards', public._xs_event_card_count(e.id, auth.uid()),
                                           'my_auto_list', coalesce(es.auto_list, false),
                                           'can_join', e.kind = 'stack' and e.status = 'live' and now() < e.ends_at)
                     order by e.starts_at)
      from public.stack_events e
      left join public.stack_event_sellers es on es.event_id = e.id and es.seller_id = auth.uid()
     where (es.seller_id is not null and e.status <> 'draft')
        or (e.kind = 'stack' and e.status = 'live' and now() < e.ends_at)
        or (e.status = 'draft' and e.host_seller_id = auth.uid())), '[]'::jsonb));
end $$;
revoke all on function public.my_stack_events() from public, anon;
grant execute on function public.my_stack_events() to authenticated;

-- ── 7. Threads: create (platform owner) and add by link (seller) ────────────
create table if not exists public.x_bst_cursors (
  event_id    uuid not null references public.stack_events(id) on delete cascade,
  seller_id   uuid not null references public.sellers(id) on delete cascade,
  kind        text not null check (kind in ('quote', 'reply')),
  since_id    text check (since_id is null or since_id ~ '^[0-9]{1,25}$'),
  checked_at  timestamptz,
  primary key (event_id, seller_id, kind)
);
alter table public.x_bst_cursors enable row level security;
revoke all on public.x_bst_cursors from public, anon, authenticated;
grant all on public.x_bst_cursors to service_role;

create or replace function public._xs_bst_slug(p_host text, p_start timestamptz) returns text
language plpgsql security definer set search_path = public as $$
declare v_base text; v_slug text; n int := 1;
begin
  v_base := 'bst-' || coalesce(nullif(lower(regexp_replace(coalesce(p_host, ''), '[^A-Za-z0-9]+', '', 'g')), ''), 'thread')
            || '-' || to_char(p_start at time zone 'America/Los_Angeles', 'YYYYMMDD');
  v_base := left(v_base, 52);
  v_slug := v_base;
  while exists (select 1 from public.stack_events where slug = v_slug) loop n := n + 1; v_slug := v_base || '-' || n; end loop;
  return v_slug;
end $$;
revoke all on function public._xs_bst_slug(text, timestamptz) from public, anon, authenticated;

-- p: id (edit) | link or root_post_id (new), name, host_x_username, host_x_user_id, series_key, hashtags,
--    starts_at (default: when the root was posted), ends_at (default and max: 7 days after the start), status.
create or replace function public.x_bst_thread_save(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  e public.stack_events; v_link jsonb; v_root text; v_host text; v_hostid text; v_name text; v_series text;
  v_tags text[]; v_start timestamptz; v_end timestamptz; v_status text; v_max int := public._ig_setting_int('x_bst_max_days', 7);
begin
  if not public._xs_is_platform_admin() then return jsonb_build_object('error', 'not_allowed'); end if;
  if jsonb_typeof(p) is distinct from 'object' then return jsonb_build_object('error', 'bad_field', 'field', 'p'); end if;
  if nullif(p->>'id', '') is not null then
    begin select * into e from public.stack_events where id = (p->>'id')::uuid and kind = 'bst_thread' for update;
    exception when others then return jsonb_build_object('error', 'not_found'); end;
    if e.id is null then return jsonb_build_object('error', 'not_found'); end if;
  end if;
  if e.id is null then
    v_link := public._xs_parse_post_link(coalesce(p->>'link', p->>'root_post_id'));
    if v_link is null then return jsonb_build_object('error', 'bad_field', 'field', 'link'); end if;
    v_root := v_link->>'id';
    if exists (select 1 from public.stack_events where root_post_id = v_root) then
      return jsonb_build_object('error', 'thread_exists', 'slug', (select slug from public.stack_events where root_post_id = v_root));
    end if;
  end if;
  v_host := coalesce(nullif(regexp_replace(btrim(coalesce(p->>'host_x_username', '')), '^@+', ''), ''), v_link->>'username', e.host_x_username);
  if v_host is not null and v_host !~ '^[A-Za-z0-9_]{1,15}$' then return jsonb_build_object('error', 'bad_field', 'field', 'host_x_username'); end if;
  v_hostid := coalesce(nullif(btrim(p->>'host_x_user_id'), ''), e.host_x_user_id);
  if v_hostid is not null and v_hostid !~ '^[0-9]{1,25}$' then return jsonb_build_object('error', 'bad_field', 'field', 'host_x_user_id'); end if;
  v_series := case when p ? 'series_key' then nullif(lower(btrim(p->>'series_key')), '') else e.series_key end;
  if v_series is not null and v_series !~ '^[a-z0-9][a-z0-9-]{1,59}$' then return jsonb_build_object('error', 'bad_field', 'field', 'series_key'); end if;
  v_name := coalesce(nullif(btrim(p->>'name'), ''), e.name, coalesce('@' || v_host || ' ', '') || 'B/S/T thread');
  if length(v_name) not between 2 and 100 then return jsonb_build_object('error', 'bad_field', 'field', 'name'); end if;
  if p ? 'hashtags' then
    v_tags := array(select distinct lower(regexp_replace(btrim(t), '^#+', ''))
                      from unnest(case when jsonb_typeof(p->'hashtags') = 'array'
                                       then array(select x from jsonb_array_elements_text(p->'hashtags') x)
                                       else regexp_split_to_array(coalesce(p->>'hashtags', ''), '[\s,]+') end) t
                     where btrim(t) not in ('', '#'));
    if cardinality(v_tags) > 5 or (cardinality(v_tags) > 0 and not public._xs_hashtags_ok(v_tags)) then
      return jsonb_build_object('error', 'bad_field', 'field', 'hashtags'); end if;
  else v_tags := coalesce(e.hashtags, '{}'); end if;
  begin
    v_start := coalesce(nullif(p->>'starts_at', '')::timestamptz, e.starts_at, public._xs_post_time(v_root), now());
    v_end := coalesce(nullif(p->>'ends_at', '')::timestamptz, e.ends_at, v_start + make_interval(days => v_max));
  exception when others then return jsonb_build_object('error', 'bad_field', 'field', 'starts_at'); end;
  if v_end <= v_start or v_end - v_start > make_interval(days => v_max) then
    return jsonb_build_object('error', 'bad_field', 'field', 'ends_at'); end if;
  v_status := coalesce(nullif(p->>'status', ''), e.status, 'live');
  if v_status not in ('draft', 'live', 'ended') then return jsonb_build_object('error', 'bad_field', 'field', 'status'); end if;

  if e.id is null then
    insert into public.stack_events (slug, name, hashtags, kind, root_post_id, host_x_username, host_x_user_id, series_key,
                                     starts_at, ends_at, grace_hours, status, created_by)
    values (public._xs_bst_slug(v_host, v_start), v_name, v_tags, 'bst_thread', v_root, v_host, v_hostid, v_series,
            v_start, v_end, 0, v_status, auth.uid())
    returning * into e;
  else
    update public.stack_events set name = v_name, hashtags = v_tags, host_x_username = v_host, host_x_user_id = v_hostid,
           series_key = v_series, starts_at = v_start, ends_at = v_end, status = v_status
     where id = e.id returning * into e;
  end if;
  return jsonb_build_object('ok', true, 'event', public._xs_event_json(e, false));
end $$;
revoke all on function public.x_bst_thread_save(jsonb) from public, anon;
grant execute on function public.x_bst_thread_save(jsonb) to authenticated;

-- A seller pastes a thread link: the thread is followed (created when new, live for 7 days from its post) and the
-- seller joins it, so their quote posts and replies there come in. Refused for threads past the 7 days.
create or replace function public.x_bst_thread_add(p_link text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_link jsonb := public._xs_parse_post_link(p_link); e public.stack_events; v_start timestamptz;
        v_max int := public._ig_setting_int('x_bst_max_days', 7); v_new boolean := false;
begin
  if not public._xs_is_seller() then return jsonb_build_object('error', 'not_a_seller'); end if;
  if not exists (select 1 from public.dealer_social_accounts where seller_id = auth.uid() and platform = 'x'
                   and revoked_at is null and verified_at is not null) then
    return jsonb_build_object('error', 'x_not_connected'); end if;
  if v_link is null or v_link->>'username' is null then return jsonb_build_object('error', 'bad_link'); end if;
  select * into e from public.stack_events where root_post_id = v_link->>'id';
  if e.id is not null and e.kind <> 'bst_thread' then return jsonb_build_object('error', 'bad_link'); end if;
  if e.id is null then
    v_start := public._xs_post_time(v_link->>'id');
    if v_start is null or v_start > now() + interval '1 hour' then return jsonb_build_object('error', 'bad_link'); end if;
    if v_start + make_interval(days => v_max) <= now() then return jsonb_build_object('error', 'thread_too_old'); end if;
    insert into public.stack_events (slug, name, hashtags, kind, root_post_id, host_x_username, starts_at, ends_at,
                                     grace_hours, status, created_by)
    values (public._xs_bst_slug(v_link->>'username', v_start), '@' || (v_link->>'username') || ' B/S/T thread', '{}',
            'bst_thread', v_link->>'id', v_link->>'username', v_start, v_start + make_interval(days => v_max), 0, 'live', auth.uid())
    returning * into e;
    v_new := true;
  end if;
  if e.status <> 'live' or now() >= e.ends_at then return jsonb_build_object('error', 'thread_too_old', 'slug', e.slug); end if;
  insert into public.stack_event_sellers (event_id, seller_id, status, joined_at)
  values (e.id, auth.uid(), 'joined', now())
  on conflict (event_id, seller_id) do update set status = 'joined', joined_at = case
    when public.stack_event_sellers.status = 'joined' then public.stack_event_sellers.joined_at else now() end, updated_at = now();
  return jsonb_build_object('ok', true, 'created', v_new, 'event', public._xs_event_json(e, false));
end $$;
revoke all on function public.x_bst_thread_add(text) from public, anon;
grant execute on function public.x_bst_thread_add(text) to authenticated;

-- ── 8. Collector: targets, import creation, cursors ─────────────────────────
-- Stack sales as before. Threads: live, before their end, and posted in within the quiet days (else stopped);
-- sellers = everyone opted in to threads plus those who joined it, with their quote and reply cursors.
create or replace function public.x_collector_targets_service() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_quiet int := public._ig_setting_int('x_bst_quiet_days', 3);
begin
  if not public._xs_is_service() then raise exception 'service_only'; end if;
  return coalesce((select jsonb_agg(x order by x->>'starts_at') from (
    select jsonb_build_object(
      'event_id', e.id, 'slug', e.slug, 'name', e.name, 'kind', 'stack', 'hashtags', to_jsonb(e.hashtags),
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
                 where t.event_id = e.id), '[]'::jsonb)) x
      from public.stack_events e
     where e.kind = 'stack' and e.status = 'live'
       and now() >= e.starts_at - interval '1 day' and now() <= e.ends_at + interval '1 hour'
    union all
    select jsonb_build_object(
      'event_id', e.id, 'slug', e.slug, 'name', e.name, 'kind', 'bst_thread', 'hashtags', to_jsonb(e.hashtags),
      'root_post_id', e.root_post_id, 'starts_at', e.starts_at, 'ends_at', e.ends_at,
      'sellers', coalesce((select jsonb_agg(jsonb_build_object('seller_id', a.seller_id, 'username', a.username,
                    'x_user_id', a.x_user_id,
                    'quote_since_id', (select c.since_id from public.x_bst_cursors c where c.event_id = e.id and c.seller_id = a.seller_id and c.kind = 'quote'),
                    'reply_since_id', (select c.since_id from public.x_bst_cursors c where c.event_id = e.id and c.seller_id = a.seller_id and c.kind = 'reply'))
                    order by a.username)
                  from public.dealer_social_accounts a
                 where a.platform = 'x' and a.revoked_at is null and a.verified_at is not null and a.x_user_id is not null
                   and (a.x_bst_opt_in
                        or exists (select 1 from public.stack_event_sellers s where s.event_id = e.id
                                     and s.seller_id = a.seller_id and s.status = 'joined'))), '[]'::jsonb),
      'threads', '[]'::jsonb) x
      from public.stack_events e
     where e.kind = 'bst_thread' and e.status = 'live' and now() < e.ends_at
       and now() < coalesce(e.last_activity_at, e.starts_at) + make_interval(days => v_quiet)) s), '[]'::jsonb);
end $$;
revoke all on function public.x_collector_targets_service() from public, anon, authenticated;
grant execute on function public.x_collector_targets_service() to service_role;

-- p: {event_id, seller_id, import_id, source x_hashtag|x_thread|x_bst_quote|x_bst_reply, post_id, author_id,
--     conversation_id, quoted_id (x_bst_quote), permalink, caption, posted_at, images}.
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
  r public.listing_imports; v_thread boolean := false; e public.stack_events;
begin
  if not public._xs_is_service() then raise exception 'service_only'; end if;
  if v_post is null or v_post !~ '^[0-9]{1,25}$' or v_source not in ('x_hashtag', 'x_thread', 'x_bst_quote', 'x_bst_reply')
     or (v_conv is not null and v_conv !~ '^[0-9]{1,25}$') then
    return jsonb_build_object('error', 'bad_input');
  end if;
  select * into r from public.listing_imports where x_post_id = v_post;
  if r.id is not null then return jsonb_build_object('ok', true, 'already', true, 'import', public._xs_import_json(r)); end if;
  select * into e from public.stack_events where id = v_event;
  if e.id is null then return jsonb_build_object('error', 'not_found'); end if;

  if v_source in ('x_bst_quote', 'x_bst_reply') then
    if e.kind <> 'bst_thread' or e.status <> 'live' or now() >= e.ends_at then return jsonb_build_object('error', 'thread_closed'); end if;
    if not exists (select 1 from public.dealer_social_accounts a
                    where a.seller_id = v_seller and a.platform = 'x' and a.revoked_at is null and a.verified_at is not null
                      and a.x_user_id = p->>'author_id'
                      and (a.x_bst_opt_in or exists (select 1 from public.stack_event_sellers s where s.event_id = e.id
                                                       and s.seller_id = v_seller and s.status = 'joined'))) then
      return jsonb_build_object('error', 'not_joined');
    end if;
    if v_post = e.root_post_id then return jsonb_build_object('error', 'root_post'); end if;
    if v_source = 'x_bst_quote' and coalesce(p->>'quoted_id', '') <> e.root_post_id then
      return jsonb_build_object('error', 'not_a_quote_of_thread'); end if;
    if v_source = 'x_bst_reply' and coalesce(v_conv, '') <> e.root_post_id then
      return jsonb_build_object('error', 'not_in_thread'); end if;
  else
    if e.kind <> 'stack' then return jsonb_build_object('error', 'bad_input'); end if;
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
  if v_source in ('x_bst_quote', 'x_bst_reply') then
    -- The seller's first post in a thread joins them to it (so the thread page and search show their cards).
    insert into public.stack_event_sellers (event_id, seller_id, status, joined_at)
    values (e.id, v_seller, 'joined', now())
    on conflict (event_id, seller_id) do update set status = 'joined', joined_at = now(), updated_at = now()
      where public.stack_event_sellers.status <> 'joined';
    update public.stack_events
       set last_activity_at = greatest(coalesce(last_activity_at, '-infinity'::timestamptz),
                                       coalesce(nullif(p->>'posted_at', '')::timestamptz, now()))
     where id = e.id;
  end if;
  return jsonb_build_object('ok', true, 'import', public._xs_import_json(r), 'thread_started', v_thread);
end $$;
revoke all on function public.x_import_create_service(jsonb) from public, anon, authenticated;
grant execute on function public.x_import_create_service(jsonb) to service_role;

-- p: {sellers: [...], threads: [...], bst: [{event_id, seller_id, kind quote|reply, since_id}]}. Forward only.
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
  for x in select value from jsonb_array_elements(coalesce(p->'bst', '[]'::jsonb)) loop
    if (nullif(x->>'since_id', '') is not null and x->>'since_id' !~ '^[0-9]{1,25}$') or x->>'kind' not in ('quote', 'reply') then continue; end if;
    insert into public.x_bst_cursors (event_id, seller_id, kind, since_id, checked_at)
    values ((x->>'event_id')::uuid, (x->>'seller_id')::uuid, x->>'kind', nullif(x->>'since_id', ''), now())
    on conflict (event_id, seller_id, kind) do update
      set since_id = public._xs_newer_id(public.x_bst_cursors.since_id, excluded.since_id), checked_at = now();
    n := n + 1;
  end loop;
  return jsonb_build_object('ok', true, 'updated', n);
end $$;
revoke all on function public.x_cursor_update_service(jsonb) from public, anon, authenticated;
grant execute on function public.x_cursor_update_service(jsonb) to service_role;

-- ── 9. Listing cards from X posts ───────────────────────────────────────────
-- An import from X (or a "From X" upload for a sale) lists with the seller's stack sale rules: offers from the
-- rules (the post's OBO / firm wins), shipping = free when the post says shipped or the rules' first tier, else
-- the dealer's flat default. A card only for trade isn't listed (reason trade_only). Listed cards are added to the
-- sale while it's on. Instagram imports are unchanged.
create or replace function public._xs_rules_ship_cents(p_seller uuid) returns integer
language sql stable security definer set search_path = public as $$
  select (select (t->>'cents')::int from jsonb_array_elements(r.shipping_rules) with ordinality as x(t, o)
           where (t->>'cents') ~ '^\d{1,7}$' order by o limit 1)
    from public.seller_house_rules r where r.seller_id = p_seller
$$;
revoke all on function public._xs_rules_ship_cents(uuid) from public, anon, authenticated;

create or replace function public.ig_import_list_items(p_item_ids uuid[]) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_service boolean := public._listing_is_service();
  v_seller uuid; d public.dealer_listing_defaults; it record; inv record; imp public.listing_imports; hr public.seller_house_rules;
  v_offers boolean; v_ship boolean; v_pickup boolean; v_modes text[]; v_flat int; v_show text; v_ship_note text; v_x boolean;
  v_ids uuid[] := '{}'; v_items jsonb := '{}'::jsonb; res jsonb; v_listed jsonb := '[]'::jsonb; v_not jsonb := '[]'::jsonb;
  s jsonb; v_pub uuid[]; v_event_of jsonb := '{}'::jsonb; v_rules_ship int;
begin
  if not v_service and v_uid is null then return jsonb_build_object('error', 'not_signed_in'); end if;
  if p_item_ids is null or cardinality(p_item_ids) = 0 then return jsonb_build_object('error', 'no_items'); end if;
  if cardinality(p_item_ids) > 200 then return jsonb_build_object('error', 'too_many', 'max', 200); end if;
  if v_service then
    if (select count(distinct seller_id) from public.listing_import_items where id = any(p_item_ids)) > 1 then
      return jsonb_build_object('error', 'multiple_sellers'); end if;
    select min(seller_id::text)::uuid into v_seller from public.listing_import_items where id = any(p_item_ids);
    if v_seller is null then return jsonb_build_object('error', 'not_found'); end if;
  else
    v_seller := v_uid;
  end if;
  select * into d from public.dealer_listing_defaults where seller_id = v_seller;
  select * into hr from public.seller_house_rules where seller_id = v_seller;
  v_rules_ship := public._xs_rules_ship_cents(v_seller);

  for it in select * from public.listing_import_items
             where id = any(p_item_ids) and seller_id = v_seller order by created_at, id for update loop
    if it.status not in ('added', 'duplicate', 'listed') or it.inventory_id is null then
      v_not := v_not || jsonb_build_object('item_id', it.id, 'reason', 'not_added'); continue;
    end if;
    select * into imp from public.listing_imports where id = it.import_id;
    v_x := imp.source like 'x\_%' or imp.event_id is not null or imp.x_post_id is not null;
    if v_x and coalesce(it.caption_notes->>'intent', 'sale') = 'trade' then
      v_not := v_not || jsonb_build_object('item_id', it.id, 'inventory_id', it.inventory_id, 'reason', 'trade_only'); continue;
    end if;
    select id, listing_status, status into inv from public.inventory where id = it.inventory_id and seller_id = v_seller for update;
    if inv.id is null then
      v_not := v_not || jsonb_build_object('item_id', it.id, 'reason', 'not_found'); continue;
    end if;
    if coalesce(inv.listing_status, 'draft') in ('draft', 'delisted') and coalesce(inv.status, '') <> 'Sold' then
      v_ship_note := it.caption_notes->>'shipping';
      if v_x then
        v_offers := coalesce(it.accepts_offers, hr.accepts_offers, d.accepts_offers, true);
        v_ship := true;
        v_flat := case when v_ship_note = 'included' then 0 else coalesce(v_rules_ship, d.flat_shipping_cents) end;
      else
        v_offers := coalesce(it.accepts_offers, d.accepts_offers, true);
        v_ship := coalesce(d.ship, true) or v_ship_note is not null;
      end if;
      -- The caption's show, else the default pickup show; only while the dealer is still in it.
      v_show := coalesce(it.pickup_show_id, case when coalesce(d.pickup, false) then d.pickup_show_id end);
      if v_show is not null and not exists (select 1 from public.show_sellers ss
                                              where ss.show_id = v_show and ss.seller_id = v_seller) then
        v_show := null;
      end if;
      v_pickup := coalesce(d.pickup, false) or it.pickup_show_id is not null;
      if not v_pickup then v_show := null; end if;
      v_modes := array_remove(array[case when v_ship then 'ship' end, case when v_pickup then 'local_pickup' end], null);
      if cardinality(v_modes) = 0 then v_modes := array['ship']; v_ship := true; end if;
      if not v_x then
        v_flat := case when not v_ship then null when v_ship_note = 'included' then 0 else d.flat_shipping_cents end;
      end if;
      update public.inventory
         set accepts_offers = v_offers, sale_modes = v_modes,
             shipping_options = case when v_flat is not null then jsonb_build_object('flat_cents', v_flat) end,
             pickup_show_id = v_show
       where id = inv.id;
    end if;
    v_ids := v_ids || inv.id;
    v_items := v_items || jsonb_build_object(inv.id::text, it.id);
    if imp.event_id is not null then v_event_of := v_event_of || jsonb_build_object(inv.id::text, jsonb_build_object('event', imp.event_id, 'import', imp.id)); end if;
  end loop;

  if cardinality(v_ids) > 0 then
    res := public._publish_listings_as(v_seller, v_ids, case when v_service then 'system' else 'dealer' end,
                                       case when v_service then 'ig_auto_list' else v_seller::text end);
    select coalesce(array_agg((x)::uuid), '{}') into v_pub from jsonb_array_elements_text(res->'published') x;
    update public.listing_import_items set status = 'listed', updated_at = now()
     where seller_id = v_seller and inventory_id = any(v_pub) and id = any(p_item_ids) and status in ('added', 'duplicate');
    -- Into the sale (or thread) while it's on and the seller is in it.
    insert into public.stack_event_listings (event_id, inventory_id, source_import_id)
    select (v_event_of->(p::text)->>'event')::uuid, p, (v_event_of->(p::text)->>'import')::uuid
      from unnest(v_pub) p
      join public.stack_events e on e.id = (v_event_of->(p::text)->>'event')::uuid
      join public.stack_event_sellers ss on ss.event_id = e.id and ss.seller_id = v_seller and ss.status = 'joined'
     where v_event_of ? (p::text) and e.status = 'live' and now() < e.ends_at
    on conflict do nothing;
    select coalesce(jsonb_agg(jsonb_build_object('item_id', v_items->>(p::text), 'inventory_id', p,
                     'event_id', v_event_of->(p::text)->>'event')), '[]'::jsonb)
      into v_listed from unnest(v_pub) p;
    for s in select value from jsonb_array_elements(res->'skipped') loop
      v_not := v_not || jsonb_build_object('item_id', v_items->>(s->>'id'), 'inventory_id', s->>'id', 'reason', s->>'reason');
    end loop;
  end if;
  select v_not || coalesce(jsonb_agg(jsonb_build_object('item_id', x, 'reason', 'not_found')), '[]'::jsonb) into v_not
    from unnest(p_item_ids) x where not exists (select 1 from public.listing_import_items i where i.id = x and i.seller_id = v_seller);
  return jsonb_build_object('ok', true, 'listed', v_listed, 'not_listed', v_not);
end $$;
revoke all on function public.ig_import_list_items(uuid[]) from public, anon;
grant execute on function public.ig_import_list_items(uuid[]) to authenticated, service_role;

-- ── 10. Automatic listing for X ─────────────────────────────────────────────
-- Instagram as before. X: the platform switch, the seller's toggle for that sale or thread (still joined, still
-- on), read from X (not an upload), and the reader didn't mark the post for review (price conflict, promo).
create or replace function public.ig_import_auto_list_ok_service(p_import_id uuid) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare r public.listing_imports;
begin
  if not public._listing_is_service() and current_user in ('anon', 'authenticated') then raise exception 'service_only'; end if;
  select * into r from public.listing_imports where id = p_import_id;
  if r.id is null or r.status <> 'ready' or r.auto_listed_at is not null then return false; end if;
  if r.source like 'x\_%' or r.event_id is not null or r.x_post_id is not null then
    if r.source not in ('x_hashtag', 'x_thread', 'x_bst_quote', 'x_bst_reply') or r.event_id is null then return false; end if;
    if not public._xs_auto_list_available() then return false; end if;
    if coalesce(r.caption_read->>'no_auto_list', 'false') = 'true' then return false; end if;
    return exists (select 1 from public.stack_event_sellers s join public.stack_events e on e.id = s.event_id
                    where s.event_id = r.event_id and s.seller_id = r.seller_id and s.status = 'joined' and s.auto_list
                      and e.status = 'live' and now() < e.ends_at);
  end if;
  if not public._ig_list_when_ready_ok(r.seller_id) then return false; end if;
  if r.source in ('upload', 'share', 'mcp') and not r.list_when_ready then return false; end if;
  return true;
end $$;
revoke all on function public.ig_import_auto_list_ok_service(uuid) from public, anon, authenticated;
grant execute on function public.ig_import_auto_list_ok_service(uuid) to service_role;

-- The seller's house rules for the import job (shipping text in a post is compared to them in review).
create or replace function public.x_house_rules_service(p_seller uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select public._xs_rules_json(r) from public.seller_house_rules r where r.seller_id = p_seller
$$;
revoke all on function public.x_house_rules_service(uuid) from public, anon, authenticated;
grant execute on function public.x_house_rules_service(uuid) to service_role;

-- ── 11. Review inbox: which post and sale a card came from ──────────────────
create or replace function public.ig_review_imports(p_limit int default 30) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then return jsonb_build_object('error', 'not_signed_in'); end if;
  return jsonb_build_object('ok', true,
    'to_review', (select count(*) from public.listing_import_items i join public.listing_imports imp on imp.id = i.import_id
                   where i.seller_id = v_uid and imp.status = 'ready' and i.status in ('pending', 'needs_look')),
    'imports', coalesce((
      select jsonb_agg(x order by x->>'created_at' desc) from (
        select jsonb_strip_nulls(jsonb_build_object(
          'id', imp.id, 'source', imp.source, 'permalink', imp.permalink, 'posted_at', imp.posted_at,
          'created_at', imp.created_at, 'caption', left(imp.caption, 600), 'caption_read', imp.caption_read,
          'error', imp.error, 'post_label', imp.post_label,
          'event', (select jsonb_build_object('slug', e.slug, 'name', e.name, 'kind', e.kind, 'url', '/e/' || e.slug,
                                              'hashtags', to_jsonb(e.hashtags))
                      from public.stack_events e where e.id = imp.event_id),
          'photo', (select coalesce(im.storage_path, null) from public.listing_import_images im
                     where im.import_id = imp.id order by im.idx limit 1),
          'items', coalesce((select jsonb_agg(jsonb_build_object(
              'id', i.id, 'image_idx', i.image_idx, 'status', i.status, 'reason', i.reason,
              'confidence', i.confidence, 'player', i.player, 'year', i.year, 'card_set', i.card_set,
              'card_number', i.card_number, 'parallel', i.parallel, 'grader', i.grader, 'grade', i.grade,
              'cert_number', i.cert_number, 'catalog_card_id', i.catalog_card_id,
              'price_cents', i.price_cents, 'price_source', i.price_source, 'lot_group', i.lot_group,
              'accepts_offers', i.accepts_offers, 'ship', i.ship, 'pickup_show_id', i.pickup_show_id,
              'caption_notes', i.caption_notes, 'inventory_id', i.inventory_id,
              'candidates', i.identification->'candidates',
              'crop_path', (select c.crop_key from public.card_captures c where c.id = i.crop_capture_id))
            order by i.image_idx nulls last, i.created_at, i.id)
            from public.listing_import_items i where i.import_id = imp.id), '[]'::jsonb))) x
          from public.listing_imports imp
         where imp.seller_id = v_uid and imp.status = 'ready'
         order by imp.created_at desc
         limit greatest(1, least(coalesce(p_limit, 30), 100))) s), '[]'::jsonb));
end $$;
revoke all on function public.ig_review_imports(int) from public, anon;
grant execute on function public.ig_review_imports(int) to authenticated;

commit;

-- Check: should return 7.
-- select count(*) from pg_proc where proname in ('x_set_bst_opt_in','stack_event_set_auto_list','x_bst_thread_save',
--   'x_bst_thread_add','x_house_rules_service','_xs_post_time','_xs_item_trade_flag');
