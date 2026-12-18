-- X stack sales, step 2: Take, Stacks and the invoice (an order). Run after 20261230120000_x_stacks_handles.sql
-- and 20261212120000_marketplace_orders.sql. Re-runnable. Check query at the bottom returns 9.
--
-- Decisions (Stephen, 2026-12-11):
-- * Buyers don't need to link X. Take asks for a name, a way to reach them and, optionally, their X handle.
-- * First take wins: the card row is locked, the second buyer is told it's taken. No seller confirm window.
-- * A Take is a reservation (reason 'take') that lasts until the sale ends plus its grace hours. All of one buyer's
--   takes from one seller in one sale make a Stack. The seller sends the invoice when the buyer asks or when the
--   sale ends: the takes become one reservation (reason 'stack') and one order (source 'x_stack'), already
--   confirmed, so the buyer gets the seller's payment links straight away. From there it's an ordinary order
--   (Orders panel: mark paid, shipped). Nothing is sold until the order is marked paid.
-- * Take beats offers: a take closes the card's open offers (the offerers get the usual "no longer available"
--   email). A seller with takes_beat_offers off can't have a card taken while an offer is open on it.
-- * Hold and Buy now are refused on a card in a live sale (Take replaces them there).

begin;

-- ── 1. Reasons, caps, orders ──────────────────────────────────────────────────
alter table public.listing_reservations drop constraint if exists listing_reservations_reason_check;
alter table public.listing_reservations add constraint listing_reservations_reason_check
  check (reason in ('buy_now','offer_accepted','local_pickup','lot','wholesale','checkout','hold','take','stack'));

alter table public.stack_events
  add column if not exists max_takes_per_buyer integer not null default 50 check (max_takes_per_buyer between 1 and 500);

-- A stack can be bigger than a Buy now bundle.
do $$ declare c text; begin
  for c in select conname from pg_constraint
            where conrelid = 'public.orders'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%cardinality(listing_ids)%'
  loop execute format('alter table public.orders drop constraint %I', c); end loop;
end $$;
alter table public.orders add constraint orders_listing_ids_count check (cardinality(listing_ids) between 1 and 100);
alter table public.orders
  add column if not exists source text not null default 'buy_now',
  add column if not exists stack_id uuid,
  add column if not exists buyer_x_handle text,
  add column if not exists payment_fee_cents integer not null default 0,
  add column if not exists payment_fee_pct numeric(4,2);
alter table public.orders drop constraint if exists orders_source_check;
alter table public.orders add constraint orders_source_check check (source in ('buy_now','x_stack'));

