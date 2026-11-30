-- Seller MCP server, Phase 4: trades, buys and Snap & Log captures. Run after
-- 20261216120000_mcp_seller_phase3b.sql and 20261217120000_snap_log.sql (it also needs the trades, Show Home,
-- show-log import and trade logging migrations those build on). Re-runnable.
-- Spec: "Seller MCP Phase 4: Trades, Buys and Snap & Log Captures" (2026-11-30). See CLAUDE.md "Phase 4" under
-- "Seller MCP server".
--
-- * New scope trades:write (log_trade).
-- * log_trade        → record_trade(), never the ledger. Finishing a Snap & Log capture uses the capture's id as the
--                      trade's id, so the app and an assistant can't both log it.
-- * list_captures / get_capture → the Needs details inbox. Card photos only; cash and payment-screen photos never.
-- * resolve_sale_capture → snap_resolve_sale() (new, also callable by the app): cards + prices for a Snap & Log sale.
-- * set_capture_type → set_snap_capture_type(), plus the sale's ledger row when a trade or buy becomes a sale.
-- * get_show_report  → dealer_show_report() / dealer_show_list().
-- * Changed: list_my_inventory (needs_details filter), get_my_card (trade in/out), update_card (clears "needs
--   details"), refusals name a traded-away card as already_traded.
-- Same preview + confirm tokens as Phases 2 and 3. No delete tools: trades are undone in the app (Show Home).

-- ── 1. The new scope ────────────────────────────────────────────────────────
create or replace function public._mcp_scopes_all() returns text[]
language sql immutable as $$ select array['inventory:read','inventory:write','sales:write','offers:write','trades:write'] $$;

-- ── 2. Shared helpers ───────────────────────────────────────────────────────
-- A traded-away card is refused as such, not as "sold".
create or replace function public._mcp_card_blocked(r jsonb, p_allow_sold boolean) returns jsonb
language sql stable as $$
  select case
    when r is null then jsonb_build_object('error', 'not_found', 'message', 'No card with that id in your inventory.')
    when not p_allow_sold and public._mcp_card_status(r) = 'sold' and r->>'payment_method' = 'Trade' then
      jsonb_build_object('error', 'already_traded', 'message', 'This card was already traded away.')
    when not p_allow_sold and public._mcp_card_status(r) = 'sold' then
      jsonb_build_object('error', 'sold', 'message', 'This card is already sold.')
    when public._mcp_card_status(r) = 'held' then
      jsonb_build_object('error', 'held', 'message', 'A buyer is holding this card (hold, accepted offer or order). Resolve it in the CardShow app first.')
    else null end
$$;

-- One of the dealer's unsold, available cards from {inventory_id} or {description} (stock code or words).
-- Returns {card} or an error ({error:'ambiguous', candidates} when the description matches several).
create or replace function public._mcp_pick_card(p_uid uuid, p_spec jsonb) returns jsonb
language plpgsql stable security invoker set search_path = public as $$
declare
  v_id uuid := public._mcp_uuid(p_spec->>'inventory_id');
  v_desc text := nullif(trim(coalesce(p_spec->>'description', '')), '');
  v_found jsonb;
begin
  if v_id is null then
    if v_desc is null then
      return jsonb_build_object('error', 'bad_input', 'message', 'Each card needs inventory_id or a description (e.g. "S12" or "Wemby PSA 10").');
    end if;
    v_found := public.mcp_my_inventory(jsonb_build_object('text', v_desc, 'status', 'available', 'limit', 10));
    if (v_found->>'total')::int = 0 then
      return jsonb_build_object('error', 'not_found', 'message', format('No unsold card in your inventory matches "%s".', v_desc));
    elsif (v_found->>'total')::int > 1 then
      return jsonb_build_object('error', 'ambiguous', 'description', v_desc,
        'message', format('More than one card matches "%s". Ask the dealer which one, then call again with its inventory_id.', v_desc),
        'candidates', (select jsonb_agg(jsonb_build_object('inventory_id', c->>'id', 'title', c->>'title', 'stock_code', c->>'stock_code',
                         'grade', concat_ws(' ', c->>'grader', c->>'grade'), 'price', c->>'price'))
                         from jsonb_array_elements(v_found->'results') c), 'total', (v_found->>'total')::int);
    end if;
    v_id := (v_found->'results'->0->>'id')::uuid;
  end if;
  if public._mcp_own_card(p_uid, v_id) is null then
    return jsonb_build_object('error', 'not_found', 'message', 'No card with that id in your inventory.');
  end if;
  return jsonb_build_object('card', public._mcp_own_card(p_uid, v_id), 'id', v_id);
end $$;

-- Cents in an argument: a whole number ≥ 0, or null when absent. Raises a readable bad_input otherwise.
create or replace function public._mcp_arg_cents(p jsonb, p_key text) returns bigint
language plpgsql immutable as $$
declare v numeric;
begin
  if p is null or not (p ? p_key) or jsonb_typeof(p->p_key) = 'null' then return null; end if;
  v := public._mcp_num(p->>p_key);
  if v is null or v <> trunc(v) or v < 0 or v > 100000000 then
    raise exception 'mcp:bad_input:% must be a whole number of cents, 0 or more (e.g. 2000 for $20.00)', p_key using errcode = '22023';
  end if;
  return v::bigint;
end $$;

-- The show a capture or trade happened at, and its time zone.
create or replace function public._mcp_show_tz(p_show text) returns text
language sql stable security invoker set search_path = public as $$
  select coalesce((select to_jsonb(s)->>'timezone' from public.shows s where s.id = p_show), 'America/Los_Angeles')
$$;

-- The one show the dealer joined that runs today (their time zone), else null.
create or replace function public._mcp_today_show(p_uid uuid) returns text
language sql stable security invoker set search_path = public as $$
  select case when count(*) = 1 then min(s.id) end
    from public.show_sellers ss join public.shows s on s.id = ss.show_id
   where ss.seller_id = p_uid
     and (now() at time zone coalesce(to_jsonb(s)->>'timezone', 'America/Los_Angeles'))::date
         between s.start_date and coalesce(s.end_date, s.start_date)
$$;

-- ── 3. Captures as returned to assistants ───────────────────────────────────
create or replace function public._mcp_capture_json(s public.snap_sales) returns jsonb
language sql stable security invoker set search_path = public as $$
  select jsonb_build_object(
    'capture_id', s.client_sale_id,
    'type', s.inferred_type, 'type_confirmed', s.type_confirmed,
    'status', case when s.voided_at is not null then 'undone'
                   when s.dealer_txn_id is not null then 'logged'
                   when s.capture_status = 'complete' then 'complete'
                   when s.capture_status = 'unresolved_lot' then 'kept_as_lot'
                   else 'needs_details' end,
    'show', (select jsonb_build_object('id', sh.id, 'name', sh.name, 'start_date', sh.start_date) from public.shows sh where sh.id = s.show_id),
    'captured_at', s.captured_at,
    'note', s.note,
    'total_cents', round(s.amount * 100)::bigint, 'total', public._mcp_dollars(round(s.amount * 100)),
    'payment_method', case when s.inferred_type = 'sale' then s.payment_method end,
    'cash_in_cents', round(s.cash_in * 100)::bigint, 'cash_out_cents', round(s.cash_out * 100)::bigint,
    'card_count_hint', s.item_count_hint, 'is_lot', s.is_lot,
    'photos', jsonb_build_object(
      'cards_out', (select count(*) from public.transaction_photos p where p.sale_key = s.client_sale_id and p.kind = 'cards_out'),
      'cards_in',  (select count(*) from public.transaction_photos p where p.sale_key = s.client_sale_id and p.kind = 'cards_in'),
      'payment_photo', exists (select 1 from public.transaction_photos p where p.sale_key = s.client_sale_id
                                 and p.kind in ('cash_in', 'cash_out', 'payment_screen'))),
    'cards_attached', (select count(*) from public.transaction_items ti where ti.sale_key = s.client_sale_id),
    'trade_id', s.dealer_txn_id)
$$;

-- Fingerprint of a capture: if it differs between preview and apply, the apply is refused.
create or replace function public._mcp_capture_state(p_id uuid) returns text
language sql stable security invoker set search_path = public as $$
  select md5(coalesce((select jsonb_build_object('t', inferred_type, 's', capture_status, 'v', voided_at, 'd', dealer_txn_id,
      'a', amount, 'ci', cash_in, 'co', cash_out, 'x', transaction_id, 'r', reversed_transaction_id,
      'n', (select count(*) from public.transaction_items ti where ti.sale_key = p_id))::text
    from public.snap_sales where client_sale_id = p_id), ''))
$$;

-- ── list_captures ───────────────────────────────────────────────────────────
create or replace function public.mcp_list_captures(p jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security invoker set search_path = public as $$
declare
  v_uid uuid := public._mcp_require('inventory:read');
  v_status text := lower(coalesce(nullif(p->>'status', ''), 'needs_details'));
  v_type text := lower(coalesce(nullif(p->>'type', ''), 'any'));
  v_show text := nullif(p->>'show_id', '');
  v_limit int := least(greatest(coalesce(public._mcp_num(p->>'limit')::int, 25), 1), 100);
  v_offset int := greatest(coalesce(public._mcp_num(p->>'offset')::int, 0), 0);
  v_since timestamptz; v_total int; v_rows jsonb; v_counts jsonb;
begin
  if v_status not in ('needs_details', 'all') then raise exception 'mcp:bad_input:status must be needs_details or all' using errcode = '22023'; end if;
  if v_type not in ('any', 'sale', 'buy', 'trade') then raise exception 'mcp:bad_input:type must be sale, buy, trade or any' using errcode = '22023'; end if;
  begin
    v_since := nullif(p->>'since', '')::timestamptz;
  exception when others then
    raise exception 'mcp:bad_input:since must be a date like 2026-11-07' using errcode = '22023';
  end;
  with f as (
    select s from public.snap_sales s
     where s.owner_id = v_uid and s.voided_at is null
       and (v_status = 'all' or (s.capture_status = 'needs_review' and s.dealer_txn_id is null))
       and (v_type = 'any' or s.inferred_type = v_type)
       and (v_show is null or s.show_id = v_show)
       and (v_since is null or s.captured_at >= v_since)
  )
  select (select count(*) from f),
         coalesce((select jsonb_agg(public._mcp_capture_json(x.s) order by (x.s).captured_at desc)
                     from (select s from f order by (s).captured_at desc limit v_limit offset v_offset) x), '[]'::jsonb)
    into v_total, v_rows;
  select jsonb_build_object(
      'sale',  count(*) filter (where inferred_type = 'sale'),
      'buy',   count(*) filter (where inferred_type = 'buy'),
      'trade', count(*) filter (where inferred_type = 'trade'))
    into v_counts
    from public.snap_sales
   where owner_id = v_uid and voided_at is null and capture_status = 'needs_review' and dealer_txn_id is null;
  return jsonb_build_object('total', v_total, 'offset', v_offset, 'limit', v_limit, 'needs_details', v_counts, 'results', v_rows);
end $$;

-- ── get_capture ─────────────────────────────────────────────────────────────
-- Card photos come back as storage paths (the server turns them into links valid 10 minutes). Cash and
-- payment-screen photos are never returned.
create or replace function public.mcp_get_capture(p_id uuid) returns jsonb
language plpgsql stable security invoker set search_path = public as $$
declare
  v_uid uuid := public._mcp_require('inventory:read');
  s public.snap_sales; v_out jsonb; v_trade jsonb;
begin
  select * into s from public.snap_sales where client_sale_id = p_id and owner_id = v_uid;
  if not found then return jsonb_build_object('error', 'not_found', 'message', 'No capture with that id.'); end if;
  v_out := public._mcp_capture_json(s);
  v_out := v_out || jsonb_build_object('cards', coalesce((select jsonb_agg(jsonb_build_object(
      'inventory_id', ti.inventory_id, 'title', ti.card_title, 'stock_code', ti.card_ref->>'stock_code',
      'price_cents', round(ti.price * 100)::bigint, 'price', public._mcp_dollars(round(ti.price * 100)),
      'price_is_estimate', ti.price_basis = 'allocated') order by ti.created_at)
    from public.transaction_items ti where ti.sale_key = p_id and ti.owner_id = v_uid), '[]'::jsonb));
  if s.dealer_txn_id is not null then
    select jsonb_build_object('trade_id', dt.id, 'type', dt.txn_type, 'occurred_at', dt.occurred_at,
             'cash_in_cents', round(dt.cash_in * 100)::bigint, 'cash_out_cents', round(dt.cash_out * 100)::bigint,
             'cards_out', coalesce((select jsonb_agg(jsonb_build_object('inventory_id', ti.inventory_id, 'title', ti.card_title,
                 'stock_code', ti.card_ref->>'stock_code', 'value_cents', round(ti.price * 100)::bigint) order by ti.created_at)
               from public.transaction_items ti where ti.dealer_txn_id = dt.id and ti.direction = 'out'), '[]'::jsonb),
             'cards_in', coalesce((select jsonb_agg(jsonb_build_object('inventory_id', ti.inventory_id, 'title', ti.card_title,
                 'stock_code', ti.card_ref->>'stock_code', 'value_cents', round(ti.price * 100)::bigint) order by ti.created_at)
               from public.transaction_items ti where ti.dealer_txn_id = dt.id and ti.direction = 'in'), '[]'::jsonb))
      into v_trade
      from public.dealer_transactions dt where dt.id = s.dealer_txn_id and dt.owner_id = v_uid;
    v_out := v_out || jsonb_build_object('trade', v_trade);
  end if;
  v_out := v_out || jsonb_build_object(
    'card_photos', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'kind', p.kind, 'path', p.storage_path) order by p.created_at)
      from public.transaction_photos p where p.sale_key = p_id and p.owner_id = v_uid and p.kind in ('cards_out', 'cards_in')), '[]'::jsonb),
    'suggestions', jsonb_build_object('available', false,
      'note', 'CardShow doesn''t read capture photos or notes yet. Ask the dealer which cards were in this deal.'));
  return v_out;
