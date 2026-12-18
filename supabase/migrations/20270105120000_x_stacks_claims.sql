-- X stack sales: "Claimed on X" (see CLAUDE.md "Claimed on X" under "X stack sales"). Built before the pilot so a card a
-- buyer claims in an X reply can't also get a Take on CardShow, and so the seller can invoice that buyer through
-- CardShow like any Take. Run after 20270104120000_x_stacks_sync.sql. Re-runnable.
--
-- 1. stack_claim_on_x(listing_ids, x_handle) (seller): the seller's own cards in a live sale go into a stack for that
--    X handle, held exactly like a Take (first one wins: a card already taken or claimed is skipped and says by whom).
--    - When a seller with a verified, connected X account has that handle, the stack is theirs straight away.
--    - Otherwise the stack waits for its buyer: it has no account yet (stacks.buyer_id null) and a claim link
--      (/k/<code>) the seller sends on X. Claims for the same handle in the same sale go into the same stack.
--    stack_items.source says 'take' or 'x_claim' (the pilot counts both).
-- 2. stack_claim_preview(code) (anyone with the link) and stack_claim_attach(code, name, contact) (signed in): the buyer
--    sees the cards and adds the stack to their account. If they already have a stack from that seller in that sale
--    (they tapped Take too), the claimed cards join it.
-- 3. Until the buyer adds it: no buyer emails (_stack_notice skips them), and the seller can't send the invoice
--    (send_stack_invoice → buyer_not_linked). Let it go works as for any take. The hold ends with the sale's grace hours.
-- 4. Safety fixes for stacks with no buyer: release_stack_item and request_stack_invoice compare ids null-safely.
-- 5. dealer_stacks() adds buyer_linked, claim_url and how many cards came from X claims; the host view counts
--    unlinked buyers by handle and adds takes vs X claims.
-- Nothing here posts to X.

begin;

-- ── 1. Columns ───────────────────────────────────────────────────────────────
alter table public.listing_reservations alter column buyer_id drop not null;
alter table public.listing_reservations drop constraint if exists listing_reservations_reason_check;
alter table public.listing_reservations add constraint listing_reservations_reason_check
  check (reason in ('buy_now','offer_accepted','local_pickup','lot','wholesale','checkout','hold','take','stack','x_claim'));

alter table public.stacks alter column buyer_id drop not null;
alter table public.stacks add column if not exists claim_code text;
alter table public.stacks add column if not exists claimed_at timestamptz;
create unique index if not exists stacks_claim_code on public.stacks (claim_code) where claim_code is not null;
create unique index if not exists stacks_one_open_unlinked on public.stacks (event_id, dealer_id, lower(buyer_x_handle))
  where status = 'open' and buyer_id is null;
-- The buyer must not read the claim code through the table (only the seller sees it, via dealer_stacks()).
revoke select on public.stacks from authenticated;
grant select (id, event_id, dealer_id, buyer_id, buyer_name, buyer_contact, buyer_x_handle, ship_to, status, order_id,
              invoice_requested_at, invoiced_at, created_at, updated_at, claimed_at) on public.stacks to authenticated;

alter table public.stack_items add column if not exists source text not null default 'take';
alter table public.stack_items drop constraint if exists stack_items_source_check;
alter table public.stack_items add constraint stack_items_source_check check (source in ('take','x_claim'));

-- ── 2. Helpers ───────────────────────────────────────────────────────────────
-- No buyer emails for a stack whose buyer hasn't added it to an account yet.
create or replace function public._stack_notice(p_stack uuid, p_kind text, p_to text, p_listing uuid default null) returns void
language sql security definer set search_path = public as $$
  insert into public.stack_notices (stack_id, kind, to_whom, listing_id)
  select p_stack, p_kind, p_to, p_listing
   where p_to <> 'buyer' or exists (select 1 from public.stacks s where s.id = p_stack and s.buyer_id is not null)
  on conflict do nothing $$;