-- ── 2. Stacks ─────────────────────────────────────────────────────────────────
create table if not exists public.stacks (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.stack_events(id) on delete cascade,
  dealer_id uuid not null references public.sellers(id) on delete cascade,
  buyer_id uuid not null references auth.users(id) on delete cascade,
  buyer_name text not null,
  buyer_contact text not null,
  buyer_x_handle text,
  ship_to jsonb,
  status text not null default 'open' check (status in ('open','invoiced','cancelled')),
  order_id uuid references public.orders(id) on delete set null,
  invoice_requested_at timestamptz,
  invoiced_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists stacks_one_open on public.stacks (event_id, dealer_id, buyer_id) where status = 'open';
create index if not exists stacks_dealer_idx on public.stacks (dealer_id, status, created_at desc);
create index if not exists stacks_buyer_idx on public.stacks (buyer_id, created_at desc);
alter table public.stacks enable row level security;
drop policy if exists stacks_read_parties on public.stacks;
create policy stacks_read_parties on public.stacks for select to authenticated
  using (buyer_id = auth.uid() or dealer_id = auth.uid());
revoke all on public.stacks from public, anon, authenticated;
grant select on public.stacks to authenticated;
grant all on public.stacks to service_role;

create table if not exists public.stack_items (
  id uuid primary key default gen_random_uuid(),
  stack_id uuid not null references public.stacks(id) on delete cascade,
  listing_id uuid not null references public.inventory(id) on delete cascade,
  reservation_id uuid,
  price_cents integer not null check (price_cents > 0),
  status text not null default 'held' check (status in ('held','released','invoiced')),
  end_reason text,
  taken_at timestamptz not null default now(),
  ended_at timestamptz
);
create index if not exists stack_items_stack_idx on public.stack_items (stack_id);
create index if not exists stack_items_listing_idx on public.stack_items (listing_id);
alter table public.stack_items enable row level security;
drop policy if exists stack_items_read_parties on public.stack_items;
create policy stack_items_read_parties on public.stack_items for select to authenticated
  using (exists (select 1 from public.stacks s where s.id = stack_id and auth.uid() in (s.buyer_id, s.dealer_id)));
revoke all on public.stack_items from public, anon, authenticated;
grant select on public.stack_items to authenticated;
grant all on public.stack_items to service_role;

-- Email queue (service only).
create table if not exists public.stack_notices (
  id uuid primary key default gen_random_uuid(),
  stack_id uuid not null references public.stacks(id) on delete cascade,
  kind text not null check (kind in ('take','invoice_requested','released','ended')),
  to_whom text not null check (to_whom in ('buyer','dealer')),
  listing_id uuid,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
create index if not exists stack_notices_due_idx on public.stack_notices (created_at) where sent_at is null;
alter table public.stack_notices enable row level security;
revoke all on public.stack_notices from public, anon, authenticated;
grant all on public.stack_notices to service_role;

-- ── 3. Helpers ────────────────────────────────────────────────────────────────
-- The live sale a card is in right now (its seller joined), or null.
create or replace function public._stack_live_event(p_listing uuid) returns public.stack_events
language sql stable security definer set search_path = public as $$
  select e.* from public.stack_event_listings sel
    join public.stack_events e on e.id = sel.event_id
    join public.inventory i on i.id = sel.inventory_id
    join public.stack_event_sellers ss on ss.event_id = e.id and ss.seller_id = i.seller_id and ss.status = 'joined'
   where sel.inventory_id = p_listing and e.status = 'live' and now() >= e.starts_at and now() < e.ends_at
   order by e.ends_at desc limit 1 $$;

-- Shipping from the seller's house rules: free over free_over_cents, else the first tier that fits the card count
-- (rules are stored smallest first, unlimited last). Null = the seller sets it.
create or replace function public._stack_shipping_cents(p_dealer uuid, p_cards integer, p_subtotal integer) returns integer
language plpgsql stable security definer set search_path = public as $$
declare r public.seller_house_rules; t jsonb;
begin
  select * into r from public.seller_house_rules where seller_id = p_dealer;
  if r.seller_id is null then return null; end if;
  if r.free_over_cents is not null and p_subtotal >= r.free_over_cents then return 0; end if;
  for t in select x from jsonb_array_elements(r.shipping_rules) x loop
    if (t->>'max_cards') is null or p_cards <= (t->>'max_cards')::integer then return (t->>'cents')::integer; end if;
  end loop;
  return null;
end $$;

create or replace function public._stack_notice(p_stack uuid, p_kind text, p_to text, p_listing uuid default null) returns void
language sql security definer set search_path = public as $$
  insert into public.stack_notices (stack_id, kind, to_whom, listing_id) values (p_stack, p_kind, p_to, p_listing) $$;

create or replace function public._stack_x_handle(p text) returns text
language sql immutable as $$
  select case when x ~ '^[A-Za-z0-9_]{1,15}$' then x end
    from (select regexp_replace(btrim(coalesce(p, '')), '^(https?://)?(www\.)?(x|twitter)\.com/|^@', '', 'i') x) q $$;

-- Hold and Buy now are refused on a card in a live sale; Take replaces them there.
create or replace function public._stack_reservation_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.reason in ('hold','buy_now') then
    if exists (select 1 from unnest(new.listing_ids) l where (public._stack_live_event(l)).id is not null) then
      raise exception 'in_live_sale' using hint = 'Take this card instead';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists listing_reservations_stack_guard on public.listing_reservations;
create trigger listing_reservations_stack_guard before insert on public.listing_reservations
  for each row execute function public._stack_reservation_guard();

-- What the parties see about a stack.
create or replace function public._stack_json(s public.stacks, p_for text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'id', s.id, 'status', s.status, 'created_at', s.created_at, 'invoice_requested_at', s.invoice_requested_at,
    'invoiced_at', s.invoiced_at, 'order_id', s.order_id,
    'buyer_name', s.buyer_name, 'buyer_x_handle', s.buyer_x_handle,
    'buyer_contact', case when p_for = 'dealer' then s.buyer_contact end,
    'ship_to', s.ship_to,
    'event', (select jsonb_build_object('id', e.id, 'slug', e.slug, 'name', e.name, 'hashtags', to_jsonb(e.hashtags),
                       'ends_at', e.ends_at, 'grace_hours', e.grace_hours,
                       'phase', public._xs_event_phase(e.status, e.starts_at, e.ends_at),
                       'url', '/e/' || e.slug)
                from public.stack_events e where e.id = s.event_id),
    'dealer', (select jsonb_strip_nulls(jsonb_build_object('handle', d.handle,
                        'display_name', coalesce(nullif(d.display_name, ''), d.handle), 'x', public._xs_seller_x(d.id)))
                 from public.sellers d where d.id = s.dealer_id),
    'items', (select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
                         'id', it.id, 'status', it.status, 'end_reason', it.end_reason, 'price_cents', it.price_cents,
                         'taken_at', it.taken_at,
                         'card', case when p_for = 'dealer' then public._offer_dealer_card(it.listing_id)
                                      else public._listing_json(it.listing_id, true) end))
                       order by it.taken_at), '[]'::jsonb)
                from public.stack_items it where it.stack_id = s.id),
    'held_count', (select count(*) from public.stack_items it where it.stack_id = s.id and it.status = 'held'),
    'subtotal_cents', (select coalesce(sum(price_cents), 0) from public.stack_items it
                        where it.stack_id = s.id and it.status in ('held','invoiced')),
    'shipping_estimate_cents', case when s.status = 'open' then public._stack_shipping_cents(s.dealer_id,
                        (select count(*)::int from public.stack_items it where it.stack_id = s.id and it.status = 'held'),
                        (select coalesce(sum(price_cents), 0)::int from public.stack_items it where it.stack_id = s.id and it.status = 'held')) end,
    'rules', (select jsonb_strip_nulls(jsonb_build_object('claim_word', r.claim_word, 'gs_fee_pct', nullif(r.gs_fee_pct, 0),
                       'ships_with', r.ships_with, 'holder_not_included', r.holder_not_included,
                       'pay_within_hours', r.pay_within_hours, 'max_cards_per_stack', r.max_cards_per_stack))
                from public.seller_house_rules r where r.seller_id = s.dealer_id),
    'order', (select jsonb_build_object('status', public._order_status(o), 'total_cents',
                       o.subtotal_cents + coalesce(o.shipping_cents, 0) + o.buyer_fee_cents, 'pay_by', o.pay_by)
                from public.orders o where o.id = s.order_id)))