end $$;

-- ── 4. Finishing a Snap & Log sale (shared with the app) ────────────────────
-- p_items: [{inventory_id?, title, price (dollars), basis ('observed'|'allocated'), card_ref?}].
-- Linked inventory cards are marked Sold. No ledger row: the capture's own row already holds the total.
create or replace function public.snap_resolve_sale(p_client_sale_id uuid, p_items jsonb, p_keep_as_lot boolean default false)
returns jsonb language plpgsql security invoker set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  s public.snap_sales; it jsonb; c public.inventory; v_tz text; v_date text; v_time text;
  v_item uuid; v_cost numeric; v_n int := 0; v_sold int := 0; v_inv uuid;
begin
  if v_uid is null then return jsonb_build_object('error', 'not_signed_in'); end if;
  select * into s from public.snap_sales where client_sale_id = p_client_sale_id and owner_id = v_uid for update;
  if not found then return jsonb_build_object('error', 'not_found'); end if;
  if s.voided_at is not null then return jsonb_build_object('error', 'voided'); end if;
  if s.inferred_type <> 'sale' then return jsonb_build_object('error', 'not_a_sale'); end if;
  if s.capture_status <> 'needs_review' then return jsonb_build_object('error', 'resolved'); end if;
  if not coalesce(p_keep_as_lot, false) and jsonb_array_length(coalesce(p_items, '[]'::jsonb)) = 0 then
    return jsonb_build_object('error', 'no_cards');
  end if;
  for it in select x from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) x loop
    v_inv := nullif(it->>'inventory_id', '')::uuid;
    if v_inv is not null then
      select * into c from public.inventory where id = v_inv;
      if c.id is null or c.seller_id <> v_uid then return jsonb_build_object('error', 'not_your_card', 'card', v_inv); end if;
      if c.status = 'Sold' then return jsonb_build_object('error', 'already_sold', 'card', v_inv); end if;
    end if;
  end loop;

  v_tz := public._mcp_show_tz(s.show_id);
  v_date := to_char(s.captured_at at time zone v_tz, 'YYYY-MM-DD');
  v_time := trim(to_char(s.captured_at at time zone v_tz, 'FMHH12:MI AM'));
  delete from public.transaction_items where sale_key = p_client_sale_id and owner_id = v_uid;
  for it in select x from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) x loop
    v_inv := nullif(it->>'inventory_id', '')::uuid;
    insert into public.transaction_items (sale_key, transaction_id, owner_id, inventory_id, card_title, card_ref, price,
                                          price_basis, identification_status)
    values (p_client_sale_id, s.transaction_id, v_uid, v_inv, coalesce(nullif(trim(it->>'title'), ''), 'Card'),
            it->'card_ref', nullif(it->>'price', '')::numeric,
            case when it->>'basis' = 'observed' then 'observed' else 'allocated' end,
            case when v_inv is not null then 'confirmed' else 'manual' end)
    returning id into v_item;
    v_n := v_n + 1;
    if v_inv is not null then
      perform public._import_update_inventory(v_inv, jsonb_build_object(
        'status', 'Sold', 'sold_price', nullif(it->>'price', '')::numeric, 'payment_method', coalesce(s.payment_method, 'Other'),
        'sold_date', v_date, 'sold_time', v_time, 'sale_notes', 'Snap & Sell'));
      v_sold := v_sold + 1;
      select cost_basis into v_cost from public.inventory_costs where inventory_id = v_inv;
      if v_cost is not null then
        insert into public.transaction_item_costs (transaction_item_id, owner_id, cost_at_sale) values (v_item, v_uid, v_cost)
        on conflict (transaction_item_id) do nothing;
      end if;
    end if;
  end loop;
  update public.snap_sales
     set capture_status = case when coalesce(p_keep_as_lot, false) then 'unresolved_lot' else 'complete' end,
         type_confirmed = true, updated_at = now()
   where client_sale_id = p_client_sale_id;
  return jsonb_build_object('ok', true, 'status', case when coalesce(p_keep_as_lot, false) then 'unresolved_lot' else 'complete' end,
    'items', v_n, 'sold', v_sold);