-- The take confirmation email is for Takes; the seller tells an X claimer on X.
create or replace function public._stack_item_notice() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(new.source, 'take') = 'take' then
    perform public._stack_notice(new.stack_id, 'take_confirmed', 'buyer', new.listing_id);
  end if;
  return new;
end $$;

create or replace function public._stack_claim_code() returns text
language plpgsql volatile set search_path = public as $$
declare
  v_abc constant text := 'abcdefghjkmnpqrstuvwxyz23456789';
  v_bytes bytea := decode(md5(gen_random_uuid()::text || clock_timestamp()::text || random()::text), 'hex');
  v_code text := ''; i int;
begin
  for i in 0..15 loop v_code := v_code || substr(v_abc, 1 + (get_byte(v_bytes, i) % length(v_abc)), 1); end loop;
  return v_code;
end $$;

-- ── 3. Seller: record X claims ───────────────────────────────────────────────
-- Returns { ok, stack_id, buyer_linked, claim_url?, claimed: [ids], skipped: [{ id, error, by? }], stack } or
-- { error: not_signed_in | not_a_seller | bad_x_handle | no_cards | too_many | own_handle | different_sales |
--   nothing_claimed (+ skipped) }.
create or replace function public.stack_claim_on_x(p_listing_ids uuid[], p_x_handle text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_x text := public._stack_x_handle(p_x_handle);
  v_ids uuid[];
  v_buyer uuid;
  v_event uuid;
  e public.stack_events;
  c record;
  v_stack public.stacks;
  v_exp timestamptz;
  v_res uuid;
  v_claimed uuid[] := '{}';
  v_skipped jsonb := '[]'::jsonb;
  v_by text;
  v_id uuid;
begin
  if v_uid is null then return jsonb_build_object('error', 'not_signed_in'); end if;
  if not exists (select 1 from public.sellers where id = v_uid) then return jsonb_build_object('error', 'not_a_seller'); end if;
  if v_x is null then return jsonb_build_object('error', 'bad_x_handle'); end if;
  select array_agg(distinct x) into v_ids from unnest(coalesce(p_listing_ids, '{}'::uuid[])) x where x is not null;
  if v_ids is null then return jsonb_build_object('error', 'no_cards'); end if;
  if cardinality(v_ids) > 20 then return jsonb_build_object('error', 'too_many', 'limit', 20); end if;
  if exists (select 1 from public.dealer_social_accounts a where a.seller_id = v_uid and a.platform = 'x'
               and a.revoked_at is null and lower(a.username) = lower(v_x)) then
    return jsonb_build_object('error', 'own_handle');
  end if;

  -- A seller on CardShow with that verified X handle gets the stack in their account straight away.
  select a.seller_id into v_buyer from public.dealer_social_accounts a
   where a.platform = 'x' and a.verified_at is not null and a.revoked_at is null and lower(a.username) = lower(v_x)
   order by a.verified_at desc limit 1;

  for v_id in select x from unnest(v_ids) x order by x loop
    select * into c from public.inventory where id = v_id for update;
    if c.id is null or c.seller_id <> v_uid then
      v_skipped := v_skipped || jsonb_build_object('id', v_id, 'error', 'not_found'); continue;
    end if;
    e := public._stack_live_event(c.id);
    if e.id is null then v_skipped := v_skipped || jsonb_build_object('id', v_id, 'error', 'not_in_live_sale'); continue; end if;
    if v_event is null then v_event := e.id;
    elsif v_event <> e.id then v_skipped := v_skipped || jsonb_build_object('id', v_id, 'error', 'different_sales'); continue;
    end if;
    if c.status <> 'Sold' and c.listing_status = 'reserved' then
      select coalesce(nullif(s.buyer_x_handle, ''), s.buyer_name) into v_by
        from public.stack_items it join public.stacks s on s.id = it.stack_id
       where it.listing_id = c.id and it.status in ('held','invoiced') and it.reservation_id = c.reservation_id limit 1;
      v_skipped := v_skipped || jsonb_strip_nulls(jsonb_build_object('id', v_id, 'error', 'taken', 'by', v_by)); continue;
    end if;
    if c.status = 'Sold' or c.listing_status <> 'active' or coalesce(to_jsonb(c)->>'trust_flag', '') in ('flagged','disputed') then
      v_skipped := v_skipped || jsonb_build_object('id', v_id, 'error', 'unavailable'); continue;
    end if;
    if coalesce(c.price_cents, 0) <= 0 then v_skipped := v_skipped || jsonb_build_object('id', v_id, 'error', 'no_price'); continue; end if;

    if v_stack.id is null then
      perform pg_advisory_xact_lock(hashtext('stack_claim:' || e.id::text || ':' || v_uid::text || ':' || lower(v_x)));
      if v_buyer is not null then
        select * into v_stack from public.stacks
         where event_id = e.id and dealer_id = v_uid and buyer_id = v_buyer and status = 'open';
      else
        select * into v_stack from public.stacks
         where event_id = e.id and dealer_id = v_uid and buyer_id is null and lower(buyer_x_handle) = lower(v_x) and status = 'open';
      end if;
      if v_stack.id is null then
        insert into public.stacks (event_id, dealer_id, buyer_id, buyer_name, buyer_contact, buyer_x_handle, claim_code, claimed_at)
        values (e.id, v_uid, v_buyer,
                coalesce((select coalesce(nullif(d.display_name, ''), d.handle) from public.sellers d where d.id = v_buyer), '@' || v_x),
                '@' || v_x || ' on X', v_x,
                case when v_buyer is null then public._stack_claim_code() end,
                case when v_buyer is not null then now() end)
        returning * into v_stack;
      elsif v_stack.buyer_x_handle is null then
        update public.stacks set buyer_x_handle = v_x, updated_at = now() where id = v_stack.id returning * into v_stack;
      end if;
      v_exp := e.ends_at + make_interval(hours => e.grace_hours);
    end if;

    insert into public.listing_reservations (buyer_id, dealer_id, listing_ids, reason, expires_at, actor_type, actor_id,
                                             buyer_name, buyer_contact, agreed_cents, placed_notice_at)
    values (v_stack.buyer_id, v_uid, array[c.id], 'x_claim', v_exp, 'dealer', v_uid::text,
            v_stack.buyer_name, v_stack.buyer_contact, c.price_cents, now())
    returning id into v_res;
    perform set_config('cardshow.listing_fn', 'on', true);
    update public.inventory set listing_status = 'reserved', reserved_until = v_exp, reserved_by = v_stack.buyer_id, reservation_id = v_res
     where id = c.id;
    perform set_config('cardshow.listing_fn', 'off', true);
    perform public._listing_log(array[c.id], v_uid, 'reserved', 'active', 'reserved', v_res, 'dealer', v_uid::text,
                                jsonb_build_object('reason', 'x_claim', 'event_id', e.id, 'stack_id', v_stack.id, 'x_handle', v_x));
    perform public._offer_close_cards(array[c.id], null, 'taken', v_uid);
    insert into public.stack_items (stack_id, listing_id, reservation_id, price_cents, source)
    values (v_stack.id, c.id, v_res, c.price_cents, 'x_claim');
    v_claimed := array_append(v_claimed, c.id);
  end loop;

  if cardinality(v_claimed) = 0 then
    return jsonb_build_object('error', 'nothing_claimed', 'skipped', v_skipped);
  end if;
  update public.stacks set updated_at = now() where id = v_stack.id returning * into v_stack;
  return jsonb_strip_nulls(jsonb_build_object('ok', true, 'stack_id', v_stack.id, 'buyer_linked', v_stack.buyer_id is not null,
           'claim_url', case when v_stack.buyer_id is null then '/k/' || v_stack.claim_code end,
           'x_handle', v_x, 'claimed', to_jsonb(v_claimed), 'skipped', v_skipped,
           'stack', public._stack_json(v_stack, 'dealer')));
end $$;

-- ── 4. Buyer: the claim link ─────────────────────────────────────────────────
-- Anyone with the link sees what the seller recorded. { stack } or { error: not_found | already_linked (+ yours) | closed }.
create or replace function public.stack_claim_preview(p_code text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); s public.stacks; v_code text := lower(btrim(coalesce(p_code, '')));
begin
  if v_code !~ '^[a-z0-9]{8,32}$' then return jsonb_build_object('error', 'not_found'); end if;
  select * into s from public.stacks where claim_code = v_code;
  if s.id is null then return jsonb_build_object('error', 'not_found'); end if;
  if s.buyer_id is not null then
    return jsonb_strip_nulls(jsonb_build_object('error', 'already_linked', 'yours', case when s.buyer_id = v_uid then true end));
  end if;
  if s.status <> 'open' then return jsonb_build_object('error', 'closed'); end if;
  return jsonb_build_object('stack', public._stack_json(s, 'buyer') - 'buyer_name',
                            'own', v_uid is not null and v_uid = s.dealer_id);
end $$;

-- Signed in: the stack becomes the buyer's. { ok, stack_id, merged, stack } or
-- { error: not_signed_in | not_found | already_linked | closed | own_stack | missing_name | missing_contact }.
create or replace function public.stack_claim_attach(p_code text, p_name text, p_contact text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_code text := lower(btrim(coalesce(p_code, '')));
  v_name text := left(btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g')), 60);
  v_contact text := left(btrim(regexp_replace(coalesce(p_contact, ''), '\s+', ' ', 'g')), 120);
  s public.stacks;
  t public.stacks;
  v_res uuid[];
begin
  if v_uid is null then return jsonb_build_object('error', 'not_signed_in'); end if;
  if v_code !~ '^[a-z0-9]{8,32}$' then return jsonb_build_object('error', 'not_found'); end if;
  select * into s from public.stacks where claim_code = v_code for update;
  if s.id is null then return jsonb_build_object('error', 'not_found'); end if;
  if s.buyer_id is not null then return jsonb_build_object('error', 'already_linked'); end if;
  if s.status <> 'open' then return jsonb_build_object('error', 'closed'); end if;
  if s.dealer_id = v_uid then return jsonb_build_object('error', 'own_stack'); end if;
  if length(v_name) < 1 then return jsonb_build_object('error', 'missing_name'); end if;
  if length(v_contact) < 3 then return jsonb_build_object('error', 'missing_contact'); end if;

  select array_agg(reservation_id) into v_res from public.stack_items
   where stack_id = s.id and status = 'held' and reservation_id is not null;
  update public.listing_reservations set buyer_id = v_uid, buyer_name = v_name, buyer_contact = v_contact
   where id = any(coalesce(v_res, '{}')) and status = 'active';
  perform set_config('cardshow.listing_fn', 'on', true);
  update public.inventory set reserved_by = v_uid where reservation_id = any(coalesce(v_res, '{}')) and listing_status = 'reserved';
  perform set_config('cardshow.listing_fn', 'off', true);

  -- They already have a stack from this seller in this sale (they tapped Take too): the claimed cards join it.
  select * into t from public.stacks
   where event_id = s.event_id and dealer_id = s.dealer_id and buyer_id = v_uid and status = 'open' for update;
  if t.id is not null then
    update public.stack_items set stack_id = t.id where stack_id = s.id;
    update public.stacks set status = 'cancelled', claim_code = null, claimed_at = now(), updated_at = now() where id = s.id;
    update public.stacks set buyer_x_handle = coalesce(buyer_x_handle, s.buyer_x_handle), updated_at = now()
     where id = t.id returning * into t;
    return jsonb_build_object('ok', true, 'stack_id', t.id, 'merged', true, 'stack', public._stack_json(t, 'buyer'));
  end if;
  update public.stacks set buyer_id = v_uid, buyer_name = v_name, buyer_contact = v_contact,
         claim_code = null, claimed_at = now(), updated_at = now()
   where id = s.id returning * into s;
  return jsonb_build_object('ok', true, 'stack_id', s.id, 'merged', false, 'stack', public._stack_json(s, 'buyer'));
end $$;

-- ── 5. Seller: the stack list adds the claim link and the X-claim count ───────
create or replace function public.dealer_stacks()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(public._stack_json(s, 'dealer') || jsonb_strip_nulls(jsonb_build_object(
                                      'buyer_linked', s.buyer_id is not null,
                                      'claim_url', case when s.buyer_id is null and s.claim_code is not null then '/k/' || s.claim_code end,
                                      'x_claims', (select count(*) from public.stack_items it
                                                    where it.stack_id = s.id and it.source = 'x_claim' and it.status in ('held','invoiced'))))
                                    order by s.status = 'open' desc, s.invoice_requested_at is not null desc, s.created_at desc)
                     from public.stacks s
                    where s.dealer_id = v_uid and (s.status = 'open' or s.updated_at > now() - interval '7 days')), '[]'::jsonb);
end $$;

-- ── 6. Null-safe checks for stacks with no buyer yet (bodies otherwise as in 20261231120000) ─
create or replace function public.release_stack_item(p_item_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); it public.stack_items; s public.stacks; v_by text;
begin
  if v_uid is null then return jsonb_build_object('error', 'not_signed_in'); end if;
  select * into it from public.stack_items where id = p_item_id for update;
  if it.id is null then return jsonb_build_object('error', 'not_found'); end if;
  select * into s from public.stacks where id = it.stack_id for update;
  if s.id is null or (v_uid is distinct from s.buyer_id and v_uid is distinct from s.dealer_id) then return jsonb_build_object('error', 'not_found'); end if;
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

create or replace function public.request_stack_invoice(p_stack_id uuid, p_ship_to jsonb default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); s public.stacks; v_ship jsonb;
begin
  if v_uid is null then return jsonb_build_object('error', 'not_signed_in'); end if;
  select * into s from public.stacks where id = p_stack_id for update;
  if s.id is null or s.buyer_id is distinct from v_uid then return jsonb_build_object('error', 'not_found'); end if;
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

-- ── 7. No invoice until the buyer has added the stack to an account (otherwise as in 20261231120000) ─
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
  if s.buyer_id is null then
    return jsonb_build_object('error', 'buyer_not_linked', 'claim_url', '/k/' || s.claim_code);
  end if;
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

-- ── 8. Host view: unlinked buyers counted by X handle; takes vs X claims (otherwise as in 20270103120000) ─
create or replace function public.stack_event_host_report(p_slug text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); e public.stack_events;
begin
  if v_uid is null then return jsonb_build_object('error', 'not_signed_in'); end if;
  select * into e from public.stack_events where slug = lower(btrim(coalesce(p_slug, '')));
  if e.id is null then return jsonb_build_object('error', 'not_found'); end if;
  if not (public._xs_is_platform_admin() or e.host_seller_id = v_uid) then return jsonb_build_object('error', 'not_allowed'); end if;
  return jsonb_build_object(
    'event', jsonb_build_object('slug', e.slug, 'name', e.name, 'hashtags', to_jsonb(e.hashtags),
                                'starts_at', e.starts_at, 'ends_at', e.ends_at),
    'buyers', coalesce((
      select jsonb_agg(b order by (b->>'paid_cents')::int desc, b->>'name')
        from (select jsonb_strip_nulls(jsonb_build_object(
                       'name', (array_agg(s.buyer_name order by s.created_at desc))[1],
                       'x_handle', (array_agg(s.buyer_x_handle order by s.created_at desc) filter (where s.buyer_x_handle is not null))[1],
                       'paid_cents', coalesce(sum(o.subtotal_cents) filter (where o.status in ('paid','shipped','completed')), 0),
                       'paid_stacks', count(*) filter (where o.status in ('paid','shipped','completed')),
                       'cards', coalesce(sum(cardinality(o.listing_ids)) filter (where o.status in ('paid','shipped','completed')), 0),
                       'open_stacks', count(*) filter (where s.status = 'open' or public._order_status(o) = 'awaiting_payment'))) b
                from public.stacks s left join public.orders o on o.id = s.order_id
               where s.event_id = e.id and exists (select 1 from public.stack_items it where it.stack_id = s.id)
               group by coalesce(s.buyer_id::text, 'x:' || lower(coalesce(s.buyer_x_handle, s.id::text)))) q), '[]'::jsonb),
    'sellers', coalesce((
      select jsonb_agg(x order by (x->>'paid_cents')::int desc, x->>'handle')
        from (select jsonb_build_object('handle', d.handle, 'display_name', coalesce(nullif(d.display_name, ''), d.handle),
                       'takes', (select count(*) from public.stack_items it join public.stacks s on s.id = it.stack_id
                                  where s.event_id = e.id and s.dealer_id = d.id and it.status in ('held','invoiced')),
                       'stacks', (select count(*) from public.stacks s where s.event_id = e.id and s.dealer_id = d.id and s.status <> 'cancelled'),
                       'paid_stacks', (select count(*) from public.stacks s join public.orders o on o.id = s.order_id
                                        where s.event_id = e.id and s.dealer_id = d.id and o.status in ('paid','shipped','completed')),
                       'paid_cents', (select coalesce(sum(o.subtotal_cents), 0) from public.stacks s join public.orders o on o.id = s.order_id
                                       where s.event_id = e.id and s.dealer_id = d.id and o.status in ('paid','shipped','completed')),
                       'shipped', (select count(*) from public.stacks s join public.orders o on o.id = s.order_id
                                    where s.event_id = e.id and s.dealer_id = d.id and o.status in ('shipped','completed'))) x
                from public.stack_event_sellers ss join public.sellers d on d.id = ss.seller_id
               where ss.event_id = e.id and (ss.status = 'joined' or exists (select 1 from public.stacks s where s.event_id = e.id and s.dealer_id = d.id))) q2),
      '[]'::jsonb),
    'totals', (select jsonb_build_object(
                 'takes', (select count(*) from public.stack_items it join public.stacks s on s.id = it.stack_id
                            where s.event_id = e.id and it.status in ('held','invoiced')),
                 'paid_stacks', count(*) filter (where o.status in ('paid','shipped','completed')),
                 'paid_cents', coalesce(sum(o.subtotal_cents) filter (where o.status in ('paid','shipped','completed')), 0),
                 'buyers', count(distinct coalesce(s.buyer_id::text, 'x:' || lower(coalesce(s.buyer_x_handle, s.id::text)))),
                 'x_claims', (select count(*) from public.stack_items it join public.stacks s2 on s2.id = it.stack_id
                               where s2.event_id = e.id and it.source = 'x_claim' and it.status in ('held','invoiced')))
                 from public.stacks s left join public.orders o on o.id = s.order_id
                where s.event_id = e.id and exists (select 1 from public.stack_items it where it.stack_id = s.id)));
end $$;

-- ── Grants ────────────────────────────────────────────────────────────────────
revoke all on function public._stack_claim_code() from public, anon, authenticated;
revoke all on function public._stack_notice(uuid, text, text, uuid) from public, anon, authenticated;
revoke all on function public._stack_item_notice() from public, anon, authenticated;
revoke all on function public.stack_claim_on_x(uuid[], text) from public, anon;
revoke all on function public.stack_claim_attach(text, text, text) from public, anon;
grant execute on function public.stack_claim_on_x(uuid[], text) to authenticated;
grant execute on function public.stack_claim_attach(text, text, text) to authenticated;
grant execute on function public.stack_claim_preview(text) to anon, authenticated;

commit;

-- Check: should return 4.
-- select count(*) from pg_proc where proname in ('stack_claim_on_x','stack_claim_preview','stack_claim_attach','_stack_claim_code');