$$;

-- ── 4. Buyer: Take ────────────────────────────────────────────────────────────
-- Returns { ok, stack_id, item_id, expires_at, stack } or { error: not_signed_in | missing_name | missing_contact |
-- bad_x_handle | not_found | own_listing | not_in_live_sale | taken | unavailable | no_price | offer_pending |
-- take_limit (+ limit) | stack_full (+ limit) }.
create or replace function public.take_listing(p_listing_id uuid, p_name text, p_contact text, p_x_handle text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_name text := left(btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g')), 60);
  v_contact text := left(btrim(regexp_replace(coalesce(p_contact, ''), '\s+', ' ', 'g')), 120);
  v_x text := public._stack_x_handle(p_x_handle);
  c record;
  e public.stack_events;
  r public.seller_house_rules;
  v_stack public.stacks;
  v_exp timestamptz;
  v_res uuid;
  v_item uuid;
  v_n integer;
begin
  if v_uid is null then return jsonb_build_object('error', 'not_signed_in'); end if;
  if length(v_name) < 1 then return jsonb_build_object('error', 'missing_name'); end if;
  if length(v_contact) < 3 then return jsonb_build_object('error', 'missing_contact'); end if;
  if nullif(btrim(coalesce(p_x_handle, '')), '') is not null and v_x is null then return jsonb_build_object('error', 'bad_x_handle'); end if;

  -- First take wins: the card row is locked until this transaction ends.
  select * into c from public.inventory where id = p_listing_id for update;
  if c.id is null then return jsonb_build_object('error', 'not_found'); end if;
  if c.seller_id = v_uid then return jsonb_build_object('error', 'own_listing'); end if;
  e := public._stack_live_event(c.id);
  if e.id is null then return jsonb_build_object('error', 'not_in_live_sale'); end if;
  if c.status <> 'Sold' and c.listing_status = 'reserved' then
    if c.reserved_by = v_uid then return jsonb_build_object('error', 'already_yours'); end if;
    return jsonb_build_object('error', 'taken');
  end if;
  if c.status = 'Sold' or c.listing_status <> 'active' or coalesce(to_jsonb(c)->>'trust_flag', '') in ('flagged','disputed') then
    return jsonb_build_object('error', 'unavailable');
  end if;
  if coalesce(c.price_cents, 0) <= 0 then return jsonb_build_object('error', 'no_price'); end if;

  select * into r from public.seller_house_rules where seller_id = c.seller_id;
  if r.seller_id is not null and not r.takes_beat_offers
     and exists (select 1 from public.offers o where o.listing_ids @> array[c.id] and o.status in ('pending','countered')) then
    return jsonb_build_object('error', 'offer_pending');
  end if;

  perform pg_advisory_xact_lock(hashtext('stack_take:' || v_uid::text || ':' || e.id::text));
  select count(*) into v_n from public.stack_items it join public.stacks s on s.id = it.stack_id
   where s.event_id = e.id and s.buyer_id = v_uid and it.status in ('held','invoiced');
  if v_n >= e.max_takes_per_buyer then return jsonb_build_object('error', 'take_limit', 'limit', e.max_takes_per_buyer); end if;

  select * into v_stack from public.stacks where event_id = e.id and dealer_id = c.seller_id and buyer_id = v_uid and status = 'open';
  if v_stack.id is not null and r.max_cards_per_stack is not null
     and (select count(*) from public.stack_items where stack_id = v_stack.id and status = 'held') >= r.max_cards_per_stack then
    return jsonb_build_object('error', 'stack_full', 'limit', r.max_cards_per_stack);
  end if;
  if v_stack.id is null then
    insert into public.stacks (event_id, dealer_id, buyer_id, buyer_name, buyer_contact, buyer_x_handle)
    values (e.id, c.seller_id, v_uid, v_name, v_contact, v_x) returning * into v_stack;
  else
    update public.stacks set buyer_name = v_name, buyer_contact = v_contact,
           buyer_x_handle = coalesce(v_x, buyer_x_handle), updated_at = now()
     where id = v_stack.id returning * into v_stack;
  end if;

  v_exp := e.ends_at + make_interval(hours => e.grace_hours);
  insert into public.listing_reservations (buyer_id, dealer_id, listing_ids, reason, expires_at, actor_type, actor_id,
                                           buyer_name, buyer_contact, agreed_cents, placed_notice_at)
  values (v_uid, c.seller_id, array[c.id], 'take', v_exp, 'buyer', v_uid::text, v_name, v_contact, c.price_cents, now())
  returning id into v_res;
  perform set_config('cardshow.listing_fn', 'on', true);
  update public.inventory set listing_status = 'reserved', reserved_until = v_exp, reserved_by = v_uid, reservation_id = v_res
   where id = c.id;
  perform set_config('cardshow.listing_fn', 'off', true);
  perform public._listing_log(array[c.id], c.seller_id, 'reserved', 'active', 'reserved', v_res, 'buyer', v_uid::text,
                              jsonb_build_object('reason', 'take', 'event_id', e.id, 'stack_id', v_stack.id));
  -- Take beats offers.
  perform public._offer_close_cards(array[c.id], null, 'taken', v_uid);

  insert into public.stack_items (stack_id, listing_id, reservation_id, price_cents)
  values (v_stack.id, c.id, v_res, c.price_cents) returning id into v_item;
  perform public._stack_notice(v_stack.id, 'take', 'dealer', c.id);
  return jsonb_build_object('ok', true, 'stack_id', v_stack.id, 'item_id', v_item, 'expires_at', v_exp,
                            'stack', public._stack_json(v_stack, 'buyer'));
end $$;

-- ── 5. Release one take (buyer or seller, before the invoice) ─────────────────
create or replace function public.release_stack_item(p_item_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); it public.stack_items; s public.stacks; v_by text;
begin
  if v_uid is null then return jsonb_build_object('error', 'not_signed_in'); end if;
  select * into it from public.stack_items where id = p_item_id for update;
  if it.id is null then return jsonb_build_object('error', 'not_found'); end if;
  select * into s from public.stacks where id = it.stack_id for update;
  if v_uid not in (s.buyer_id, s.dealer_id) then return jsonb_build_object('error', 'not_found'); end if;
  if it.status <> 'held' or s.status <> 'open' then return jsonb_build_object('error', 'not_open', 'status', it.status); end if;
  v_by := case when v_uid = s.dealer_id then 'dealer' else 'buyer' end;
  perform public._release_reservation(it.reservation_id, 'released', v_by || '_released_take', v_by, v_uid::text);
  update public.stack_items set status = 'released', end_reason = v_by || '_released', ended_at = now() where id = it.id;
  perform public._stack_notice(s.id, 'released', case v_by when 'dealer' then 'buyer' else 'dealer' end, it.listing_id);
  if not exists (select 1 from public.stack_items where stack_id = s.id and status = 'held') then
    update public.stacks set status = 'cancelled', updated_at = now() where id = s.id;
  else
    update public.stacks set updated_at = now() where id = s.id;
  end if;
  return jsonb_build_object('ok', true, 'stack', public._stack_json((select x from public.stacks x where x.id = s.id), v_by));
end $$;

-- ── 6. Buyer: send me my total (+ the address) ────────────────────────────────
create or replace function public.request_stack_invoice(p_stack_id uuid, p_ship_to jsonb default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); s public.stacks; v_ship jsonb;
begin
  if v_uid is null then return jsonb_build_object('error', 'not_signed_in'); end if;
  select * into s from public.stacks where id = p_stack_id for update;
  if s.id is null or s.buyer_id <> v_uid then return jsonb_build_object('error', 'not_found'); end if;
  if p_ship_to is not null then
    v_ship := public._order_ship_to(p_ship_to);
    if v_ship is null then return jsonb_build_object('error', 'bad_address'); end if;
  end if;
  if s.status = 'invoiced' then
    -- Already invoiced: the address can still be added to the order until it ships.
    if v_ship is not null then
      update public.orders set ship_to = v_ship, updated_at = now()
       where id = s.order_id and status in ('awaiting_payment','paid');
      update public.stacks set ship_to = v_ship, updated_at = now() where id = s.id;
    end if;
    return jsonb_build_object('ok', true, 'already_invoiced', true, 'order_id', s.order_id);
  end if;
  if s.status <> 'open' then return jsonb_build_object('error', 'not_open', 'status', s.status); end if;
  update public.stacks set ship_to = coalesce(v_ship, ship_to),
         invoice_requested_at = coalesce(invoice_requested_at, now()), updated_at = now()
   where id = s.id returning * into s;
  if s.invoice_requested_at >= now() - interval '1 second' then
    perform public._stack_notice(s.id, 'invoice_requested', 'dealer');
  end if;
  return jsonb_build_object('ok', true, 'stack', public._stack_json(s, 'buyer'));
end $$;

-- ── 7. Seller: send the invoice (the stack becomes an order) ─────────────────
-- Returns { ok, order_id, total_cents, pay_by, ... } or { error: not_found | not_open | empty | shipping_required |
-- bad_shipping }. p_shipping_cents overrides the house-rule shipping.
create or replace function public.send_stack_invoice(p_stack_id uuid, p_shipping_cents integer default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  s public.stacks;
  r public.seller_house_rules;
  v_ids uuid[];
  v_lost uuid[];
  v_sub integer;
  v_ship integer;
  v_fee integer := 0;
  v_pay_by timestamptz;
  v_res uuid;
  v_order uuid := gen_random_uuid();
  it record;
begin
  if v_uid is null then return jsonb_build_object('error', 'not_signed_in'); end if;
  select * into s from public.stacks where id = p_stack_id for update;
  if s.id is null or s.dealer_id <> v_uid then return jsonb_build_object('error', 'not_found'); end if;
  if s.status <> 'open' then return jsonb_build_object('error', 'not_open', 'status', s.status, 'order_id', s.order_id); end if;
  if p_shipping_cents is not null and (p_shipping_cents < 0 or p_shipping_cents > 100000) then
    return jsonb_build_object('error', 'bad_shipping');
  end if;

  perform 1 from public.inventory where id in (select listing_id from public.stack_items where stack_id = s.id and status = 'held')
   order by id for update;
  -- Takes whose card was sold at the table (or otherwise lost) since come off the stack.
  for it in select i2.id, i2.listing_id from public.stack_items i2
              join public.listing_reservations lr on lr.id = i2.reservation_id
             where i2.stack_id = s.id and i2.status = 'held' and lr.status <> 'active' loop
    update public.stack_items set status = 'released', end_reason = 'sold_elsewhere', ended_at = now() where id = it.id;
    v_lost := array_append(v_lost, it.listing_id);
  end loop;
  select array_agg(listing_id order by taken_at), sum(price_cents)::int into v_ids, v_sub
    from public.stack_items where stack_id = s.id and status = 'held';
  if v_ids is null then
    update public.stacks set status = 'cancelled', updated_at = now() where id = s.id;
    return jsonb_build_object('error', 'empty');
  end if;

  v_ship := coalesce(p_shipping_cents, public._stack_shipping_cents(s.dealer_id, cardinality(v_ids), v_sub));
  if v_ship is null then
    return jsonb_build_object('error', 'shipping_required', 'subtotal_cents', v_sub, 'card_count', cardinality(v_ids));
  end if;
  select * into r from public.seller_house_rules where seller_id = s.dealer_id;
  if coalesce(r.gs_fee_pct, 0) > 0 then v_fee := round((v_sub + v_ship) * r.gs_fee_pct / 100.0)::int; end if;
  v_pay_by := now() + make_interval(hours => coalesce(r.pay_within_hours, public._order_setting('stack_pay_hours', 48)));

  -- The takes become one reservation, held until a day past the pay-by time.
  for it in select reservation_id from public.stack_items where stack_id = s.id and status = 'held' loop
    update public.listing_reservations set status = 'converted', ended_at = now(), end_reason = 'stack_invoiced'
     where id = it.reservation_id and status = 'active';
  end loop;
  insert into public.listing_reservations (buyer_id, dealer_id, listing_ids, reason, expires_at, actor_type, actor_id,
                                           buyer_name, buyer_contact, agreed_cents, placed_notice_at)
  values (s.buyer_id, s.dealer_id, v_ids, 'stack', v_pay_by + interval '1 day', 'dealer', v_uid::text,
          s.buyer_name, s.buyer_contact, v_sub, now())
  returning id into v_res;
  perform set_config('cardshow.listing_fn', 'on', true);
  update public.inventory set listing_status = 'reserved', reserved_until = v_pay_by, reserved_by = s.buyer_id, reservation_id = v_res
   where id = any(v_ids);
  perform set_config('cardshow.listing_fn', 'off', true);
  perform public._listing_log(v_ids, s.dealer_id, 'reserved', 'reserved', 'reserved', v_res, 'dealer', v_uid::text,
                              jsonb_build_object('reason', 'stack', 'stack_id', s.id, 'order_id', v_order));

  insert into public.orders (id, buyer_id, dealer_id, listing_ids, fulfillment, ship_to, subtotal_cents, shipping_cents,
                             status, buyer_name, buyer_contact, confirm_by, confirmed_at, pay_by, reservation_id,
                             source, stack_id, buyer_x_handle, payment_fee_cents, payment_fee_pct)
  values (v_order, s.buyer_id, s.dealer_id, v_ids, 'ship', s.ship_to, v_sub, v_ship,
          'awaiting_payment', s.buyer_name, s.buyer_contact, now(), now(), v_pay_by, v_res,
          'x_stack', s.id, s.buyer_x_handle, v_fee, nullif(r.gs_fee_pct, 0));
  update public.stack_items set status = 'invoiced' where stack_id = s.id and status = 'held';
  update public.stacks set status = 'invoiced', order_id = v_order, invoiced_at = now(), updated_at = now() where id = s.id;
  -- The buyer's email carries the seller's payment links (the order's 'confirmed' email).
  perform public._order_event(v_order, 'confirmed', 'buyer');
  return jsonb_build_object('ok', true, 'order_id', v_order, 'card_count', cardinality(v_ids), 'subtotal_cents', v_sub,
                            'shipping_cents', v_ship, 'payment_fee_cents', v_fee, 'total_cents', v_sub + v_ship,
                            'pay_by', v_pay_by, 'dropped', coalesce(to_jsonb(v_lost), '[]'::jsonb));
end $$;

-- ── 8. Lists ──────────────────────────────────────────────────────────────────
create or replace function public.my_stacks()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(public._stack_json(s, 'buyer') order by s.status = 'open' desc, s.created_at desc)
                     from public.stacks s
                    where s.buyer_id = v_uid and (s.status = 'open' or s.updated_at > now() - interval '30 days')), '[]'::jsonb);
end $$;

create or replace function public.dealer_stacks()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(public._stack_json(s, 'dealer')
                                    order by s.status = 'open' desc, s.invoice_requested_at is not null desc, s.created_at desc)
                     from public.stacks s
                    where s.dealer_id = v_uid and (s.status = 'open' or s.updated_at > now() - interval '7 days')), '[]'::jsonb);