end $$;
revoke all on function public.snap_resolve_sale(uuid, jsonb, boolean) from public, anon;
grant execute on function public.snap_resolve_sale(uuid, jsonb, boolean) to authenticated;

-- ── resolve_sale_capture ────────────────────────────────────────────────────
-- p_args: {capture_id, cards: [{inventory_id | description | title, price_cents?}], keep_as_lot?}
-- Prices: typed ones stay; the rest of the total is split by asking price (as the app's ssAllocate does).
create or replace function public.mcp_resolve_sale_capture(p_args jsonb, p_confirm_token text default null, p_client_request_id uuid default null)
returns jsonb language plpgsql security invoker set search_path = public as $$
declare
  v_uid uuid := public._mcp_require('sales:write');
  v_cap uuid := public._mcp_uuid(p_args->>'capture_id');
  v_lot boolean := coalesce((p_args->>'keep_as_lot')::boolean, false);
  v_cards jsonb := case when jsonb_typeof(p_args->'cards') = 'array' then p_args->'cards' else '[]'::jsonb end;
  s public.snap_sales; c jsonb; v_pick jsonb; r jsonb; v_block jsonb; k int := 0; n int;
  v_ids uuid[] := '{}'; v_titles text[] := '{}'; v_typed bigint[] := '{}'; v_weight numeric[] := '{}'; v_refs jsonb[] := '{}';
  v_codes text[] := '{}'; v_price bigint[]; v_total bigint; v_left bigint; v_sum_typed bigint := 0; v_avg numeric; v_sumw numeric;
  v_given bigint := 0; v_top int; v_state text; v_take text; v_res jsonb; v_replay jsonb; v_items jsonb := '[]'::jsonb;
  v_lines jsonb := '[]'::jsonb; v_final_sum bigint := 0; v_warn text; v_cents bigint; v_open int := 0;
begin
  if p_client_request_id is null then
    return jsonb_build_object('error', 'bad_input', 'message', 'client_request_id is required: a new UUID for this change, reused if you retry it.');
  end if;
  v_replay := public._mcp_replay(p_client_request_id);
  if v_replay is not null then return jsonb_build_object('stage', 'applied', 'replayed', true, 'result', v_replay); end if;
  if public._mcp_token_used(p_confirm_token) then return jsonb_build_object('error', 'token_used'); end if;
  if v_cap is null then return jsonb_build_object('error', 'bad_input', 'message', 'capture_id must be an id from list_captures.'); end if;
  select * into s from public.snap_sales where client_sale_id = v_cap and owner_id = v_uid;
  if not found then return jsonb_build_object('error', 'not_found', 'message', 'No capture with that id.'); end if;
  if s.voided_at is not null then return jsonb_build_object('error', 'voided', 'message', 'That sale was undone.'); end if;
  if s.inferred_type <> 'sale' then
    return jsonb_build_object('error', 'not_a_sale', 'message', format('This capture is a %s. Use log_trade with its capture_id.', s.inferred_type));
  end if;
  if s.capture_status <> 'needs_review' then
    return jsonb_build_object('error', 'capture_done', 'message', 'This sale already has its details (or was kept as a lot).');
  end if;
  n := jsonb_array_length(v_cards);
  if n = 0 and not v_lot then
    return jsonb_build_object('error', 'bad_input', 'message', 'Give the cards in this sale (cards), or set keep_as_lot to keep it as a lot with no details.');
  end if;
  if n > 50 then return jsonb_build_object('error', 'too_many', 'message', 'At most 50 cards per sale.'); end if;

  for c in select x from jsonb_array_elements(v_cards) x loop
    k := k + 1;
    v_cents := public._mcp_arg_cents(c, 'price_cents');
    if c ? 'inventory_id' or c ? 'description' then
      v_pick := public._mcp_pick_card(v_uid, c);
      if v_pick ? 'error' then return v_pick || jsonb_build_object('card_index', k - 1); end if;
      r := v_pick->'card';
      v_block := public._mcp_card_blocked(r, false);
      if v_block is not null then return v_block || jsonb_build_object('card_index', k - 1); end if;
      if (r->>'id')::uuid = any(v_ids) then
        return jsonb_build_object('error', 'bad_input', 'message', 'The same card is listed twice.', 'card_index', k - 1);
      end if;
      v_ids := v_ids || (r->>'id')::uuid;
      v_titles := v_titles || coalesce(r->>'card_title', 'Card');
      v_weight := v_weight || public._mcp_cents(r->>'price')::numeric;
      v_codes := v_codes || (r->>'stock_code');
      v_refs := v_refs || jsonb_strip_nulls(jsonb_build_object('player', r->>'player', 'year', r->>'year', 'card_set', r->>'card_set',
        'card_number', r->>'card_number', 'parallel', r->>'parallel', 'grader', nullif(r->>'grader', ''), 'grade', r->>'grade',
        'cert_number', nullif(r->>'cert_number', ''), 'stock_code', r->>'stock_code'));
    elsif nullif(trim(coalesce(c->>'title', '')), '') is not null then
      v_ids := v_ids || null::uuid;
      v_titles := v_titles || left(trim(c->>'title'), 200);
      v_weight := v_weight || null::numeric;
      v_codes := v_codes || null::text;
      v_refs := v_refs || null::jsonb;
    else
      return jsonb_build_object('error', 'bad_input', 'message', 'Each card needs inventory_id, description or title.', 'card_index', k - 1);
    end if;
    v_typed := v_typed || v_cents;
    if v_cents is not null then v_sum_typed := v_sum_typed + v_cents; else v_open := v_open + 1; end if;
  end loop;

  -- The split (whole cents).
  v_total := round(s.amount * 100)::bigint;
  v_price := v_typed;
  if v_open > 0 then
    v_left := greatest(0, v_total - v_sum_typed);
    select avg(w) into v_avg from unnest(v_weight) with ordinality u(w, i) where v_typed[i] is null and w > 0;
    v_avg := coalesce(v_avg, 1);
    for k in 1..n loop
      if v_typed[k] is null and not (coalesce(v_weight[k], 0) > 0) then v_weight[k] := v_avg; end if;
    end loop;
    select sum(w) into v_sumw from unnest(v_weight) with ordinality u(w, i) where v_typed[i] is null;
    v_top := null;
    for k in 1..n loop
      if v_typed[k] is null then
        v_price[k] := floor(v_left * (case when v_sumw > 0 then v_weight[k] / v_sumw else 1.0 / v_open end));
        v_given := v_given + v_price[k];
        if v_top is null or v_weight[k] > v_weight[v_top] then v_top := k; end if;
      end if;
    end loop;
    v_price[v_top] := v_price[v_top] + (v_left - v_given);
  end if;

  for k in 1..n loop
    v_final_sum := v_final_sum + coalesce(v_price[k], 0);
    v_lines := v_lines || jsonb_build_object('inventory_id', v_ids[k], 'title', v_titles[k], 'stock_code', v_codes[k],
      'in_inventory', v_ids[k] is not null, 'price_cents', v_price[k], 'price', public._mcp_dollars(v_price[k]),
      'price_is_estimate', v_typed[k] is null);
    v_items := v_items || jsonb_build_object('inventory_id', v_ids[k], 'title', v_titles[k], 'price', v_price[k] / 100.0,
      'basis', case when v_typed[k] is null then 'allocated' else 'observed' end, 'card_ref', v_refs[k]);
  end loop;
  if n > 0 and v_final_sum <> v_total then
    v_warn := format('The card prices add up to %s but the sale total is %s. The total the dealer entered is kept.',
      public._mcp_dollars(v_final_sum), public._mcp_dollars(v_total));
  end if;

  v_state := public._mcp_capture_state(v_cap) || coalesce((select string_agg(public._mcp_card_state(x), ',' order by x)
    from unnest(v_ids) x where x is not null), '');
  if p_confirm_token is null then
    return public._mcp_confirm_issue('resolve_sale_capture', p_args, v_state, jsonb_build_object(
      'action', case when v_lot then 'Keep a Snap & Log sale as a lot' else 'Finish a Snap & Log sale' end,
      'capture', public._mcp_capture_json(s), 'total_cents', v_total, 'total', public._mcp_dollars(v_total),
      'cards', v_lines, 'keep_as_lot', v_lot, 'warning', v_warn,
      'marks_sold', (select count(*) from unnest(v_ids) x where x is not null),
      'note', 'Cards from the dealer''s inventory are marked sold. Estimated prices are a split of the total, kept for the dealer''s own reports.'));
  end if;
  v_take := public._mcp_confirm_take('resolve_sale_capture', p_args, p_confirm_token, v_state);
  if v_take <> 'ok' then return jsonb_build_object('error', v_take); end if;

  v_res := public.snap_resolve_sale(v_cap, v_items, v_lot);
  if v_res ? 'error' then return jsonb_build_object('error', v_res->>'error', 'message', 'CardShow couldn''t finish that sale: ' || (v_res->>'error')); end if;
  v_res := jsonb_build_object('finished', true, 'capture_id', v_cap, 'capture_status', case when v_lot then 'kept_as_lot' else 'complete' end,
    'cards', v_lines, 'marked_sold', (v_res->>'sold')::int, 'total', public._mcp_dollars(v_total), 'warning', v_warn);
  perform public._mcp_store_result('resolve_sale_capture', p_client_request_id, p_args, v_res);
  return jsonb_build_object('stage', 'applied', 'result', v_res);
end $$;

-- ── set_capture_type ────────────────────────────────────────────────────────
-- p_args: {capture_id, type, total_cents? (only to turn a trade/buy with no money into a sale), payment_method?}
create or replace function public.mcp_set_capture_type(p_args jsonb, p_confirm_token text default null, p_client_request_id uuid default null)
returns jsonb language plpgsql security invoker set search_path = public as $$
declare
  v_uid uuid := public._mcp_require('sales:write');
  v_cap uuid := public._mcp_uuid(p_args->>'capture_id');
  v_type text := lower(trim(coalesce(p_args->>'type', '')));
  v_total_arg bigint := public._mcp_arg_cents(p_args, 'total_cents');
  v_pay_arg text := lower(trim(coalesce(p_args->>'payment_method', '')));
  v_pay text; s public.snap_sales; sh public.shows; v_total bigint; v_effect text; v_state text; v_take text;
  v_res jsonb; v_replay jsonb; v_out jsonb; v_tx uuid; v_seller text; v_table text;
begin
  if p_client_request_id is not null then
    v_replay := public._mcp_replay(p_client_request_id);
    if v_replay is not null then return jsonb_build_object('stage', 'applied', 'replayed', true, 'result', v_replay); end if;
  end if;
  if public._mcp_token_used(p_confirm_token) then return jsonb_build_object('error', 'token_used'); end if;
  if v_cap is null then return jsonb_build_object('error', 'bad_input', 'message', 'capture_id must be an id from list_captures.'); end if;
  if v_type not in ('sale', 'buy', 'trade') then return jsonb_build_object('error', 'bad_type', 'message', 'type must be sale, buy or trade.'); end if;
  if v_pay_arg <> '' then
    v_pay := case v_pay_arg when 'cash' then 'Cash' when 'venmo' then 'Venmo' when 'paypal' then 'PayPal' when 'zelle' then 'Zelle'
      when 'card' then 'Card' when 'square' then 'Square' when 'other' then 'Other' end;
    if v_pay is null then return jsonb_build_object('error', 'bad_input', 'message', 'payment_method must be cash, venmo, paypal, zelle, card, square or other.'); end if;
  end if;
  select * into s from public.snap_sales where client_sale_id = v_cap and owner_id = v_uid;
  if not found then return jsonb_build_object('error', 'not_found', 'message', 'No capture with that id.'); end if;
  if s.voided_at is not null then return jsonb_build_object('error', 'voided', 'message', 'That capture was undone.'); end if;
  if s.capture_status <> 'needs_review' or s.dealer_txn_id is not null then
    return jsonb_build_object('error', 'resolved', 'message', 'This capture is already finished, so its type can''t change.');
  end if;
  select * into sh from public.shows where id = s.show_id;
  v_pay := coalesce(v_pay, s.payment_method, 'Other');

  if v_type = s.inferred_type then
    v_effect := format('Confirms this capture is a %s. Nothing else changes.', v_type);
  elsif s.inferred_type = 'sale' then
    v_effect := case when s.transaction_id is not null
      then format('The %s sale comes off %s''s totals. Its total becomes the cash the dealer got. Finish it later with log_trade.',
                  public._mcp_dollars(round(s.amount * 100)), coalesce(sh.name, 'the show'))
      else format('Becomes a %s. Its total becomes the cash the dealer got. Finish it later with log_trade.', v_type) end;
  elsif v_type = 'sale' then
    if s.reversed_transaction_id is not null then
      return jsonb_build_object('error', 'already_reversed', 'message', 'This capture was a sale before and its sale was reversed, so it can''t become a sale again. Log a new sale with record_sale.');
    end if;
    v_total := coalesce(v_total_arg, round(s.amount * 100)::bigint, round(s.cash_in * 100)::bigint);
    if v_total is null or v_total <= 0 then
      return jsonb_build_object('error', 'amount_required', 'message', 'A sale needs a total. Ask the dealer how much they got and send total_cents.');
    end if;
    v_effect := case when s.show_id is not null
      then format('Becomes a %s sale (%s) and is added to %s''s totals.', public._mcp_dollars(v_total), v_pay, coalesce(sh.name, 'the show'))
      else format('Becomes a %s off-show sale (%s).', public._mcp_dollars(v_total), v_pay) end;
  else
    v_effect := format('Becomes a %s instead of a %s.', v_type, s.inferred_type);
  end if;

  v_state := public._mcp_capture_state(v_cap);
  if p_confirm_token is null then
    return public._mcp_confirm_issue('set_capture_type', p_args, v_state, jsonb_build_object(
      'action', 'Change a capture''s type', 'capture', public._mcp_capture_json(s),
      'from', s.inferred_type, 'to', v_type, 'effect', v_effect));
  end if;
  v_take := public._mcp_confirm_take('set_capture_type', p_args, p_confirm_token, v_state);
  if v_take <> 'ok' then return jsonb_build_object('error', v_take); end if;

  if v_type = 'sale' and s.inferred_type <> 'sale' and v_total_arg is not null then
    update public.snap_sales set cash_in = v_total_arg / 100.0, amount = null, updated_at = now() where client_sale_id = v_cap;
  end if;
  v_out := public.set_snap_capture_type(v_cap, v_type);
  if v_out ? 'error' then return jsonb_build_object('error', v_out->>'error', 'message', 'CardShow couldn''t change the type: ' || (v_out->>'error')); end if;

  -- Trade/buy → sale: write the sale's ledger row (the app does this step itself).
  if coalesce((v_out->>'needs_ledger')::boolean, false) then
    update public.snap_sales set payment_method = v_pay, updated_at = now() where client_sale_id = v_cap;
    if s.show_id is not null then
      select handle into v_seller from public.sellers where id = v_uid;
      select table_number into v_table from public.show_sellers where show_id = s.show_id and seller_id = v_uid limit 1;
      perform public._mcp_insert_existing('show_floor_transactions', jsonb_strip_nulls(jsonb_build_object(
        'sold_at', s.captured_at, 'sold_price', (v_out->>'amount')::numeric, 'payment_method', v_pay,
        'card_title', case when s.is_lot then 'Lot (Snap & Sell)' else 'Snap & Sell sale' end,
        'item_type', case when s.is_lot then 'lot' else 'card' end, 'txn_type', case when s.is_lot then 'lot_sale' else 'sale' end,
        'seller_id', v_uid, 'seller_handle', v_seller, 'show_id', s.show_id, 'show_name', sh.name, 'show_date', sh.start_date,
        'show_location', sh.location, 'show_city', sh.city, 'show_state', sh.state, 'table_number', v_table,
        'source', 'snap', 'client_sale_id', v_cap, 'is_test', false, 'api_eligible', false, 'data_version', 1)));
      select id into v_tx from public.show_floor_transactions where client_sale_id = v_cap;
      update public.snap_sales set transaction_id = v_tx where client_sale_id = v_cap;
    end if;
  end if;
  select * into s from public.snap_sales where client_sale_id = v_cap;
  v_res := jsonb_build_object('changed', true, 'capture', public._mcp_capture_json(s), 'effect', v_effect,
    'next', case when v_type = 'sale' then 'Finish it with resolve_sale_capture (which cards were in the sale), or leave it in Needs details.'
                 else 'Finish it with log_trade and this capture_id.' end);
  if p_client_request_id is not null then perform public._mcp_store_result('set_capture_type', p_client_request_id, p_args, v_res); end if;
  return jsonb_build_object('stage', 'applied', 'result', v_res);
end $$;

-- ── log_trade ───────────────────────────────────────────────────────────────
-- p_args: {type ('trade'|'buy'), cards_out: [{inventory_id | description, value_cents?}],
--          cards_in: [{title, value_cents?, asking_cents?, grader?, grade?, cert_number?, stock_code?}],
--          cash_in_cents?, cash_out_cents?, show_id? ('none' = no show), capture_id?, note?}
-- Values follow the app's trade screen: one card in with no value takes the balance (flagged as an estimate);
-- two or more blanks are refused; a buy with no cash amount pays what the cards are worth. Never touches the ledger.
create or replace function public.mcp_log_trade(p_args jsonb, p_confirm_token text default null, p_client_request_id uuid default null)
returns jsonb language plpgsql security invoker set search_path = public as $$
declare
  v_uid uuid := public._mcp_require('trades:write');
  v_cap uuid := public._mcp_uuid(p_args->>'capture_id');
  v_type text := lower(trim(coalesce(p_args->>'type', '')));
  v_outs jsonb := case when jsonb_typeof(p_args->'cards_out') = 'array' then p_args->'cards_out' else '[]'::jsonb end;
  v_ins jsonb := case when jsonb_typeof(p_args->'cards_in') = 'array' then p_args->'cards_in' else '[]'::jsonb end;
  v_cash_in bigint := public._mcp_arg_cents(p_args, 'cash_in_cents');
  v_cash_out bigint := public._mcp_arg_cents(p_args, 'cash_out_cents');
  v_show text := nullif(trim(coalesce(p_args->>'show_id', '')), '');
  v_note text := left(nullif(trim(coalesce(p_args->>'note', '')), ''), 500);
  s public.snap_sales; sh public.shows; o jsonb; v_pick jsonb; r jsonb; v_block jsonb; k int := 0;
  v_out_ids uuid[] := '{}'; v_out_lines jsonb := '[]'::jsonb; v_out_total bigint := 0; v_out_vals bigint[] := '{}';
  v_in_lines jsonb := '[]'::jsonb; v_in_vals bigint[] := '{}'; v_in_known bigint := 0; v_blank int := 0; v_blank_at int;
  v_val bigint; v_cost numeric; v_bal bigint; v_bal_text text; v_state text; v_take text; v_res jsonb; v_replay jsonb;
  v_client uuid; v_tz text; v_txn jsonb; v_trade jsonb; v_created jsonb; v_in_card jsonb; v_recheck jsonb := '[]'::jsonb;
  v_show_auto boolean := false; v_title text; v_est boolean := false;
begin
  if p_client_request_id is null then
    return jsonb_build_object('error', 'bad_input', 'message', 'client_request_id is required: a new UUID for this trade, reused if you retry it.');
  end if;
  v_replay := public._mcp_replay(p_client_request_id);
  if v_replay is not null then return jsonb_build_object('stage', 'applied', 'replayed', true, 'result', v_replay); end if;
  if public._mcp_token_used(p_confirm_token) then return jsonb_build_object('error', 'token_used'); end if;

  -- The capture being finished, if any: its type, cash, note and show are the defaults.
  if p_args ? 'capture_id' then
    if v_cap is null then return jsonb_build_object('error', 'bad_input', 'message', 'capture_id must be an id from list_captures.'); end if;
    select * into s from public.snap_sales where client_sale_id = v_cap and owner_id = v_uid;
    if not found then return jsonb_build_object('error', 'not_found', 'message', 'No capture with that id.'); end if;
    if s.voided_at is not null then return jsonb_build_object('error', 'voided', 'message', 'That capture was undone.'); end if;
    if s.inferred_type = 'sale' then
      return jsonb_build_object('error', 'capture_not_trade', 'message', 'This capture is a sale. Finish it with resolve_sale_capture, or change its type with set_capture_type first.');
    end if;
    if s.dealer_txn_id is not null or s.capture_status <> 'needs_review'
       or exists (select 1 from public.dealer_transactions where client_capture_id = v_cap and owner_id = v_uid) then
      return jsonb_build_object('error', 'capture_done', 'message', 'This capture was already logged.',
        'trade_id', coalesce(s.dealer_txn_id, (select id from public.dealer_transactions where client_capture_id = v_cap and owner_id = v_uid)));
    end if;
    if v_type = '' then v_type := s.inferred_type; end if;
    if not (p_args ? 'cash_in_cents') then v_cash_in := round(s.cash_in * 100)::bigint; end if;
    if not (p_args ? 'cash_out_cents') then v_cash_out := round(s.cash_out * 100)::bigint; end if;
    if v_note is null then v_note := left(s.note, 500); end if;
    if v_show is null then v_show := s.show_id; end if;
  end if;
  if v_type not in ('trade', 'buy') then return jsonb_build_object('error', 'bad_input', 'message', 'type must be trade or buy.'); end if;
  if jsonb_array_length(v_outs) > 30 or jsonb_array_length(v_ins) > 30 then
    return jsonb_build_object('error', 'too_many', 'message', 'At most 30 cards each way.');
  end if;
  if v_type = 'buy' and jsonb_array_length(v_outs) > 0 then
    return jsonb_build_object('error', 'bad_input', 'message', 'A buy has no cards going out. Use type trade.');
  end if;
  if jsonb_array_length(v_ins) = 0 then
    return jsonb_build_object('error', 'bad_input', 'message', case when v_type = 'buy' then 'A buy needs at least one card coming in (cards_in).'
      else 'A trade needs at least one card coming in (cards_in). Cards out for cash only is a sale: use record_sale.' end);
  end if;
  if v_type = 'trade' and jsonb_array_length(v_outs) = 0 then
    return jsonb_build_object('error', 'bad_input', 'message', 'A trade needs at least one card going out (cards_out). Cards in for cash only is a buy.');
  end if;

  -- The show: as given ('none' = no show), else the capture's, else the one joined show running today.
  if v_show = 'none' then
    v_show := null;
  elsif v_show is not null then
    select * into sh from public.shows where id = v_show;
    if not found then return jsonb_build_object('error', 'not_found', 'message', 'No show with that id.'); end if;
    if not exists (select 1 from public.show_sellers where show_id = v_show and seller_id = v_uid)
       and (s.client_sale_id is null or s.show_id is distinct from v_show) then
      return jsonb_build_object('error', 'not_joined', 'message', 'You are not in that show.');
    end if;
  else
    v_show := public._mcp_today_show(v_uid);
    if v_show is null then
      return jsonb_build_object('error', 'show_required', 'message', 'Which show was this at? Give show_id (from list_my_shows), or "none" if it wasn''t at a show.');
    end if;
    v_show_auto := true;
    select * into sh from public.shows where id = v_show;
  end if;

  -- Cards going out.
  for o in select x from jsonb_array_elements(v_outs) x loop
    k := k + 1;
    v_pick := public._mcp_pick_card(v_uid, o);
    if v_pick ? 'error' then return v_pick || jsonb_build_object('side', 'out', 'card_index', k - 1); end if;
    r := v_pick->'card';
    v_block := public._mcp_card_blocked(r, false);
    if v_block is not null then return v_block || jsonb_build_object('side', 'out', 'card_index', k - 1); end if;
    if public._mcp_open_offers((r->>'id')::uuid) > 0 then
      return jsonb_build_object('error', 'open_offer', 'side', 'out', 'card_index', k - 1,
        'message', 'A buyer has an open offer on this card. Answer it in the CardShow app first.');
    end if;
    if (r->>'id')::uuid = any(v_out_ids) then
      return jsonb_build_object('error', 'bad_input', 'message', 'The same card is listed twice.', 'side', 'out', 'card_index', k - 1);
    end if;
    v_val := coalesce(public._mcp_arg_cents(o, 'value_cents'), nullif(public._mcp_cents(r->>'price'), 0));
    if v_val is null then
      return jsonb_build_object('error', 'values_needed', 'side', 'out', 'card_index', k - 1,
        'message', format('%s has no asking price. Ask the dealer what it was worth in this trade and send value_cents.', coalesce(r->>'stock_code', r->>'card_title')));
    end if;
    select cost_basis into v_cost from public.inventory_costs where inventory_id = (r->>'id')::uuid;
    v_out_ids := v_out_ids || (r->>'id')::uuid;
    v_out_vals := v_out_vals || v_val;
    v_out_total := v_out_total + v_val;
    v_out_lines := v_out_lines || jsonb_build_object('inventory_id', r->>'id', 'title', r->>'card_title', 'stock_code', r->>'stock_code',
      'asking_cents', public._mcp_cents(r->>'price'), 'value_cents', v_val, 'value', public._mcp_dollars(v_val),
      'cost_cents', round(v_cost * 100)::bigint, 'cost', public._mcp_dollars(round(v_cost * 100)));
  end loop;

  -- Cards coming in.
  k := 0;
  for o in select x from jsonb_array_elements(v_ins) x loop
    k := k + 1;
    v_title := left(nullif(trim(coalesce(o->>'title', '')), ''), 200);
    if v_title is null then
      return jsonb_build_object('error', 'bad_input', 'message', 'Each card coming in needs a title (e.g. "Luka Doncic 2018 Prizm PSA 9").', 'side', 'in', 'card_index', k - 1);
    end if;
    if nullif(trim(coalesce(o->>'grade', '')), '') is not null and public._mcp_num(o->>'grade') is null then
      return jsonb_build_object('error', 'bad_input', 'message', 'grade must be a number like 9.5.', 'side', 'in', 'card_index', k - 1);
    end if;
    perform public._mcp_arg_cents(o, 'asking_cents');
    v_val := public._mcp_arg_cents(o, 'value_cents');
    v_in_vals := v_in_vals || v_val;
    if v_val is null then v_blank := v_blank + 1; v_blank_at := k; else v_in_known := v_in_known + v_val; end if;
  end loop;

  -- Values: the trade screen's rules.
  if v_type = 'buy' and v_cash_out is null then
    if v_blank > 0 then
      return jsonb_build_object('error', 'values_needed', 'message', 'Give each card''s price (value_cents) or the total paid (cash_out_cents).');
    end if;
    v_cash_out := v_in_known;
  end if;
  if v_blank > 1 then
    return jsonb_build_object('error', 'values_needed', 'message', 'More than one card coming in has no value. Ask the dealer what each was worth (value_cents); CardShow never splits a value.');
  end if;
  if v_blank = 1 then
    v_val := v_out_total + coalesce(v_cash_out, 0) - v_in_known - coalesce(v_cash_in, 0);
    if v_val <= 0 then
      return jsonb_build_object('error', 'values_needed', 'side', 'in', 'card_index', v_blank_at - 1,
        'message', 'The card coming in can''t be valued from the balance. Ask the dealer what it was worth (value_cents).');
    end if;
    v_in_vals[v_blank_at] := v_val;
    v_in_known := v_in_known + v_val;
    v_est := true;
  end if;
  k := 0;
  for o in select x from jsonb_array_elements(v_ins) x loop
    k := k + 1;
    v_in_lines := v_in_lines || jsonb_strip_nulls(jsonb_build_object('title', left(trim(o->>'title'), 200),
      'value_cents', v_in_vals[k], 'value', public._mcp_dollars(v_in_vals[k]), 'value_is_estimate', v_est and k = v_blank_at,
      'asking_cents', public._mcp_arg_cents(o, 'asking_cents'), 'grader', nullif(trim(coalesce(o->>'grader', '')), ''),
      'grade', nullif(trim(coalesce(o->>'grade', '')), ''), 'cert_number', nullif(trim(coalesce(o->>'cert_number', '')), ''),
      'stock_code', nullif(trim(coalesce(o->>'stock_code', '')), '')));
  end loop;

  v_bal := v_out_total + coalesce(v_cash_out, 0) - v_in_known - coalesce(v_cash_in, 0);
  v_bal_text := case when v_type = 'buy' then case when v_bal = 0 then 'Paid what the cards are worth.'
                       when v_bal > 0 then format('Paid %s more than the cards'' values.', public._mcp_dollars(v_bal))
                       else format('Paid %s less than the cards'' values.', public._mcp_dollars(-v_bal)) end
                     when v_bal = 0 then 'Even trade.'
                     when v_bal > 0 then format('The dealer is giving %s more than they get.', public._mcp_dollars(v_bal))
                     else format('The dealer is getting %s more than they give.', public._mcp_dollars(-v_bal)) end;

  v_state := coalesce(public._mcp_capture_state(v_cap), '') || coalesce((select string_agg(public._mcp_card_state(x), ',' order by x)
    from unnest(v_out_ids) x), '');
  if p_confirm_token is null then
    return public._mcp_confirm_issue('log_trade', p_args, v_state, jsonb_build_object(
      'action', case when v_type = 'buy' then 'Log a buy' else 'Log a trade' end,
      'type', v_type, 'cards_out', v_out_lines, 'cards_in', v_in_lines,
      'cash_in_cents', coalesce(v_cash_in, 0), 'cash_in', public._mcp_dollars(coalesce(v_cash_in, 0)),
      'cash_out_cents', coalesce(v_cash_out, 0), 'cash_out', public._mcp_dollars(coalesce(v_cash_out, 0)),
      'value_out_cents', v_out_total, 'value_in_cents', v_in_known, 'balance_cents', v_bal, 'balance', v_bal_text,
      'show', case when v_show is null then null else jsonb_build_object('id', sh.id, 'name', sh.name, 'picked_automatically', v_show_auto) end,
      'show_note', case when v_show is null then 'Logged with no show.' end,
      'capture', case when v_cap is null then null else jsonb_build_object('capture_id', v_cap, 'note', s.note, 'captured_at', s.captured_at) end,
      'note', v_note,
      'what_happens', 'Cards going out are marked traded and taken off shows. Cards coming in are added to inventory (marked "needs details") with their value as the private cost. Nothing goes on the show''s sales totals.'));
  end if;
  v_take := public._mcp_confirm_take('log_trade', p_args, p_confirm_token, v_state);
  if v_take <> 'ok' then return jsonb_build_object('error', v_take); end if;

  v_client := coalesce(v_cap, p_client_request_id);
  v_tz := public._mcp_show_tz(v_show);
  v_txn := jsonb_build_object('txn_type', v_type, 'occurred_at', coalesce(s.captured_at, now()),
    'cash_in', coalesce(v_cash_in, 0) / 100.0, 'cash_out', coalesce(v_cash_out, 0) / 100.0, 'note', v_note,
    'local_date', to_char(coalesce(s.captured_at, now()) at time zone v_tz, 'YYYY-MM-DD'),
    'local_time', trim(to_char(coalesce(s.captured_at, now()) at time zone v_tz, 'FMHH12:MI AM')),
    'out', coalesce((select jsonb_agg(jsonb_build_object('inventory_id', x.id, 'value', x.v / 100.0) order by x.i)
                       from unnest(v_out_ids, v_out_vals) with ordinality x(id, v, i)), '[]'::jsonb),
    'in', coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('title', l->>'title', 'value', (l->>'value_cents')::numeric / 100.0,
                       'grader', l->>'grader', 'grade', l->>'grade', 'price', (l->>'asking_cents')::numeric / 100.0,
                       'stock_code', l->>'stock_code')) order by i)
                     from jsonb_array_elements(v_in_lines) with ordinality y(l, i)), '[]'::jsonb));
  v_trade := public.record_trade(v_client, v_show, null, v_txn);
  if v_trade ? 'error' then
    return jsonb_build_object('error', case when v_trade->>'error' = 'already_sold' then 'already_sold' else v_trade->>'error' end,
      'message', 'CardShow couldn''t log the trade: ' || (v_trade->>'error') || coalesce(' (' || (v_trade->>'title') || ')', ''));
  end if;

  -- Cert numbers on cards that came in; a GTCR check for each slab.
  v_created := coalesce(v_trade->'created', '[]'::jsonb);
  if not coalesce((v_trade->>'already')::boolean, false) then
    k := 0;
    for o in select x from jsonb_array_elements(v_in_lines) x loop
      k := k + 1;
      v_in_card := v_created->(k - 1);
      if v_in_card is not null and o->>'cert_number' is not null then
        perform public._mcp_update_card_cols(v_uid, (v_in_card->>'id')::uuid, jsonb_build_object('cert_number', o->>'cert_number'));
        if o->>'grader' is not null then v_recheck := v_recheck || to_jsonb(v_in_card->>'id'); end if;
      end if;
    end loop;
  end if;

  -- Finish the capture.
  if v_cap is not null then
    update public.snap_sales set dealer_txn_id = (v_trade->>'id')::uuid, capture_status = 'complete', inferred_type = v_type,
           type_confirmed = true, updated_at = now()
     where client_sale_id = v_cap and owner_id = v_uid;
  end if;

  v_res := jsonb_build_object('logged', true, 'already_logged', coalesce((v_trade->>'already')::boolean, false),
    'trade_id', v_trade->>'id', 'type', v_type, 'capture_id', v_cap,
    'cards_out', v_out_lines,
    'cards_in', coalesce((select jsonb_agg(l || jsonb_strip_nulls(jsonb_build_object('inventory_id', v_created->(i::int - 1)->>'id',
                   'stock_code', coalesce(v_created->(i::int - 1)->>'stock_code', l->>'stock_code'))) order by i)
                 from jsonb_array_elements(v_in_lines) with ordinality y(l, i)), '[]'::jsonb),
    'cash_in', public._mcp_dollars(coalesce(v_cash_in, 0)), 'cash_out', public._mcp_dollars(coalesce(v_cash_out, 0)),
    'balance', v_bal_text,
    'show', case when v_show is null then null else jsonb_build_object('id', sh.id, 'name', sh.name) end,
    'gtcr_recheck_ids', v_recheck,
    'next', 'The cards that came in are marked "needs details" in the dealer''s inventory.',
    'undo', 'To undo, open the Shows tab in the CardShow app, tap the trade, then Undo trade.');
  perform public._mcp_store_result('log_trade', p_client_request_id, p_args, v_res);
  return jsonb_build_object('stage', 'applied', 'result', v_res);
