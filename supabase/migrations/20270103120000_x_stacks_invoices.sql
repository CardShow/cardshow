-- X stack sales Phase 5: paying, shipping and the seller's record. Run after 20270102120000_x_stacks_listing.sql.
-- Re-runnable. Check query at the bottom returns 6.
--
-- Built on step 2 (20261231120000_x_stacks_take.sql: Take, Stacks, invoice → order). Adds:
-- * The buyer says how they paid ("I paid": Friends & Family or Goods & Services, which adds the seller's fee) and the
--   seller is told; the seller still marks it paid (mark_order_paid), which sells the cards.
-- * An unpaid stack invoice is no longer cancelled automatically at its pay-by time. It reads "overdue" and the seller
--   can release the cards (dealer_cancel_order 'not_paid'); after stack_overdue_days (7) more it ends on its own.
-- * An optional envelope photo when shipping (seller's private folder in card-captures, shown only to that buyer
--   through a signed link from netlify/functions/order-ship-photo.js).
-- * The seller's record from their stacks ("Shipped with tracking: 24 of 24", "Usual time to ship: 2 days"), public
--   only after 5 shipped stacks.
-- * The host view: each buyer's paid total in a sale (for raffles the host runs) and each seller's takes and paid stacks.
-- * Emails: the buyer gets a take confirmation; take emails to both sides are batched per stack (netlify/lib/stack-notices.js
--   waits 10 minutes after the last take); the seller is told when the buyer says they paid.

begin;

-- ── 1. Columns and kinds ──────────────────────────────────────────────────────
alter table public.orders
  add column if not exists buyer_paid_at timestamptz,
  add column if not exists buyer_paid_how text,
  add column if not exists buyer_paid_method text,
  add column if not exists buyer_paid_cents integer,
  add column if not exists ship_photo_path text;
alter table public.orders drop constraint if exists orders_buyer_paid_how_check;
alter table public.orders add constraint orders_buyer_paid_how_check check (buyer_paid_how is null or buyer_paid_how in ('ff','gs'));

alter table public.order_events drop constraint if exists order_events_kind_check;
alter table public.order_events add constraint order_events_kind_check
  check (kind in ('new','confirmed','cancelled','expired','paid','shipped','buyer_paid'));

alter table public.stack_notices drop constraint if exists stack_notices_kind_check;
alter table public.stack_notices add constraint stack_notices_kind_check
  check (kind in ('take','take_confirmed','invoice_requested','released','ended'));

insert into public.marketplace_settings (key, value) values
  ('stack_overdue_days', '7'::jsonb), ('stack_record_min', '5'::jsonb)
on conflict (key) do nothing;

-- ── 2. Overdue stack invoices stay open for the seller to decide ─────────────
create or replace function public._order_stack_grace() returns interval
language sql stable security definer set search_path = public as $$
  select make_interval(days => public._order_setting('stack_overdue_days', 7)) $$;

create or replace function public._order_status(o public.orders) returns text
language sql stable security definer set search_path = public as $$
  select case
    when o.status = 'awaiting_confirmation' and o.confirm_by <= now() then 'expired'
    when o.status = 'awaiting_payment' and o.source = 'x_stack' and o.pay_by + public._order_stack_grace() <= now() then 'expired'
    when o.status = 'awaiting_payment' and o.source <> 'x_stack' and o.pay_by <= now() then 'expired'
    else o.status end $$;

create or replace function public.expire_orders()
returns integer language plpgsql security definer set search_path = public as $$
declare r record; n integer := 0;
begin
  if not public._listing_is_service() and current_user in ('anon','authenticated') then raise exception 'service_only'; end if;
  for r in select o.id from public.orders o join public.listing_reservations lr on lr.id = o.reservation_id
            where o.status in ('awaiting_confirmation','awaiting_payment') and lr.status <> 'active'
            for update of o skip locked loop
    update public.orders set status = 'cancelled', end_reason = 'sold_elsewhere', ended_at = now(), updated_at = now() where id = r.id;
    perform public._order_event(r.id, 'cancelled', 'buyer');
    n := n + 1;
  end loop;
  for r in select id, status from public.orders
            where (status = 'awaiting_confirmation' and confirm_by <= now())
               or (status = 'awaiting_payment' and source <> 'x_stack' and pay_by <= now())
               or (status = 'awaiting_payment' and source = 'x_stack' and pay_by + public._order_stack_grace() <= now())
            for update skip locked loop
    perform public._order_end(r.id, 'expired', case r.status when 'awaiting_confirmation' then 'not_confirmed' else 'not_paid' end, 'active');
    perform public._order_event(r.id, 'expired', 'buyer');
    perform public._order_event(r.id, 'expired', 'dealer');
    n := n + 1;
  end loop;
  update public.orders set status = 'completed', completed_at = now(), updated_at = now(), end_reason = 'auto_completed'
   where status = 'shipped'
     and shipped_at <= now() - make_interval(days => public._order_setting('order_auto_complete_days', 14));
  return n;
end $$;

-- The stack's reservation must outlast the overdue period, or the 5-minute sweep would free the cards first.
create or replace function public._stack_res_extend() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.reason = 'stack' then
    new.expires_at := new.expires_at + public._order_stack_grace();
  end if;
  return new;
end $$;
drop trigger if exists listing_reservations_stack_extend on public.listing_reservations;
create trigger listing_reservations_stack_extend before insert on public.listing_reservations
  for each row execute function public._stack_res_extend();
-- Stack invoices already out.
update public.listing_reservations lr set expires_at = o.pay_by + interval '1 day' + public._order_stack_grace()
  from public.orders o
 where o.reservation_id = lr.id and o.source = 'x_stack' and o.status = 'awaiting_payment' and lr.status = 'active'
   and lr.expires_at < o.pay_by + interval '1 day' + public._order_stack_grace();

-- ── 3. What the parties see ───────────────────────────────────────────────────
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
    'overdue', case when public._order_status(o) = 'awaiting_payment' and o.pay_by <= now() then true end,
    'buyer_paid_at', o.buyer_paid_at, 'buyer_paid_how', o.buyer_paid_how, 'buyer_paid_method', o.buyer_paid_method,
    'buyer_paid_cents', o.buyer_paid_cents,
    'has_ship_photo', case when o.ship_photo_path is not null then true end,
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

-- Stage of a stack: open → invoiced → paid → shipped → delivered (or cancelled).
create or replace function public._stack_stage(s public.stacks) returns text
language sql stable security definer set search_path = public as $$
  select case
    when s.status = 'open' then 'open'
    when s.status = 'cancelled' then 'cancelled'
    else coalesce((select case public._order_status(o)
                            when 'awaiting_payment' then 'invoiced' when 'paid' then 'paid' when 'shipped' then 'shipped'
                            when 'completed' then 'delivered' else 'cancelled' end
                     from public.orders o where o.id = s.order_id), 'cancelled') end $$;

create or replace function public._stack_json(s public.stacks, p_for text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'id', s.id, 'status', s.status, 'stage', public._stack_stage(s), 'created_at', s.created_at,
    'invoice_requested_at', s.invoice_requested_at, 'invoiced_at', s.invoiced_at, 'order_id', s.order_id,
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
    'order', (select jsonb_strip_nulls(jsonb_build_object('status', public._order_status(o), 'total_cents',
                       o.subtotal_cents + coalesce(o.shipping_cents, 0) + o.buyer_fee_cents, 'pay_by', o.pay_by,
                       'shipping_cents', o.shipping_cents, 'payment_fee_cents', nullif(o.payment_fee_cents, 0),
                       'payment_fee_pct', o.payment_fee_pct,
                       'overdue', case when public._order_status(o) = 'awaiting_payment' and o.pay_by <= now() then true end,
                       'buyer_paid_at', o.buyer_paid_at, 'buyer_paid_how', o.buyer_paid_how,
                       'buyer_paid_method', o.buyer_paid_method, 'buyer_paid_cents', o.buyer_paid_cents,
                       'paid_at', o.paid_at, 'shipped_at', o.shipped_at, 'completed_at', o.completed_at,
                       'carrier', o.carrier, 'tracking_number', o.tracking_number,
                       'has_ship_photo', case when o.ship_photo_path is not null then true end,
                       'end_reason', o.end_reason))
                from public.orders o where o.id = s.order_id)))
