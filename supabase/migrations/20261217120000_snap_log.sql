-- Snap & Log (Snap & Log Addendum v1, A1–A3): one capture for a sale, a buy or a trade.
-- Run after 20261118120000_trades_show_home.sql (it links captures to dealer_transactions).
-- Re-runnable. Do NOT re-run 20261115120000_snap_sell.sql afterwards: it would put back the old
-- photo-kind check (and the trades migration's ledger trigger note still applies).
--
-- Decisions (Stephen, 2026-11-29), which differ from the addendum's A1 text:
-- * The capture fields live on snap_sales (the capture record, owner-only, editable), not on the
--   ledger (show_floor_transactions): the ledger can't be updated and every signed-in user can read
--   it. The dealer's note is the existing snap_sales.note (the addendum's capture_note).
-- * Sales still write one ledger row at capture (organizer GMV is right straight away). Trades and
--   buys never touch the ledger: when the dealer logs them, record_trade() runs with the capture's
--   id and dealer_txn_id links the two.
-- * void_snap_sale() also undoes a sale saved with "Done, no details needed" (10 minutes, as before).
-- * set_snap_capture_type() changes a capture's type before it's confirmed. A sale that already
--   wrote its ledger row gets a reversing row (no 10-minute limit, only while unconfirmed).
begin;

-- ── 1. Photo kinds: four slots + payment screens ──────────────────────────────
do $$
declare c record;
begin
  for c in select conname from pg_constraint
            where conrelid = 'public.transaction_photos'::regclass and contype = 'c'
              and pg_get_constraintdef(oid) ilike '%kind%' loop
    execute format('alter table public.transaction_photos drop constraint %I', c.conname);
  end loop;
end $$;
update public.transaction_photos set kind = 'cards_out'      where kind = 'items';
update public.transaction_photos set kind = 'payment_screen' where kind = 'payment';   -- never analyzed
alter table public.transaction_photos add column if not exists direction text;
update public.transaction_photos
   set direction = case when kind in ('cards_out', 'cash_out') then 'out' else 'in' end
 where direction is null;
alter table public.transaction_photos drop constraint if exists transaction_photos_kind_check;
alter table public.transaction_photos add constraint transaction_photos_kind_check
  check (kind in ('cards_out', 'cards_in', 'cash_out', 'cash_in', 'payment_screen'));
alter table public.transaction_photos drop constraint if exists transaction_photos_direction_check;
alter table public.transaction_photos add constraint transaction_photos_direction_check
  check (direction is null or direction in ('out', 'in'));

