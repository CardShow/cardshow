-- X stack sales, Phase 1: data model, X account linking, seller house rules.
-- Spec: "CardShow: X Instant Listing for Stack Sales — Build Spec v1" (2026-12-10), with the changes Stephen
-- approved on 2026-12-11 (docs/x-stacks-phase0.md section 10):
--   * no stored X tokens: linking only proves the seller owns the account (no social_oauth_tokens table)
--   * payment methods stay in dealer_payment_methods (house rules don't copy them)
--   * an event is hashtags + a date window; house rules gain free_over_cents and max_cards_per_stack;
--     shipping tiers are {name, max_cards or null, cents}
--
-- 1. dealer_social_accounts: platform 'x', x_user_id (one X account per seller, one seller per X account)
-- 2. x_oauth_states (service only): the short-lived state + PKCE verifier between connect and callback
-- 3. x_api_usage (service only): X reads per day, for the daily budget
-- 4. seller_house_rules (one per seller), set_house_rules(), my_house_rules(), get_seller_house_rules(handle)
-- 5. stack_events, stack_event_sellers, stack_event_listings (filled from Phase 2)
-- 6. listing_imports: sources 'x_hashtag' / 'x_thread', event_id, external_author_id, conversation_id, post_label
-- 7. x_link_account_service() (service role), x_my_account(), x_disconnect()
--
-- Nothing here writes listings, sales or the ledger. Re-runnable.

-- ── 1. X accounts ─────────────────────────────────────────────────────────────
alter table public.dealer_social_accounts add column if not exists x_user_id text;
do $$ declare c text; begin
  select conname into c from pg_constraint
   where conrelid = 'public.dealer_social_accounts'::regclass and contype = 'c'
     and pg_get_constraintdef(oid) ~ 'platform' and pg_get_constraintdef(oid) ~ '''instagram''';
  if c is not null then execute format('alter table public.dealer_social_accounts drop constraint %I', c); end if;
  alter table public.dealer_social_accounts add constraint dealer_social_accounts_platform_check
    check (platform in ('instagram', 'x'));
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'dealer_social_accounts_x_user_check') then
    alter table public.dealer_social_accounts add constraint dealer_social_accounts_x_user_check
      check (platform <> 'x' or (x_user_id ~ '^[0-9]{1,25}$' and verify_method = 'oauth' and verified_at is not null));
  end if;
end $$;
-- An X account belongs to one seller at a time.
create unique index if not exists dealer_social_accounts_x_user_idx
  on public.dealer_social_accounts (x_user_id) where platform = 'x' and revoked_at is null;
grant select (x_user_id) on public.dealer_social_accounts to authenticated;

-- ── 2. OAuth state (service only) ─────────────────────────────────────────────
-- Holds the state (hashed) and the PKCE verifier for 10 minutes between "Connect X" and X's callback.
-- Never an X token: tokens are used once in the callback and discarded.
create table if not exists public.x_oauth_states (
  state_hash     text primary key,
  seller_id      uuid not null references public.sellers(id) on delete cascade,
  code_verifier  text not null check (length(code_verifier) between 43 and 128),
  created_at     timestamptz not null default now(),
  expires_at     timestamptz not null default now() + interval '10 minutes'
);
create index if not exists x_oauth_states_seller_idx on public.x_oauth_states (seller_id, created_at desc);
alter table public.x_oauth_states enable row level security;
revoke all on public.x_oauth_states from public, anon, authenticated;
grant all on public.x_oauth_states to service_role;

-- ── 3. X API usage (service only) ─────────────────────────────────────────────
-- Pay-per-use prices (X console, 2026-12-11): $0.005 per post read, $0.010 per user read.
create table if not exists public.x_api_usage (
  day            date primary key,
  post_reads     integer not null default 0,
  user_reads     integer not null default 0,
  requests       integer not null default 0,
  alert_sent_at  timestamptz,
  updated_at     timestamptz not null default now()
);
alter table public.x_api_usage enable row level security;
revoke all on public.x_api_usage from public, anon, authenticated;
grant all on public.x_api_usage to service_role;

create or replace function public._xs_today() returns date
language sql stable as $$ select (now() at time zone 'America/Los_Angeles')::date $$;