end $$;

-- Public: is this card in a live sale, and is it taken? (The card page swaps Buy now / Hold for Take.)
create or replace function public.listing_take_state(p_ids uuid[])
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_uid uuid := auth.uid();
begin
  return coalesce((
    select jsonb_object_agg(i.id::text, jsonb_strip_nulls(jsonb_build_object(
             'event', jsonb_build_object('slug', e.slug, 'name', e.name, 'hashtags', to_jsonb(e.hashtags),
                                         'ends_at', e.ends_at, 'url', '/e/' || e.slug),
             'claim_word', coalesce((select r.claim_word from public.seller_house_rules r where r.seller_id = i.seller_id), 'take'),
             'taken', i.listing_status = 'reserved' or i.status = 'Sold',
             'mine', case when v_uid is not null and i.reserved_by = v_uid and i.listing_status = 'reserved' then true end,
             'stack_id', case when v_uid is not null and i.reserved_by = v_uid then
                           (select it.stack_id from public.stack_items it where it.listing_id = i.id and it.status = 'held'
                              and it.reservation_id = i.reservation_id limit 1) end)))
      from public.inventory i
      cross join lateral (select * from public._stack_live_event(i.id)) e
     where i.id = any((coalesce(p_ids, '{}'::uuid[]))[1:60]) and e.id is not null), '{}'::jsonb);