$$;

-- ── 4. Buyer: "I paid" ────────────────────────────────────────────────────────
-- p_how: 'ff' (Friends & Family, the total) or 'gs' (Goods & Services, total + the seller's fee). p_method: which app
-- (PayPal, Venmo, …). The seller is emailed and still marks it paid. Returns { ok, amount_cents } or { error }.
create or replace function public.order_buyer_paid(p_order_id uuid, p_how text, p_method text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); o public.orders; v_amt integer; v_first boolean;
begin
  if v_uid is null then return jsonb_build_object('error', 'not_signed_in'); end if;
  if p_how not in ('ff','gs') then return jsonb_build_object('error', 'bad_how'); end if;
  select * into o from public.orders where id = p_order_id for update;
  if o.id is null or o.buyer_id <> v_uid then return jsonb_build_object('error', 'not_found'); end if;
  if public._order_status(o) <> 'awaiting_payment' then return jsonb_build_object('error', 'not_open', 'status', public._order_status(o)); end if;
  v_amt := o.subtotal_cents + coalesce(o.shipping_cents, 0) + o.buyer_fee_cents
           + case when p_how = 'gs' then coalesce(o.payment_fee_cents, 0) else 0 end;
  v_first := o.buyer_paid_at is null;
  update public.orders set buyer_paid_at = coalesce(buyer_paid_at, now()), buyer_paid_how = p_how,
         buyer_paid_method = nullif(left(btrim(coalesce(p_method, '')), 30), ''), buyer_paid_cents = v_amt, updated_at = now()
   where id = o.id;
  if v_first then perform public._order_event(o.id, 'buyer_paid', 'dealer'); end if;
  return jsonb_build_object('ok', true, 'amount_cents', v_amt, 'how', p_how);
end $$;

-- ── 5. Seller: envelope photo ─────────────────────────────────────────────────
-- p_path: card-captures/<seller id>/ship/<order id>/<file>.jpg|png|webp, already uploaded. Null removes it.
create or replace function public.set_order_ship_photo(p_order_id uuid, p_path text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); o public.orders; v_ok boolean;
begin
  if v_uid is null then return jsonb_build_object('error', 'not_signed_in'); end if;
  select * into o from public.orders where id = p_order_id for update;
  if o.id is null or o.dealer_id <> v_uid then return jsonb_build_object('error', 'not_found'); end if;
  if o.fulfillment <> 'ship' or o.status not in ('paid','shipped','completed') then
    return jsonb_build_object('error', 'not_paid', 'status', o.status);
  end if;
  if p_path is not null then
    if p_path !~ ('^' || v_uid::text || '/ship/' || o.id::text || '/[A-Za-z0-9_.-]{1,60}\.(jpg|jpeg|png|webp)$') then
      return jsonb_build_object('error', 'bad_path');
    end if;
    execute 'select exists (select 1 from storage.objects where bucket_id = ''card-captures'' and name = $1)' into v_ok using p_path;
    if not v_ok then return jsonb_build_object('error', 'photo_missing'); end if;
  end if;
  update public.orders set ship_photo_path = p_path, updated_at = now() where id = o.id;
  return jsonb_build_object('ok', true, 'has_ship_photo', p_path is not null);
end $$;

-- Service role (order-ship-photo.js): the photo path, only for that order's buyer or seller.
create or replace function public.order_ship_photo_service(p_order_id uuid, p_user uuid)
returns text language sql stable security definer set search_path = public as $$
  select ship_photo_path from public.orders where id = p_order_id and p_user in (buyer_id, dealer_id) $$;

-- ── 6. The seller's record (public after stack_record_min shipped stacks) ─────
create or replace function public._xs_seller_record(p_seller uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  with s as (
    select o.tracking_number, extract(epoch from (o.shipped_at - coalesce(o.paid_at, o.confirmed_at))) / 86400.0 as days
      from public.orders o
     where o.dealer_id = p_seller and o.source = 'x_stack' and o.status in ('shipped','completed') and o.shipped_at is not null)
  select case when count(*) >= public._order_setting('stack_record_min', 5) then jsonb_build_object(
           'shipped', count(*),
           'tracked', count(*) filter (where nullif(btrim(coalesce(tracking_number, '')), '') is not null),
           'usual_days', greatest(0, round((percentile_cont(0.5) within group (order by days))::numeric))::int)
         end
    from s $$;

create or replace function public.get_seller_stack_records(p_handles text[])
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(d.handle, r), '{}'::jsonb)
    from public.sellers d
    cross join lateral (select public._xs_seller_record(d.id) r) x
   where d.handle = any((coalesce(p_handles, '{}'::text[]))[1:60]) and r is not null $$;

-- ── 7. Host view ──────────────────────────────────────────────────────────────
-- Platform owner or the sale's host. Buyers by name and X handle only (never contact or email); paid = marked paid
-- by the seller. Returns { event, buyers: [...], sellers: [...], totals } or { error: not_found | not_allowed }.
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
               where s.event_id = e.id
               group by s.buyer_id) q), '[]'::jsonb),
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
                 'buyers', count(distinct s.buyer_id))
                 from public.stacks s left join public.orders o on o.id = s.order_id where s.event_id = e.id));