-- ── 2. snap_sales: type, cash both ways, link to the logged trade ─────────────
alter table public.snap_sales
  add column if not exists inferred_type           text not null default 'sale',
  add column if not exists type_confirmed          boolean not null default false,
  add column if not exists note_parse              jsonb,            -- A4 (note parsing), suggestions only
  add column if not exists cash_in                 numeric(12,2),    -- "You got $"  (dealer's point of view)
  add column if not exists cash_out                numeric(12,2),    -- "You paid $"
  add column if not exists dealer_txn_id           uuid references public.dealer_transactions(id) on delete set null,
  add column if not exists reversed_transaction_id uuid;             -- ledger row cancelled by a type change

-- A trade or buy can be saved with no money at all, so amount is only required for sales.
alter table public.snap_sales alter column amount drop not null;
do $$
declare c record;
begin
  for c in select conname from pg_constraint
            where conrelid = 'public.snap_sales'::regclass and contype = 'c'
              and pg_get_constraintdef(oid) ilike '%amount > %'
              and conname not in ('snap_sales_amount_check2') loop
    execute format('alter table public.snap_sales drop constraint %I', c.conname);
  end loop;
end $$;
alter table public.snap_sales drop constraint if exists snap_sales_amount_check2;
alter table public.snap_sales add constraint snap_sales_amount_check2 check (amount is null or amount > 0);
alter table public.snap_sales drop constraint if exists snap_sales_type_check;
alter table public.snap_sales add constraint snap_sales_type_check check (inferred_type in ('sale', 'buy', 'trade'));
alter table public.snap_sales drop constraint if exists snap_sales_sale_amount_check;
alter table public.snap_sales add constraint snap_sales_sale_amount_check check (inferred_type <> 'sale' or amount is not null);
alter table public.snap_sales drop constraint if exists snap_sales_cash_check;
alter table public.snap_sales add constraint snap_sales_cash_check
  check ((cash_in is null or cash_in >= 0) and (cash_out is null or cash_out >= 0));
create index if not exists snap_sales_dealer_txn_idx on public.snap_sales (dealer_txn_id);

-- ── 3. Organizer item counts: sales only (trades and buys never reach the ledger) ──
create or replace function public.show_sale_item_counts(p_show_id text)
returns table (client_sale_id uuid, items integer)
language sql stable security definer set search_path = public as $$
  select s.client_sale_id,
         coalesce(nullif((select count(*)::int from public.transaction_items ti where ti.sale_key = s.client_sale_id), 0),
                  s.item_count_hint, 1)
    from public.snap_sales s
   where s.show_id = p_show_id and s.voided_at is null and s.inferred_type = 'sale';
$$;
revoke all on function public.show_sale_item_counts(text) from public, anon;
grant execute on function public.show_sale_item_counts(text) to authenticated;

-- ── 4. Undo: also a "Done, no details needed" sale (unresolved_lot with no cards) ──
create or replace function public.void_snap_sale(p_client_sale_id uuid)
returns jsonb language plpgsql security invoker set search_path = public as $$
declare
  v_sale public.snap_sales;
  v_cols text;
begin
  if auth.uid() is null then return jsonb_build_object('error', 'not_signed_in'); end if;
  select * into v_sale from public.snap_sales
   where client_sale_id = p_client_sale_id and owner_id = auth.uid() for update;
  if not found then return jsonb_build_object('error', 'not_found'); end if;
  if v_sale.voided_at is not null then return jsonb_build_object('voided', true, 'already', true); end if;
  if v_sale.capture_status = 'complete'
     or (v_sale.capture_status = 'unresolved_lot'
         and exists (select 1 from public.transaction_items where sale_key = p_client_sale_id)) then
    return jsonb_build_object('error', 'resolved');
  end if;
  if now() - v_sale.created_at > interval '10 minutes' then return jsonb_build_object('error', 'undo_window_expired'); end if;

  update public.snap_sales set voided_at = now(), updated_at = now() where client_sale_id = p_client_sale_id;
  delete from public.transaction_items where sale_key = p_client_sale_id and owner_id = auth.uid();

  if v_sale.transaction_id is not null
     and not exists (select 1 from public.show_floor_transactions where voids_transaction_id = v_sale.transaction_id) then
    select string_agg(quote_ident(c.column_name), ', ' order by c.ordinal_position)
      into v_cols
      from information_schema.columns c
     where c.table_schema = 'public' and c.table_name = 'show_floor_transactions'
       and c.is_generated = 'NEVER' and c.is_identity = 'NO'
       and c.column_name not in ('id', 'created_at', 'sold_at', 'sold_price', 'client_sale_id', 'voids_transaction_id');
    execute format(
      'insert into public.show_floor_transactions (%1$s, sold_at, sold_price, voids_transaction_id)
       select %1$s, now(), -sold_price, id from public.show_floor_transactions where id = $1', v_cols)
      using v_sale.transaction_id;
  end if;
  return jsonb_build_object('voided', true);
end;
$$;
revoke all on function public.void_snap_sale(uuid) from public, anon;
grant execute on function public.void_snap_sale(uuid) to authenticated;


-- ── 5. Change a capture's type before it's confirmed ──────────────────────────
-- sale → trade/buy: the sale's ledger row (if written) gets a reversing row; its total becomes
--                   "You got $". Returns { ok, reversed }.
-- trade/buy → sale: needs a total (amount, else "You got $"), and is refused once a reversal has
--                   used the capture's id on the ledger. Returns { ok, needs_ledger: true }: the app
--                   then writes the ledger row as it does for any sale.
-- trade ↔ buy:      just the type.
create or replace function public.set_snap_capture_type(p_client_sale_id uuid, p_type text)
returns jsonb language plpgsql security invoker set search_path = public as $$
declare
  v public.snap_sales;
  v_cols text;
  v_reversed boolean := false;
  v_total numeric;
begin
  if auth.uid() is null then return jsonb_build_object('error', 'not_signed_in'); end if;
  if p_type not in ('sale', 'buy', 'trade') then return jsonb_build_object('error', 'bad_type'); end if;
  select * into v from public.snap_sales
   where client_sale_id = p_client_sale_id and owner_id = auth.uid() for update;
  if not found then return jsonb_build_object('error', 'not_found'); end if;
  if v.voided_at is not null then return jsonb_build_object('error', 'voided'); end if;
  if v.capture_status <> 'needs_review' then return jsonb_build_object('error', 'resolved'); end if;

  if p_type = v.inferred_type then
    update public.snap_sales set type_confirmed = true, updated_at = now() where client_sale_id = p_client_sale_id;
    return jsonb_build_object('ok', true);
  end if;

  if v.inferred_type = 'sale' then
    if v.transaction_id is not null
       and not exists (select 1 from public.show_floor_transactions where voids_transaction_id = v.transaction_id) then
      select string_agg(quote_ident(c.column_name), ', ' order by c.ordinal_position)
        into v_cols
        from information_schema.columns c
       where c.table_schema = 'public' and c.table_name = 'show_floor_transactions'
         and c.is_generated = 'NEVER' and c.is_identity = 'NO'
         and c.column_name not in ('id', 'created_at', 'sold_at', 'sold_price', 'client_sale_id', 'voids_transaction_id');
      execute format(
        'insert into public.show_floor_transactions (%1$s, sold_at, sold_price, voids_transaction_id)
         select %1$s, now(), -sold_price, id from public.show_floor_transactions where id = $1', v_cols)
        using v.transaction_id;
      v_reversed := true;
    end if;
    update public.snap_sales
       set inferred_type = p_type, type_confirmed = true,
           cash_in = coalesce(cash_in, amount), amount = null,
           reversed_transaction_id = coalesce(transaction_id, reversed_transaction_id), transaction_id = null,
           is_lot = false, updated_at = now()
     where client_sale_id = p_client_sale_id;
    return jsonb_build_object('ok', true, 'reversed', v_reversed);
  end if;

  if p_type = 'sale' then
    if v.reversed_transaction_id is not null then return jsonb_build_object('error', 'already_reversed'); end if;
    v_total := coalesce(v.amount, v.cash_in);
    if v_total is null or v_total <= 0 then return jsonb_build_object('error', 'amount_required'); end if;
    update public.snap_sales
       set inferred_type = 'sale', type_confirmed = true, amount = v_total, updated_at = now()
     where client_sale_id = p_client_sale_id;
    return jsonb_build_object('ok', true, 'needs_ledger', true, 'amount', v_total);
  end if;

  update public.snap_sales set inferred_type = p_type, type_confirmed = true, updated_at = now()
   where client_sale_id = p_client_sale_id;
  return jsonb_build_object('ok', true);
end;
$$;
revoke all on function public.set_snap_capture_type(uuid, text) from public, anon;
grant execute on function public.set_snap_capture_type(uuid, text) to authenticated;

commit;

-- ── Checks (run after) ──────────────────────────────────────────────────────
-- Photo kinds: every row is one of the five, with a direction.
--   select kind, direction, count(*) from transaction_photos group by 1, 2 order by 1;
-- Captures by type:
--   select inferred_type, capture_status, count(*) from snap_sales where voided_at is null group by 1, 2;