end $$;

-- ── 9. Orders carry the stack ─────────────────────────────────────────────────
create or replace function public._order_json(o public.orders, p_for text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'id', o.id, 'status', public._order_status(o),
    'end_reason', case when public._order_status(o) = 'expired' and o.status not in ('expired')
                       then case o.status when 'awaiting_confirmation' then 'not_confirmed' else 'not_paid' end
                       else o.end_reason end,
    'fulfillment', o.fulfillment, 'listing_ids', to_jsonb(o.listing_ids), 'card_count', cardinality(o.listing_ids),
    'subtotal_cents', o.subtotal_cents, 'shipping_cents', o.shipping_cents,
    'total_cents', o.subtotal_cents + coalesce(o.shipping_cents, 0) + o.buyer_fee_cents,
    'from_offer', o.offer_id is not null,
    'source', nullif(o.source, 'buy_now'), 'stack_id', o.stack_id, 'buyer_x_handle', o.buyer_x_handle,
    'payment_fee_cents', nullif(o.payment_fee_cents, 0), 'payment_fee_pct', o.payment_fee_pct,
    'event', case when o.stack_id is not null then
               (select jsonb_build_object('slug', e.slug, 'name', e.name, 'hashtags', to_jsonb(e.hashtags))
                  from public.stacks s join public.stack_events e on e.id = s.event_id where s.id = o.stack_id) end,
    'confirm_by', o.confirm_by, 'pay_by', o.pay_by,
    'created_at', o.created_at, 'confirmed_at', o.confirmed_at, 'paid_at', o.paid_at, 'shipped_at', o.shipped_at,
    'completed_at', o.completed_at, 'ended_at', o.ended_at, 'updated_at', o.updated_at,
    'carrier', o.carrier, 'tracking_number', o.tracking_number, 'payment_method', o.payment_method,
    'ship_to', o.ship_to,
    'pickup_code', case when p_for = 'buyer' then o.pickup_code end,
    'pickup_show', (select jsonb_strip_nulls(jsonb_build_object('id', s.id, 'name', s.name, 'date', s.date,
                              'city', s.city, 'state', s.state, 'venue', s.venue,
                              'table_number', (select ss.table_number from public.show_sellers ss
                                                where ss.show_id = s.id and ss.seller_id = o.dealer_id)))
                      from public.shows s where s.id = o.pickup_show_id),
    'buyer_name', o.buyer_name, 'buyer_note', o.buyer_note,
    'buyer_contact', case when p_for = 'dealer' then o.buyer_contact end))