end $$;

-- ── 8. Take confirmation to the buyer (batched with any more takes by the email job) ─
create or replace function public._stack_item_notice() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform public._stack_notice(new.stack_id, 'take_confirmed', 'buyer', new.listing_id);
  return new;
end $$;
drop trigger if exists stack_items_take_notice on public.stack_items;
create trigger stack_items_take_notice after insert on public.stack_items
  for each row execute function public._stack_item_notice();

-- The email job needs each notice's time (to batch takes) and both sides' emails.
create or replace function public.stack_notices_due(p_limit integer default 50, p_stack_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public._listing_is_service() and current_user in ('anon','authenticated') then raise exception 'service_only'; end if;
  return coalesce((
    select jsonb_agg(x) from (
      select public._stack_json(s, 'dealer') || jsonb_strip_nulls(jsonb_build_object(
               'notice_id', n.id, 'stack_id', s.id, 'kind', n.kind, 'to', n.to_whom, 'notice_at', n.created_at,
               'email', case n.to_whom when 'dealer' then (select d.email from public.sellers d where d.id = s.dealer_id)
                                       else (select u.email from auth.users u where u.id = s.buyer_id) end,
               'card', (select jsonb_strip_nulls(jsonb_build_object('id', i.id, 'title', i.card_title, 'price_cents', i.price_cents,
                                'stock_code', to_jsonb(i)->>'stock_code'))
                          from public.inventory i where i.id = n.listing_id))) x
        from public.stack_notices n join public.stacks s on s.id = n.stack_id
       where n.sent_at is null and n.created_at > now() - interval '2 days'
         and (p_stack_id is null or s.id = p_stack_id)
       order by n.created_at
       limit greatest(1, least(coalesce(p_limit, 50), 300))) q), '[]'::jsonb);
end $$;

-- ── Grants ────────────────────────────────────────────────────────────────────
revoke all on function public._order_stack_grace() from public, anon, authenticated;
revoke all on function public._stack_res_extend() from public, anon, authenticated;
revoke all on function public._stack_stage(public.stacks) from public, anon, authenticated;
revoke all on function public._stack_json(public.stacks, text) from public, anon, authenticated;
revoke all on function public._order_json(public.orders, text) from public, anon, authenticated;
revoke all on function public._xs_seller_record(uuid) from public, anon, authenticated;
revoke all on function public._stack_item_notice() from public, anon, authenticated;
revoke all on function public.order_ship_photo_service(uuid, uuid) from public, anon, authenticated;
revoke all on function public.expire_orders() from public, anon, authenticated;
revoke all on function public.stack_notices_due(integer, uuid) from public, anon, authenticated;
revoke all on function public.order_buyer_paid(uuid, text, text) from public, anon;
revoke all on function public.set_order_ship_photo(uuid, text) from public, anon;
revoke all on function public.stack_event_host_report(text) from public, anon;
grant execute on function public.order_buyer_paid(uuid, text, text) to authenticated;
grant execute on function public.set_order_ship_photo(uuid, text) to authenticated;
grant execute on function public.stack_event_host_report(text) to authenticated;
grant execute on function public.get_seller_stack_records(text[]) to anon, authenticated;
grant execute on function public.order_ship_photo_service(uuid, uuid) to service_role;
grant execute on function public.expire_orders() to service_role;
grant execute on function public.stack_notices_due(integer, uuid) to service_role;

commit;

-- Check: should return 6.
-- select count(*) from pg_proc where proname in ('order_buyer_paid','set_order_ship_photo','order_ship_photo_service',
--   'get_seller_stack_records','stack_event_host_report','_stack_stage');