create or replace function public._xs_is_service() returns boolean
language sql stable as $$
  -- 'role' is the caller's role even inside a SECURITY DEFINER function (current_user is the owner there).
  select coalesce(nullif(current_setting('role', true), ''), 'none') not in ('anon', 'authenticated')
     and coalesce(current_setting('request.jwt.claim.role', true), '') not in ('anon', 'authenticated')
     and coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'role', '') not in ('anon', 'authenticated')
$$;
revoke all on function public._xs_is_service() from public, anon, authenticated;

-- Counts reads and returns the day's totals and cost in cents (rounded up).
create or replace function public.x_api_bump_service(p_post_reads integer, p_user_reads integer, p_requests integer default 1)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r public.x_api_usage;
begin
  if not public._xs_is_service() then raise exception 'service_only'; end if;
  insert into public.x_api_usage (day, post_reads, user_reads, requests)
  values (public._xs_today(), greatest(coalesce(p_post_reads, 0), 0), greatest(coalesce(p_user_reads, 0), 0),
          greatest(coalesce(p_requests, 0), 0))
  on conflict (day) do update set post_reads = x_api_usage.post_reads + excluded.post_reads,
    user_reads = x_api_usage.user_reads + excluded.user_reads,
    requests = x_api_usage.requests + excluded.requests, updated_at = now()
  returning * into r;
  return jsonb_build_object('day', r.day, 'post_reads', r.post_reads, 'user_reads', r.user_reads,
    'requests', r.requests, 'cost_cents', ceil(r.post_reads * 0.5 + r.user_reads * 1.0)::int,
    'alert_sent_at', r.alert_sent_at);
end $$;
revoke all on function public.x_api_bump_service(integer, integer, integer) from public, anon, authenticated;
grant execute on function public.x_api_bump_service(integer, integer, integer) to service_role;

-- ── 4. House rules ────────────────────────────────────────────────────────────
create table if not exists public.seller_house_rules (
  seller_id            uuid primary key references public.sellers(id) on delete cascade,
  claim_word           text not null default 'take' check (claim_word ~ '^[a-z]{2,12}$'),
  accepts_offers       boolean not null default true,
  takes_beat_offers    boolean not null default true,
  gs_fee_pct           numeric(4,2) not null default 0 check (gs_fee_pct between 0 and 10),
  shipping_rules       jsonb not null default '[]'::jsonb check (jsonb_typeof(shipping_rules) = 'array'),
  free_over_cents      integer check (free_over_cents is null or free_over_cents between 100 and 10000000),
  max_cards_per_stack  integer check (max_cards_per_stack is null or max_cards_per_stack between 1 and 500),
  ships_with           text not null default 'USPS' check (length(ships_with) between 1 and 30),
  holder_not_included  boolean not null default false,
  pay_within_hours     integer check (pay_within_hours is null or pay_within_hours between 1 and 336),
  updated_at           timestamptz not null default now()
);
alter table public.seller_house_rules enable row level security;
drop policy if exists seller_house_rules_read_own on public.seller_house_rules;
create policy seller_house_rules_read_own on public.seller_house_rules
  for select to authenticated using (seller_id = auth.uid());
revoke all on public.seller_house_rules from public, anon, authenticated;
grant select on public.seller_house_rules to authenticated;
grant all on public.seller_house_rules to service_role;

create or replace function public._xs_is_seller() returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and exists (select 1 from public.sellers where id = auth.uid())
$$;
revoke all on function public._xs_is_seller() from public, anon;
grant execute on function public._xs_is_seller() to authenticated;

-- What anyone may see. Never payment handles (those live in dealer_payment_methods, shown only on invoices).
create or replace function public._xs_rules_json(p_row public.seller_house_rules) returns jsonb
language sql stable as $$
  select case when p_row.seller_id is null then null else jsonb_build_object(
    'claim_word', p_row.claim_word,
    'accepts_offers', p_row.accepts_offers,
    'takes_beat_offers', p_row.takes_beat_offers,
    'gs_fee_pct', p_row.gs_fee_pct,
    'shipping_rules', p_row.shipping_rules,
    'free_over_cents', p_row.free_over_cents,
    'max_cards_per_stack', p_row.max_cards_per_stack,
    'ships_with', p_row.ships_with,
    'holder_not_included', p_row.holder_not_included,
    'pay_within_hours', p_row.pay_within_hours,
    'updated_at', p_row.updated_at) end
$$;