$$;

-- ── 10. Sweep (service role; the 5-minute job, after expire_listing_reservations) ─
-- Takes whose reservation ended (sale over + grace, or sold at the table) come off their stack; empty stacks close.
create or replace function public.expire_stacks()
returns integer language plpgsql security definer set search_path = public as $$
declare it record; n integer := 0; s record;
begin
  if not public._listing_is_service() and current_user in ('anon','authenticated') then raise exception 'service_only'; end if;
  for it in select i.id, i.stack_id, i.listing_id, lr.status as res_status
              from public.stack_items i join public.listing_reservations lr on lr.id = i.reservation_id
             where i.status = 'held' and lr.status <> 'active'
             for update of i skip locked loop
    update public.stack_items set status = 'released',
           end_reason = case it.res_status when 'expired' then 'expired' else 'sold_elsewhere' end, ended_at = now()
     where id = it.id;
    if it.res_status <> 'expired' then perform public._stack_notice(it.stack_id, 'released', 'buyer', it.listing_id); end if;
    n := n + 1;
  end loop;
  for s in select st.id from public.stacks st where st.status = 'open'
              and not exists (select 1 from public.stack_items x where x.stack_id = st.id and x.status = 'held') loop
    update public.stacks set status = 'cancelled', updated_at = now() where id = s.id;
    perform public._stack_notice(s.id, 'ended', 'buyer');
  end loop;
  return n;