end $$;

-- ── get_show_report ─────────────────────────────────────────────────────────
-- No show: the dealer's shows with cards out and P/L (CardShow shows and their own private shows).
create or replace function public.mcp_show_report(p jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security invoker set search_path = public as $$
declare
  v_uid uuid := public._mcp_require('inventory:read');
  v_show text := nullif(p->>'show_id', '');
  v_dshow uuid := public._mcp_uuid(p->>'dealer_show_id');
  v_cards boolean := coalesce((p->>'include_cards')::boolean, false);
  v jsonb; sh public.shows;
begin
  if v_show is null and v_dshow is null then
    return jsonb_build_object('shows', public.dealer_show_list(),
      'next', 'Call again with show_id (or dealer_show_id for a show outside CardShow) to see one show''s report.');
  end if;
  if v_show is not null and v_dshow is not null then
    raise exception 'mcp:bad_input:Give show_id or dealer_show_id, not both' using errcode = '22023';
  end if;
  if v_show is not null then
    select * into sh from public.shows where id = v_show;
    if not found then return jsonb_build_object('error', 'not_found', 'message', 'No show with that id.'); end if;
  elsif not exists (select 1 from public.dealer_shows where id = v_dshow and owner_id = v_uid) then
    return jsonb_build_object('error', 'not_found', 'message', 'No show of yours with that id.');
  end if;
  v := public.dealer_show_report(v_show, v_dshow);
  if v_cards then
    v := jsonb_set(v, '{rows}', coalesce((select jsonb_agg(x) from (select x from jsonb_array_elements(v->'rows') x limit 200) t), '[]'::jsonb));
  else
    v := (v - 'rows') || jsonb_build_object('cards_out_rows', 'Send include_cards: true for every card that left.');
  end if;
  return jsonb_build_object('show', case when v_show is not null then jsonb_build_object('id', sh.id, 'name', sh.name, 'start_date', sh.start_date,
             'end_date', coalesce(sh.end_date, sh.start_date))
           else (select jsonb_build_object('dealer_show_id', d.id, 'name', d.name) from public.dealer_shows d where d.id = v_dshow) end,
    'report', v,
    'notes', 'Money is in dollars here. Trades are valued at the agreed values; cash sales come from the show ledger. '
             || 'needs_review is how many Snap & Log captures still need details.');
end $$;

-- ── 5. Existing tools, updated ──────────────────────────────────────────────
create or replace function public.mcp_my_inventory(p jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security invoker set search_path = public as $$
declare
  v_uid uuid := public._mcp_require('inventory:read');
  v_words text[] := array(select w from regexp_split_to_table(lower(trim(coalesce(p->>'text', ''))), '\s+') w where w <> '');
  v_status text := lower(coalesce(nullif(p->>'status', ''), 'unsold'));
  v_missing text[] := array(select jsonb_array_elements_text(case when jsonb_typeof(p->'missing_fields') = 'array' then p->'missing_fields' else '[]'::jsonb end));
  v_sort text := coalesce(nullif(p->>'sort', ''), 'newest');
  v_limit int := least(greatest(coalesce(public._mcp_num(p->>'limit')::int, 25), 1), 100);
  v_offset int := greatest(coalesce(public._mcp_num(p->>'offset')::int, 0), 0);
  v_total int; v_rows jsonb;
begin
  if v_status not in ('available', 'held', 'sold', 'unsold', 'all') then raise exception 'mcp:bad_input:status must be available, held, sold, unsold or all' using errcode = '22023'; end if;
  if exists (select 1 from unnest(v_missing) m where m not in ('price','player','year','set','grade','cert','photo','comp','title')) then
    raise exception 'mcp:bad_input:missing_fields can be price, player, year, set, grade, cert, photo, comp, title' using errcode = '22023';
  end if;
  with base as (
    select to_jsonb(i) r from public.inventory i where i.seller_id = v_uid
  ), f as (
    select r, public._mcp_cents(r->>'price') price, public._mcp_num(r->>'grade') grade_n, public._mcp_num(r->>'year') year_n,
           public._mcp_card_status(r) st,
           lower(concat_ws(' ', r->>'card_title', r->>'player', r->>'year', r->>'card_set', r->>'card_number', r->>'parallel',
                           r->>'grader', r->>'grade', r->>'cert_number', r->>'stock_code', r->>'subcategory')) hay,
           regexp_replace(upper(coalesce(r->>'stock_code', '')), '[^A-Z0-9]', '', 'g') code_key
      from base
  ), g as (
    select * from f
     where (v_status = 'all' or (v_status = 'unsold' and st <> 'sold') or st = v_status)
       and not exists (select 1 from unnest(v_words) w
                        where position(w in hay) = 0
                          and (code_key = '' or regexp_replace(upper(w), '[^A-Z0-9]', '', 'g') <> code_key))
       and (p->>'player' is null or r->>'player' ilike '%' || (p->>'player') || '%')
       and (p->>'set' is null or r->>'card_set' ilike '%' || (p->>'set') || '%')
       and (p->>'year_min' is null or year_n >= public._mcp_num(p->>'year_min'))
       and (p->>'year_max' is null or year_n <= public._mcp_num(p->>'year_max'))
       and (p->>'grader' is null or lower(r->>'grader') = lower(p->>'grader'))
       and (p->>'grade_min' is null or grade_n >= public._mcp_num(p->>'grade_min'))
       and (p->>'grade_max' is null or grade_n <= public._mcp_num(p->>'grade_max'))
       and (p->>'raw' is null or (p->>'raw')::boolean = not public._mcp_is_graded(r))
       and (p->>'price_min_cents' is null or price >= public._mcp_num(p->>'price_min_cents'))
       and (p->>'price_max_cents' is null or price <= public._mcp_num(p->>'price_max_cents'))
       and (p->>'needs_details' is null or (r->>'identification_status' = 'unidentified') = (p->>'needs_details')::boolean)
       and (p->>'show_id' is null or exists (select 1 from public.show_inventory si where si.card_id = (r->>'id')::uuid and si.show_id = p->>'show_id'))
       and (not ('price' = any(v_missing))  or coalesce(price, 0) = 0)
       and (not ('player' = any(v_missing)) or coalesce(trim(r->>'player'), '') = '')
       and (not ('year' = any(v_missing))   or year_n is null)
       and (not ('set' = any(v_missing))    or coalesce(trim(r->>'card_set'), '') = '')
       and (not ('title' = any(v_missing))  or coalesce(trim(r->>'card_title'), '') = '')
       and (not ('grade' = any(v_missing))  or (public._mcp_is_graded(r) and coalesce(trim(r->>'grade'), '') = ''))
       and (not ('cert' = any(v_missing))   or (public._mcp_is_graded(r) and coalesce(trim(r->>'cert_number'), '') = ''))
       and (not ('photo' = any(v_missing))  or (coalesce(r->>'item_type', 'card') <> 'sealed'
                                                and nullif(r->>'primary_capture_id', '') is null and nullif(r->>'stock_image_id', '') is null))
       and (not ('comp' = any(v_missing))   or not public._mcp_comp_visible(r))
  )
  select (select count(*) from g),
         coalesce((select jsonb_agg(public._mcp_card_json(x.r) order by x.ord) from (
           select r, row_number() over (order by
               case when v_sort = 'price_desc' then price end desc nulls last,
               case when v_sort = 'price_asc'  then price end asc nulls last,
               case when v_sort = 'pct_of_comp_desc' and public._mcp_comp_visible(r) then price::numeric / nullif((r->>'comp_value_cents')::numeric, 0) end desc nulls last,
               case when v_sort = 'pct_of_comp_asc'  and public._mcp_comp_visible(r) then price::numeric / nullif((r->>'comp_value_cents')::numeric, 0) end asc nulls last,
               case when v_sort = 'player' then lower(r->>'player') end asc nulls last,
               case when v_sort = 'oldest' then r->>'created_at' end asc,
               r->>'created_at' desc, r->>'id') ord
             from g order by ord limit v_limit offset v_offset) x), '[]'::jsonb)
    into v_total, v_rows;
  return jsonb_build_object('total', v_total, 'offset', v_offset, 'limit', v_limit, 'results', v_rows);
end $$;

create or replace function public.mcp_my_card(p_id uuid) returns jsonb
language plpgsql stable security invoker set search_path = public as $$
declare v_uid uuid := public._mcp_require('inventory:read'); r jsonb; v_out jsonb; v_check jsonb; v_left jsonb; v_came jsonb;
begin
  select to_jsonb(i) into r from public.inventory i where i.id = p_id and i.seller_id = v_uid;
  if r is null then return jsonb_build_object('error', 'not_found'); end if;
  v_out := public._mcp_card_json(r, true);
  if to_regclass('public.cert_trust_checks') is not null and public._mcp_is_graded(r) then
    execute $q$select to_jsonb(c) from public.cert_trust_checks c where c.inventory_id = $1 and c.seller_id = $2
               order by c.checked_at desc limit 1$q$ into v_check using p_id, v_uid;
  end if;
  v_out := v_out || jsonb_build_object('gtcr', case when not public._mcp_is_graded(r) or coalesce(r->>'cert_number', '') = '' then
      jsonb_build_object('status', 'not_applicable')
    else jsonb_build_object(
      'status', case when r->>'trust_flag' = 'flagged' then case when (v_check->>'has_stolen_report')::boolean then 'stolen_report'
                                                                 when (v_check->>'has_lost_report')::boolean then 'lost_report' else 'flagged' end
                     when r->>'trust_flag' = 'disputed' then 'disputed_by_you'
                     when v_check is null then 'not_checked'
                     when (v_check->>'matched')::boolean then 'report_on_file'
                     else 'clear' end,
      'last_checked_at', v_check->>'checked_at',
      'clear_badge_until', case when nullif(r->>'trust_clear_at', '') is not null then ((r->>'trust_clear_at')::timestamptz + interval '7 days') end)
    end,
    'price_history', null,
    'price_history_note', 'CardShow does not keep a price history yet.');
  -- Traded away, or came in through a trade or buy.
  select jsonb_build_object('trade_id', dt.id, 'type', dt.txn_type, 'occurred_at', dt.occurred_at,
           'value_cents', round(ti.price * 100)::bigint, 'value', public._mcp_dollars(round(ti.price * 100)))
    into v_left
    from public.transaction_items ti join public.dealer_transactions dt on dt.id = ti.dealer_txn_id
   where ti.inventory_id = p_id and ti.direction = 'out' and dt.owner_id = v_uid
   order by dt.occurred_at desc limit 1;
  if v_left is not null then v_out := (v_out - 'sale') || jsonb_build_object('left_by', 'trade', 'trade', v_left); end if;
  select jsonb_build_object('trade_id', dt.id, 'type', dt.txn_type, 'occurred_at', dt.occurred_at,
           'value_cents', round(ti.price * 100)::bigint, 'value', public._mcp_dollars(round(ti.price * 100)),
           'cost_cents', (select round(ic.cost_basis * 100)::bigint from public.inventory_costs ic where ic.inventory_id = p_id))
    into v_came
    from public.transaction_items ti join public.dealer_transactions dt on dt.id = ti.dealer_txn_id
   where ti.inventory_id = p_id and ti.direction = 'in' and dt.owner_id = v_uid
   order by dt.occurred_at desc limit 1;
  if v_came is not null then v_out := v_out || jsonb_build_object('came_from', v_came); end if;
  return v_out;
end $$;

create or replace function public.mcp_update_card(p_args jsonb, p_confirm_token text default null, p_client_request_id uuid default null)
returns jsonb language plpgsql security invoker set search_path = public as $$
declare
  v_uid uuid := public._mcp_require('inventory:write');
  v_id uuid := public._mcp_uuid(p_args->>'inventory_id');
  r jsonb; v_block jsonb; v_changes jsonb := '[]'::jsonb; v_set jsonb := '{}'::jsonb;
  f record; v_old text; v_new text; v_state text; v_take text; v_res jsonb; v_replay jsonb;
  v_fields constant jsonb := '{"title":"card_title","player":"player","year":"year","set":"card_set","card_number":"card_number",
    "parallel":"parallel","grader":"grader","grade":"grade","cert_number":"cert_number","condition":"condition","location":"location"}';
begin
  if p_client_request_id is not null then
    v_replay := public._mcp_replay(p_client_request_id);
    if v_replay is not null then return jsonb_build_object('stage', 'applied', 'replayed', true, 'result', v_replay); end if;
  end if;
  if public._mcp_token_used(p_confirm_token) then return jsonb_build_object('error', 'token_used'); end if;
  if v_id is null then return jsonb_build_object('error', 'bad_input', 'message', 'inventory_id must be a card id from list_my_inventory.'); end if;
  if exists (select 1 from jsonb_object_keys(p_args) k where k not in ('inventory_id') and not (v_fields ? k)) then
    return jsonb_build_object('error', 'bad_input', 'message', 'Fields that can be changed: title, player, year, set, card_number, parallel, grader, grade, cert_number, condition, location.');
  end if;
  r := public._mcp_own_card(v_uid, v_id);
  v_block := public._mcp_card_blocked(r, true);
  if v_block is not null then return v_block; end if;

  for f in select k, v_fields->>k col from jsonb_object_keys(p_args) k where k <> 'inventory_id' order by k loop
    v_old := nullif(r->>f.col, '');
    v_new := nullif(trim(coalesce(p_args->>f.k, '')), '');
    if f.k = 'year' and v_new is not null and v_new !~ '^\d{4}$' then
      return jsonb_build_object('error', 'bad_input', 'message', 'year must be a 4-digit year.');
    end if;
    if f.k = 'grade' and v_new is not null and public._mcp_num(v_new) is null then
      return jsonb_build_object('error', 'bad_input', 'message', 'grade must be a number like 9.5.');
    end if;
    if f.k = 'grade' and v_new is not null and v_old is not null and public._mcp_num(v_old) = public._mcp_num(v_new) then continue; end if;
    if v_old is distinct from v_new then
      v_changes := v_changes || jsonb_build_array(jsonb_build_object('field', f.k, 'old', v_old, 'new', v_new));
      v_set := v_set || jsonb_build_object(f.col, v_new);
    end if;
  end loop;
  if jsonb_array_length(v_changes) = 0 then
    return jsonb_build_object('error', 'no_changes', 'message', 'Those values are already on the card.');
  end if;

  v_state := public._mcp_card_state(v_id);
  if p_confirm_token is null then
    return public._mcp_confirm_issue('update_card', p_args, v_state, jsonb_build_object(
      'action', 'Update card', 'card', public._mcp_card_json(r), 'changes', v_changes,
      'gtcr_recheck', (v_set ? 'cert_number' or v_set ? 'grader') and coalesce(v_set->>'cert_number', r->>'cert_number') is not null));
  end if;

  v_take := public._mcp_confirm_take('update_card', p_args, p_confirm_token, v_state);
  if v_take <> 'ok' then return jsonb_build_object('error', v_take); end if;

  perform public._mcp_update_card_cols(v_uid, v_id, v_set);
  -- Fixing a card's details clears "needs details", as saving in Edit Card does.
  if r->>'identification_status' = 'unidentified' then
    perform public._mcp_update_card_cols(v_uid, v_id, '{"identification_status": null}'::jsonb);
  end if;

  v_res := jsonb_build_object('updated', true, 'changes', v_changes,
    'needs_details_cleared', r->>'identification_status' = 'unidentified',
    'card', public._mcp_card_json(public._mcp_own_card(v_uid, v_id)),
    'gtcr_recheck', (v_set ? 'cert_number' or v_set ? 'grader') and coalesce(v_set->>'cert_number', r->>'cert_number') is not null);
  if p_client_request_id is not null then perform public._mcp_store_result('update_card', p_client_request_id, p_args, v_res); end if;
  return jsonb_build_object('stage', 'applied', 'result', v_res);
end $$;

revoke all on function public._mcp_pick_card(uuid, jsonb), public._mcp_capture_json(public.snap_sales),
  public._mcp_capture_state(uuid), public._mcp_today_show(uuid), public._mcp_show_tz(text) from public, anon;
grant execute on function public._mcp_pick_card(uuid, jsonb), public._mcp_capture_json(public.snap_sales),
  public._mcp_capture_state(uuid), public._mcp_today_show(uuid), public._mcp_show_tz(text) to authenticated;
revoke all on function public.mcp_list_captures(jsonb), public.mcp_get_capture(uuid),
  public.mcp_resolve_sale_capture(jsonb, text, uuid), public.mcp_set_capture_type(jsonb, text, uuid),
  public.mcp_log_trade(jsonb, text, uuid), public.mcp_show_report(jsonb) from public, anon;
grant execute on function public.mcp_list_captures(jsonb), public.mcp_get_capture(uuid),
  public.mcp_resolve_sale_capture(jsonb, text, uuid), public.mcp_set_capture_type(jsonb, text, uuid),
  public.mcp_log_trade(jsonb, text, uuid), public.mcp_show_report(jsonb) to authenticated;

-- Check after running:
--   select count(*) from pg_proc where proname in ('mcp_list_captures','mcp_get_capture','mcp_resolve_sale_capture',
--     'mcp_set_capture_type','mcp_log_trade','mcp_show_report','snap_resolve_sale');   -- 7
--   select public._mcp_scopes_all();   -- includes trades:write