-- Which kinds of payment the seller takes (venmo, paypal...), never the handles. Empty before the orders migration.
create or replace function public._xs_payment_kinds(p_seller uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v jsonb;
begin
  if to_regclass('public.dealer_payment_methods') is null then return '[]'::jsonb; end if;
  execute $q$ select coalesce(jsonb_agg(distinct m->>'kind'), '[]'::jsonb)
                from public.dealer_payment_methods d, jsonb_array_elements(d.methods) m
               where d.dealer_id = $1 and coalesce(m->>'kind', '') <> '' $q$ into v using p_seller;
  return coalesce(v, '[]'::jsonb);
end $$;
revoke all on function public._xs_payment_kinds(uuid) from public, anon, authenticated;

-- p_rules: any of the column names above. Missing keys keep their value (defaults on the first save).
-- Errors: {error: 'not_a_seller'} or {error: 'bad_field', field}.
create or replace function public.set_house_rules(p_rules jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  r public.seller_house_rules;
  t jsonb; v_tiers jsonb := '[]'::jsonb; v_name text; v_max int; v_cents int; n int := 0;
  v_txt text; v_num numeric;
begin
  if not public._xs_is_seller() then return jsonb_build_object('error', 'not_a_seller'); end if;
  if p_rules is null or jsonb_typeof(p_rules) <> 'object' then return jsonb_build_object('error', 'bad_field', 'field', 'rules'); end if;
  select * into r from public.seller_house_rules where seller_id = v_uid for update;
  if r.seller_id is null then
    r.seller_id := v_uid; r.claim_word := 'take'; r.accepts_offers := true; r.takes_beat_offers := true;
    r.gs_fee_pct := 0; r.shipping_rules := '[]'::jsonb; r.ships_with := 'USPS'; r.holder_not_included := false;
  end if;

  begin
    if p_rules ? 'claim_word' then
      v_txt := lower(btrim(coalesce(p_rules->>'claim_word', '')));
      if v_txt !~ '^[a-z]{2,12}$' then return jsonb_build_object('error', 'bad_field', 'field', 'claim_word'); end if;
      r.claim_word := v_txt;
    end if;
    if p_rules ? 'accepts_offers' then
      if jsonb_typeof(p_rules->'accepts_offers') <> 'boolean' then return jsonb_build_object('error', 'bad_field', 'field', 'accepts_offers'); end if;
      r.accepts_offers := (p_rules->>'accepts_offers')::boolean;
    end if;
    if p_rules ? 'takes_beat_offers' then
      if jsonb_typeof(p_rules->'takes_beat_offers') <> 'boolean' then return jsonb_build_object('error', 'bad_field', 'field', 'takes_beat_offers'); end if;
      r.takes_beat_offers := (p_rules->>'takes_beat_offers')::boolean;
    end if;
    if p_rules ? 'holder_not_included' then
      if jsonb_typeof(p_rules->'holder_not_included') <> 'boolean' then return jsonb_build_object('error', 'bad_field', 'field', 'holder_not_included'); end if;
      r.holder_not_included := (p_rules->>'holder_not_included')::boolean;
    end if;
    if p_rules ? 'gs_fee_pct' then
      if jsonb_typeof(p_rules->'gs_fee_pct') not in ('number', 'null') then return jsonb_build_object('error', 'bad_field', 'field', 'gs_fee_pct'); end if;
      v_num := coalesce((p_rules->>'gs_fee_pct')::numeric, 0);
      if v_num < 0 or v_num > 10 or v_num <> round(v_num, 2) then
        return jsonb_build_object('error', 'bad_field', 'field', 'gs_fee_pct'); end if;
      r.gs_fee_pct := v_num;
    end if;
    if p_rules ? 'free_over_cents' then
      if jsonb_typeof(p_rules->'free_over_cents') not in ('number', 'null') then return jsonb_build_object('error', 'bad_field', 'field', 'free_over_cents'); end if;
      r.free_over_cents := (p_rules->>'free_over_cents')::int;
      if r.free_over_cents is not null and (r.free_over_cents < 100 or r.free_over_cents > 10000000) then
        return jsonb_build_object('error', 'bad_field', 'field', 'free_over_cents'); end if;
    end if;
    if p_rules ? 'max_cards_per_stack' then
      if jsonb_typeof(p_rules->'max_cards_per_stack') not in ('number', 'null') then return jsonb_build_object('error', 'bad_field', 'field', 'max_cards_per_stack'); end if;
      r.max_cards_per_stack := (p_rules->>'max_cards_per_stack')::int;
      if r.max_cards_per_stack is not null and (r.max_cards_per_stack < 1 or r.max_cards_per_stack > 500) then
        return jsonb_build_object('error', 'bad_field', 'field', 'max_cards_per_stack'); end if;
    end if;
    if p_rules ? 'pay_within_hours' then
      if jsonb_typeof(p_rules->'pay_within_hours') not in ('number', 'null') then return jsonb_build_object('error', 'bad_field', 'field', 'pay_within_hours'); end if;
      r.pay_within_hours := (p_rules->>'pay_within_hours')::int;
      if r.pay_within_hours is not null and (r.pay_within_hours < 1 or r.pay_within_hours > 336) then
        return jsonb_build_object('error', 'bad_field', 'field', 'pay_within_hours'); end if;
    end if;
    if p_rules ? 'ships_with' then
      v_txt := btrim(coalesce(p_rules->>'ships_with', ''));
      if length(v_txt) not between 1 and 30 then return jsonb_build_object('error', 'bad_field', 'field', 'ships_with'); end if;
      r.ships_with := v_txt;
    end if;
    if p_rules ? 'shipping_rules' then
      if jsonb_typeof(p_rules->'shipping_rules') <> 'array' or jsonb_array_length(p_rules->'shipping_rules') > 6 then
        return jsonb_build_object('error', 'bad_field', 'field', 'shipping_rules'); end if;
      for t in select * from jsonb_array_elements(p_rules->'shipping_rules') loop
        n := n + 1;
        if jsonb_typeof(t) <> 'object' then return jsonb_build_object('error', 'bad_field', 'field', 'shipping_rules', 'tier', n); end if;
        v_name := btrim(coalesce(t->>'name', ''));
        if length(v_name) not between 1 and 30 or jsonb_typeof(t->'cents') <> 'number'
           or jsonb_typeof(coalesce(t->'max_cards', 'null'::jsonb)) not in ('number', 'null') then
          return jsonb_build_object('error', 'bad_field', 'field', 'shipping_rules', 'tier', n); end if;
        v_cents := (t->>'cents')::numeric;
        v_max := (t->>'max_cards')::numeric;
        if (t->>'cents')::numeric <> v_cents or v_cents < 0 or v_cents > 100000
           or (v_max is not null and ((t->>'max_cards')::numeric <> v_max or v_max < 1 or v_max > 500)) then
          return jsonb_build_object('error', 'bad_field', 'field', 'shipping_rules', 'tier', n); end if;
        v_tiers := v_tiers || jsonb_build_object('name', v_name, 'max_cards', v_max, 'cents', v_cents);
      end loop;
      -- smallest first, the tier with no limit last
      select coalesce(jsonb_agg(x order by (x->>'max_cards')::int nulls last, (x->>'cents')::int), '[]'::jsonb)
        into v_tiers from jsonb_array_elements(v_tiers) x;
      r.shipping_rules := v_tiers;
    end if;
  exception when invalid_text_representation or numeric_value_out_of_range then
    return jsonb_build_object('error', 'bad_field', 'field', 'rules');
  end;

  r.updated_at := now();
  insert into public.seller_house_rules values (r.*)
  on conflict (seller_id) do update set claim_word = excluded.claim_word, accepts_offers = excluded.accepts_offers,
    takes_beat_offers = excluded.takes_beat_offers, gs_fee_pct = excluded.gs_fee_pct,
    shipping_rules = excluded.shipping_rules, free_over_cents = excluded.free_over_cents,
    max_cards_per_stack = excluded.max_cards_per_stack, ships_with = excluded.ships_with,
    holder_not_included = excluded.holder_not_included, pay_within_hours = excluded.pay_within_hours,
    updated_at = excluded.updated_at;
  return jsonb_build_object('ok', true, 'rules', public._xs_rules_json(r));
end $$;
revoke all on function public.set_house_rules(jsonb) from public, anon;
grant execute on function public.set_house_rules(jsonb) to authenticated;

create or replace function public.my_house_rules() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare r public.seller_house_rules;
begin
  if not public._xs_is_seller() then return jsonb_build_object('error', 'not_a_seller'); end if;
  select * into r from public.seller_house_rules where seller_id = auth.uid();
  return jsonb_build_object('rules', public._xs_rules_json(r), 'payment_kinds', public._xs_payment_kinds(auth.uid()));
end $$;
revoke all on function public.my_house_rules() from public, anon;
grant execute on function public.my_house_rules() to authenticated;

-- Public (storefront, event hub): the seller's rules and payment kinds, never handles. rules null = not set.
create or replace function public.get_seller_house_rules(p_handle text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_id uuid; v_handle text; r public.seller_house_rules;
begin
  select id, handle into v_id, v_handle from public.sellers where lower(handle) = lower(btrim(coalesce(p_handle, ''))) limit 1;
  if v_id is null then return jsonb_build_object('error', 'not_found'); end if;
  select * into r from public.seller_house_rules where seller_id = v_id;
  return jsonb_build_object('handle', v_handle, 'rules', public._xs_rules_json(r),
    'payment_kinds', case when r.seller_id is null then '[]'::jsonb else public._xs_payment_kinds(v_id) end);
end $$;
revoke all on function public.get_seller_house_rules(text) from public;
grant execute on function public.get_seller_house_rules(text) to anon, authenticated, service_role;

-- ── 5. Stack events ───────────────────────────────────────────────────────────
create table if not exists public.stack_events (
  id              uuid primary key default gen_random_uuid(),
  slug            text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{2,59}$'),
  name            text not null check (length(btrim(name)) between 2 and 100),
  hashtags        text[] not null check (cardinality(hashtags) between 1 and 5),
  host_seller_id  uuid references public.sellers(id) on delete set null,
  host_name       text check (host_name is null or length(host_name) <= 60),
  starts_at       timestamptz not null,
  ends_at         timestamptz not null,
  hold_until      text not null default 'event_end' check (hold_until in ('event_end')),
  grace_hours     integer not null default 24 check (grace_hours between 0 and 168),
  default_rules   jsonb not null default '{}'::jsonb check (jsonb_typeof(default_rules) = 'object'),
  raffle_note     text check (raffle_note is null or length(raffle_note) <= 500),
  status          text not null default 'draft' check (status in ('draft', 'live', 'ended')),
  created_by      uuid references auth.users(id) on delete set null default auth.uid(),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  check (ends_at > starts_at)
);
-- Hashtags lowercase, no '#'.
create or replace function public._xs_hashtags_ok(p text[]) returns boolean
language sql immutable as $$
  select coalesce(bool_and(h ~ '^[a-z0-9_]{2,100}$'), false) from unnest(p) h
$$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'stack_events_hashtags_check2') then
    alter table public.stack_events add constraint stack_events_hashtags_check2 check (public._xs_hashtags_ok(hashtags));
  end if;
end $$;
create index if not exists stack_events_status_idx on public.stack_events (status, starts_at);
create index if not exists stack_events_hashtags_idx on public.stack_events using gin (hashtags);

create or replace function public._xs_is_platform_admin() returns boolean
language plpgsql stable security definer set search_path = public as $$
declare v boolean := false;
begin
  if auth.uid() is null or to_regclass('public.platform_admins') is null then return false; end if;
  execute 'select exists (select 1 from public.platform_admins where id = $1)' into v using auth.uid();
  return coalesce(v, false);
end $$;
revoke all on function public._xs_is_platform_admin() from public, anon;
grant execute on function public._xs_is_platform_admin() to anon, authenticated, service_role;

alter table public.stack_events enable row level security;
drop policy if exists stack_events_read on public.stack_events;
create policy stack_events_read on public.stack_events for select to anon, authenticated
  using (status in ('live', 'ended') or public._xs_is_platform_admin()
         or (auth.uid() is not null and host_seller_id = auth.uid()));
drop policy if exists stack_events_insert_admin on public.stack_events;
create policy stack_events_insert_admin on public.stack_events for insert to authenticated
  with check (public._xs_is_platform_admin());
drop policy if exists stack_events_update on public.stack_events;
create policy stack_events_update on public.stack_events for update to authenticated
  using (public._xs_is_platform_admin() or host_seller_id = auth.uid())
  with check (public._xs_is_platform_admin() or host_seller_id = auth.uid());
drop policy if exists stack_events_delete_admin on public.stack_events;
create policy stack_events_delete_admin on public.stack_events for delete to authenticated
  using (public._xs_is_platform_admin());
revoke all on public.stack_events from public, anon, authenticated;
grant select on public.stack_events to anon, authenticated;
grant insert, update, delete on public.stack_events to authenticated;
grant all on public.stack_events to service_role;

-- A host can edit their event but not hand it to someone else or change its link.
create or replace function public._xs_event_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  new.hashtags := (select array_agg(distinct lower(regexp_replace(h, '^#+', ''))) from unnest(new.hashtags) h);
  new.updated_at := now();
  if tg_op = 'UPDATE' and coalesce(current_setting('role', true), '') = 'authenticated' and not public._xs_is_platform_admin()
     and (new.host_seller_id is distinct from old.host_seller_id or new.slug is distinct from old.slug
          or new.created_by is distinct from old.created_by) then
    raise exception 'only_platform_owner';
  end if;
  return new;
end $$;
drop trigger if exists stack_events_guard on public.stack_events;
create trigger stack_events_guard before insert or update on public.stack_events
  for each row execute function public._xs_event_guard();

create or replace function public._xs_event_public(p_event uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.stack_events where id = p_event and status in ('live', 'ended'))
$$;
revoke all on function public._xs_event_public(uuid) from public;
grant execute on function public._xs_event_public(uuid) to anon, authenticated, service_role;

create table if not exists public.stack_event_sellers (
  event_id   uuid not null references public.stack_events(id) on delete cascade,
  seller_id  uuid not null references public.sellers(id) on delete cascade,
  joined_at  timestamptz,
  auto_list  boolean not null default false,
  status     text not null default 'invited' check (status in ('invited', 'joined', 'left')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (event_id, seller_id)
);
create index if not exists stack_event_sellers_seller_idx on public.stack_event_sellers (seller_id, status);
alter table public.stack_event_sellers enable row level security;
drop policy if exists stack_event_sellers_read on public.stack_event_sellers;
create policy stack_event_sellers_read on public.stack_event_sellers for select to anon, authenticated
  using ((auth.uid() is not null and seller_id = auth.uid())
         or (status = 'joined' and public._xs_event_public(event_id))
         or public._xs_is_platform_admin());
revoke all on public.stack_event_sellers from public, anon, authenticated;
grant select on public.stack_event_sellers to anon, authenticated;
grant all on public.stack_event_sellers to service_role;

create table if not exists public.stack_event_listings (
  event_id          uuid not null references public.stack_events(id) on delete cascade,
  inventory_id      uuid not null references public.inventory(id) on delete cascade,
  source_import_id  uuid references public.listing_imports(id) on delete set null,
  added_at          timestamptz not null default now(),
  primary key (event_id, inventory_id)
);
create index if not exists stack_event_listings_inv_idx on public.stack_event_listings (inventory_id);
alter table public.stack_event_listings enable row level security;
drop policy if exists stack_event_listings_read on public.stack_event_listings;
create policy stack_event_listings_read on public.stack_event_listings for select to anon, authenticated
  using (public._xs_event_public(event_id) or public._xs_is_platform_admin());
revoke all on public.stack_event_listings from public, anon, authenticated;
grant select on public.stack_event_listings to anon, authenticated;
grant all on public.stack_event_listings to service_role;

-- ── 6. Imports from X ─────────────────────────────────────────────────────────
alter table public.listing_imports
  add column if not exists event_id uuid references public.stack_events(id) on delete set null,
  add column if not exists external_author_id text,
  add column if not exists conversation_id text,
  add column if not exists post_label text check (post_label is null or length(post_label) <= 40);
do $$ declare c text; begin
  select conname into c from pg_constraint
   where conrelid = 'public.listing_imports'::regclass and contype = 'c' and pg_get_constraintdef(oid) ~ '''ig_tag''';
  if c is not null then execute format('alter table public.listing_imports drop constraint %I', c); end if;
  alter table public.listing_imports add constraint listing_imports_source_check
    check (source in ('ig_tag', 'ig_connected', 'share', 'upload', 'mcp', 'x_hashtag', 'x_thread'));
end $$;
create index if not exists listing_imports_event_idx on public.listing_imports (event_id) where event_id is not null;
create index if not exists listing_imports_conversation_idx on public.listing_imports (conversation_id) where conversation_id is not null;

-- ── 7. Linking an X account ───────────────────────────────────────────────────
create or replace function public._xs_account_json(p_row public.dealer_social_accounts) returns jsonb
language sql stable as $$
  select case when p_row.id is null then null else jsonb_build_object(
    'username', p_row.username, 'x_user_id', p_row.x_user_id, 'verified_at', p_row.verified_at,
    'connected', p_row.revoked_at is null) end
$$;

create or replace function public.x_my_account() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare r public.dealer_social_accounts;
begin
  if not public._xs_is_seller() then return jsonb_build_object('error', 'not_a_seller'); end if;
  select * into r from public.dealer_social_accounts
   where seller_id = auth.uid() and platform = 'x' and revoked_at is null;
  return jsonb_build_object('account', public._xs_account_json(r));
end $$;
revoke all on function public.x_my_account() from public, anon;
grant execute on function public.x_my_account() to authenticated;

-- Called by netlify/functions/x-callback.js after X confirmed who signed in (GET /2/users/me).
-- Errors: not_a_seller, bad_account, x_account_taken (linked to another seller), username_taken.
create or replace function public.x_link_account_service(p_seller uuid, p_x_user_id text, p_username text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_user text := lower(regexp_replace(btrim(coalesce(p_username, '')), '^@+', ''));
  v_xid text := btrim(coalesce(p_x_user_id, ''));
  r public.dealer_social_accounts;
begin
  if not public._xs_is_service() then raise exception 'service_only'; end if;
  if p_seller is null or not exists (select 1 from public.sellers where id = p_seller) then
    return jsonb_build_object('error', 'not_a_seller'); end if;
  if v_user !~ '^[a-z0-9_]{1,15}$' or v_xid !~ '^[0-9]{1,25}$' then return jsonb_build_object('error', 'bad_account'); end if;
  perform pg_advisory_xact_lock(hashtext('x_link:' || v_xid));
  if exists (select 1 from public.dealer_social_accounts where platform = 'x' and x_user_id = v_xid
               and revoked_at is null and seller_id <> p_seller) then
    return jsonb_build_object('error', 'x_account_taken'); end if;
  if exists (select 1 from public.dealer_social_accounts where platform = 'x' and username = v_user
               and verified_at is not null and revoked_at is null and x_user_id <> v_xid) then
    return jsonb_build_object('error', 'username_taken'); end if;

  select * into r from public.dealer_social_accounts
   where seller_id = p_seller and platform = 'x' and revoked_at is null for update;
  if r.id is not null and r.x_user_id <> v_xid then
    -- a different X account replaces the old one
    update public.dealer_social_accounts set revoked_at = now(), updated_at = now() where id = r.id;
    r.id := null;
  end if;
  if r.id is null then
    insert into public.dealer_social_accounts (seller_id, platform, username, x_user_id, verified_at, verify_method)
    values (p_seller, 'x', v_user, v_xid, now(), 'oauth') returning * into r;
  else
    update public.dealer_social_accounts set username = v_user, verified_at = now(), updated_at = now()
     where id = r.id returning * into r;
  end if;
  return jsonb_build_object('ok', true, 'account', public._xs_account_json(r));
end $$;
revoke all on function public.x_link_account_service(uuid, text, text) from public, anon, authenticated;
grant execute on function public.x_link_account_service(uuid, text, text) to service_role;

-- Stops imports from X (the collector only reads linked accounts). Cards already listed stay listed.
create or replace function public.x_disconnect() returns jsonb
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not public._xs_is_seller() then return jsonb_build_object('error', 'not_a_seller'); end if;
  update public.dealer_social_accounts set revoked_at = now(), listing_opt_in = false, auto_list = false, updated_at = now()
   where seller_id = auth.uid() and platform = 'x' and revoked_at is null;
  get diagnostics n = row_count;
  delete from public.x_oauth_states where seller_id = auth.uid();
  return jsonb_build_object('ok', true, 'disconnected', n > 0);
end $$;
revoke all on function public.x_disconnect() from public, anon;
grant execute on function public.x_disconnect() to authenticated;

-- Check: returns 6 when the migration ran.
-- select count(*) from pg_proc where proname in ('set_house_rules', 'my_house_rules', 'get_seller_house_rules',
--   'x_my_account', 'x_link_account_service', 'x_disconnect');