end $$;

-- ── 11. Emails ────────────────────────────────────────────────────────────────
create or replace function public.stack_notices_due(p_limit integer default 50, p_stack_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public._listing_is_service() and current_user in ('anon','authenticated') then raise exception 'service_only'; end if;
  return coalesce((
    select jsonb_agg(x) from (
      select public._stack_json(s, 'dealer') || jsonb_strip_nulls(jsonb_build_object(
               'notice_id', n.id, 'stack_id', s.id, 'kind', n.kind, 'to', n.to_whom,
               'email', case n.to_whom when 'dealer' then (select d.email from public.sellers d where d.id = s.dealer_id)
                                       else (select u.email from auth.users u where u.id = s.buyer_id) end,
               'card', (select jsonb_strip_nulls(jsonb_build_object('id', i.id, 'title', i.card_title, 'price_cents', i.price_cents,
                                'stock_code', to_jsonb(i)->>'stock_code'))
                          from public.inventory i where i.id = n.listing_id))) x
        from public.stack_notices n join public.stacks s on s.id = n.stack_id
       where n.sent_at is null and n.created_at > now() - interval '2 days'
         and (p_stack_id is null or s.id = p_stack_id)
       order by n.created_at
       limit greatest(1, least(coalesce(p_limit, 50), 200))) q), '[]'::jsonb);
end $$;

create or replace function public.stack_notice_sent(p_notice_id uuid) returns void
language sql security definer set search_path = public as $$
  update public.stack_notices set sent_at = now() where id = p_notice_id and sent_at is null $$;

create or replace function public.stack_party(p_stack_id uuid, p_user uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.stacks where id = p_stack_id and p_user in (buyer_id, dealer_id)) $$;

insert into public.marketplace_settings (key, value) values ('stack_pay_hours', '48'::jsonb) on conflict (key) do nothing;

-- ── Grants ────────────────────────────────────────────────────────────────────
revoke all on function public._stack_live_event(uuid) from public, anon, authenticated;
revoke all on function public._stack_shipping_cents(uuid, integer, integer) from public, anon, authenticated;
revoke all on function public._stack_notice(uuid, text, text, uuid) from public, anon, authenticated;
revoke all on function public._stack_json(public.stacks, text) from public, anon, authenticated;
revoke all on function public._stack_reservation_guard() from public, anon, authenticated;
revoke all on function public.expire_stacks() from public, anon, authenticated;
revoke all on function public.stack_notices_due(integer, uuid) from public, anon, authenticated;
revoke all on function public.stack_notice_sent(uuid) from public, anon, authenticated;
revoke all on function public.stack_party(uuid, uuid) from public, anon, authenticated;
revoke all on function public.take_listing(uuid, text, text, text) from public, anon;
revoke all on function public.release_stack_item(uuid) from public, anon;
revoke all on function public.request_stack_invoice(uuid, jsonb) from public, anon;
revoke all on function public.send_stack_invoice(uuid, integer) from public, anon;
revoke all on function public.my_stacks() from public, anon;
revoke all on function public.dealer_stacks() from public, anon;
grant execute on function public.take_listing(uuid, text, text, text) to authenticated;
grant execute on function public.release_stack_item(uuid) to authenticated;
grant execute on function public.request_stack_invoice(uuid, jsonb) to authenticated;
grant execute on function public.send_stack_invoice(uuid, integer) to authenticated;
grant execute on function public.my_stacks() to authenticated;
grant execute on function public.dealer_stacks() to authenticated;
grant execute on function public.listing_take_state(uuid[]) to anon, authenticated;
grant execute on function public.expire_stacks() to service_role;
grant execute on function public.stack_notices_due(integer, uuid) to service_role;
grant execute on function public.stack_notice_sent(uuid) to service_role;
grant execute on function public.stack_party(uuid, uuid) to service_role;

commit;

-- Check: should return 9.
-- select count(*) from pg_proc where proname in ('take_listing','release_stack_item','request_stack_invoice',
--   'send_stack_invoice','my_stacks','dealer_stacks','listing_take_state','expire_stacks','stack_notices_due');
