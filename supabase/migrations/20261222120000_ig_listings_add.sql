-- Instagram listings, Phase 4: adding read items to the dealer's inventory.
-- Run after 20261221120000_ig_listings_reader.sql (and the cost tracking migration, for stock codes).
-- Re-runnable.
--
--   ig_import_add_items(p_item_ids uuid[], p_overrides jsonb)  (SECURITY DEFINER; the items' dealer, or the
--   service role for automatic listing). Per item:
--     1. A duplicate (same cert + grader, or for a raw card the same player / year / set / number / parallel, on an
--        unsold card of this dealer) gets the crop as its photo (only when it has none) and the caption price
--        (unless it's held, ordered or sold). Item → 'duplicate'.
--     2. Otherwise a new Available card: RC / Auto words move from the parallel to Features, "17/49" to
--        serial / print run, the crop is its photo, 'unidentified' (Needs details) when the item needed a look,
--        no price for lot-priced or unpriced items. Stock codes are assigned. Item → 'added'.
--   The GTCR stolen / lost check runs in netlify/functions/ig-import-add.js (the GTCR key stays in
--   gtcr-trust-check.js); a flagged card marks its item 'flagged' (trigger below), whatever flagged it.
--   Nothing is listed here (Phase 5).
--
-- Also: stock codes for a given dealer (_assign_stock_codes_for), so a job without a dealer session can assign them.
-- assign_stock_codes() / next_stock_code() keep their behavior and call the same code.

-- ── 1. Stock codes for a given dealer ───────────────────────────────────────
do $do$
begin
  if to_regclass('public.stock_code_counters') is null then
    raise notice 'stock_code_counters missing (cost tracking migration not run): cards from imports get no stock codes';
    return;
  end if;

  execute $f$
    create or replace function public._next_stock_code_for(p_owner uuid, p_prefix text)
    returns text language plpgsql security definer set search_path = public as $$
    declare v integer;
    begin
      if p_owner is null then raise exception 'no owner'; end if;
      insert into public.stock_code_counters (owner_id, prefix, next_value)
      values (p_owner, upper(p_prefix), 2)
      on conflict (owner_id, prefix)
        do update set next_value = public.stock_code_counters.next_value + 1
      returning next_value - 1 into v;
      return upper(p_prefix) || '-' || v;
    end $$;
  $f$;

  execute $f$
    create or replace function public._assign_stock_codes_for(p_seller uuid, p_ids uuid[])
    returns jsonb language plpgsql security definer set search_path = public as $$
    declare
      v_out  jsonb := '[]'::jsonb;
      v_card record;
      v_code text;
      v_tries int;
      v_rows  int;
    begin
      if p_seller is null then return jsonb_build_object('error', 'not_signed_in'); end if;
      for v_card in
        select i.id, i.item_type, i.grade::text as grade, t.ord
          from unnest(p_ids) with ordinality as t(id, ord)
          join public.inventory i on i.id = t.id
         where i.seller_id = p_seller and coalesce(i.stock_code, '') = ''
         order by t.ord
      loop
        v_tries := 0;
        loop
          v_tries := v_tries + 1;
          v_code := public._next_stock_code_for(p_seller, public.stock_code_prefix(v_card.item_type, v_card.grade));
          begin
            update public.inventory set stock_code = v_code
             where id = v_card.id and seller_id = p_seller and coalesce(stock_code, '') = '';
            get diagnostics v_rows = row_count;
            if v_rows = 0 then v_code := null; end if;   -- coded meanwhile by another call
            exit;
          exception when unique_violation then
            if v_tries > 500 then v_code := null; exit; end if;   -- give up on this card
          end;
        end loop;
        if v_code is not null then
          v_out := v_out || jsonb_build_object('id', v_card.id, 'stock_code', v_code);
        end if;
      end loop;
      return v_out;
    end $$;
  $f$;

  -- The public functions: same behavior as before, for the signed-in dealer only.
  execute $f$
    create or replace function public.next_stock_code(p_prefix text)
    returns text language plpgsql security definer set search_path = public as $$
    begin
      if auth.uid() is null then raise exception 'not signed in'; end if;
      return public._next_stock_code_for(auth.uid(), p_prefix);
    end $$;
  $f$;
  execute $f$
    create or replace function public.assign_stock_codes(p_ids uuid[])
    returns jsonb language plpgsql security definer set search_path = public as $$
    begin
      if auth.uid() is null then return jsonb_build_object('error', 'not_signed_in'); end if;
      return public._assign_stock_codes_for(auth.uid(), p_ids);
    end $$;
  $f$;

  execute 'revoke all on function public._next_stock_code_for(uuid, text) from public, anon, authenticated';
  execute 'revoke all on function public._assign_stock_codes_for(uuid, uuid[]) from public, anon, authenticated';
  execute 'grant execute on function public._assign_stock_codes_for(uuid, uuid[]) to service_role';
  execute 'revoke all on function public.next_stock_code(text) from public, anon';
  execute 'revoke all on function public.assign_stock_codes(uuid[]) from public, anon';
  execute 'grant execute on function public.next_stock_code(text) to authenticated, service_role';
  execute 'grant execute on function public.assign_stock_codes(uuid[]) to authenticated, service_role';
end $do$;

-- ── 2. Helpers ──────────────────────────────────────────────────────────────
-- The read parallel, with RC / Auto words moved to features and "17/49" or "/99" moved to serial / print run.
-- "Prospect Auto Green Lava /99" → parallel 'Prospect Green Lava', features {Auto}, print_run_size 99.
create or replace function public._ig_split_parallel(p text)
returns jsonb language plpgsql immutable as $$
declare
  t text := coalesce(p, '');
  v_feat text[] := '{}';
  v_serial text; v_run text; m text[];
begin
  m := regexp_match(t, '(\d{1,4})\s*/\s*(\d{1,5})');
  if m is not null then
    v_serial := m[1]; v_run := m[2];
    t := regexp_replace(t, '\d{1,4}\s*/\s*\d{1,5}', ' ');
  else
    m := regexp_match(t, '(^|\s)/\s*(\d{1,5})\M');
    if m is not null then
      v_run := m[2];
      t := regexp_replace(t, '(^|\s)/\s*\d{1,5}\M', ' ');
    end if;
  end if;
  if t ~* '\m(rc|rookie|rookie card)\M' then
    v_feat := v_feat || 'RC'::text;
    t := regexp_replace(t, '\m(rookie card|rookie|rc)\M', ' ', 'gi');
  end if;
  if t ~* '\m(auto|autos|autograph|autographs|autographed|signed|signature)\M' then
    v_feat := v_feat || 'Auto'::text;
    t := regexp_replace(t, '\m(autographed|autographs|autograph|autos|auto|signed|signature)\M', ' ', 'gi');
  end if;
  t := btrim(regexp_replace(t, '\s+', ' ', 'g'), ' -,/');
  if t ~* '^(base|none)?$' then t := null; end if;
  return jsonb_build_object('parallel', t, 'features', to_jsonb(v_feat),
    'serial_number', v_serial, 'print_run_size', v_run::int);
end $$;

-- Raw-card duplicate key: player, year, set, number, parallel (letters and digits only). Null without a
-- player, year and set.
create or replace function public._ig_raw_key(p_player text, p_year text, p_set text, p_number text, p_parallel text)
returns text language sql immutable as $$
  select case when nullif(regexp_replace(lower(coalesce(p_player, '')), '[^a-z0-9]', '', 'g'), '') is null
                or nullif(regexp_replace(coalesce(p_year, ''), '[^0-9]', '', 'g'), '') is null
                or nullif(regexp_replace(lower(coalesce(p_set, '')), '[^a-z0-9]', '', 'g'), '') is null then null
    else concat_ws('|',
      regexp_replace(lower(p_player), '[^a-z0-9]', '', 'g'),
      left(regexp_replace(p_year, '[^0-9]', '', 'g'), 4),
      regexp_replace(lower(p_set), '[^a-z0-9]', '', 'g'),
      regexp_replace(lower(coalesce(p_number, '')), '[^a-z0-9]', '', 'g'),
      regexp_replace(lower(coalesce(p_parallel, '')), '[^a-z0-9]', '', 'g')) end
$$;

-- Insert an inventory row with only the columns this table has (inventory was made in the dashboard).
create or replace function public._ig_inventory_insert(p_row jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_cols text; v_id uuid;
begin
  select string_agg(quote_ident(a.attname), ', ' order by a.attnum) into v_cols
    from pg_attribute a
   where a.attrelid = 'public.inventory'::regclass and a.attnum > 0 and not a.attisdropped
     and a.attgenerated = '' and p_row ? a.attname;
  execute format('insert into public.inventory (%s) select %s from jsonb_populate_record(null::public.inventory, $1) returning id',
                 v_cols, v_cols) into v_id using p_row;
  return v_id;
end $$;
revoke all on function public._ig_inventory_insert(jsonb) from public, anon, authenticated;

-- ── 3. Adding items ─────────────────────────────────────────────────────────
-- p_overrides: { "<item id>": { player, year, set, card_number, parallel, grader, grade, cert_number,
--   serial_number, print_run_size, features: [...], price_cents, title, new_copy } } — the dealer's edits in review.
--   "" clears a field; new_copy: true adds a new card even when it looks like one they have.
-- Returns { added: [{item_id, inventory_id, stock_code, needs_details}], duplicates: [{item_id, inventory_id,
--   photo_added, price_updated}], skipped: [{item_id, reason}], lots: [{lot_group, price_cents, inventory_ids}],
--   gtcr_check_ids: [...] } or { error }.
create or replace function public.ig_import_add_items(p_item_ids uuid[], p_overrides jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_service boolean := public._listing_is_service();
  v_seller uuid;
  v_ov jsonb := coalesce(p_overrides, '{}'::jsonb);
  v_vocab constant text[] := array['RC','Auto','Relic/Memorabilia','Patch','Refractor','1st Edition','Short Print'];
  v_fields constant text[] := array['player','year','set','card_number','parallel','grader','grade','cert_number',
                                    'serial_number','print_run_size','features','price_cents','title','new_copy'];
  it record; o jsonb; k text; f text;
  v_src_ok boolean; v_has_lstatus boolean;
  -- per item
  v_player text; v_year text; v_set text; v_num text; v_par text; v_grader text; v_grade text; v_cert text;
  v_serial text; v_run text; v_feat text[]; v_price bigint; v_title text; v_new_copy boolean; v_edited text[];
  sp jsonb; v_dup uuid; v_dup_row record; v_id uuid; v_key text; v_photo boolean; v_priced boolean;
  v_added jsonb := '[]'::jsonb; v_dups jsonb := '[]'::jsonb; v_skipped jsonb := '[]'::jsonb;
  v_new_ids uuid[] := '{}'; v_gtcr uuid[] := '{}'; v_imports uuid[] := '{}';
  v_lotmap jsonb := '{}'::jsonb; v_codes jsonb := '[]'::jsonb; v_lots jsonb := '[]'::jsonb;
  v_cap jsonb; v_lot jsonb;
begin
  if not v_service and v_uid is null then return jsonb_build_object('error', 'not_signed_in'); end if;
  if p_item_ids is null or cardinality(p_item_ids) = 0 then return jsonb_build_object('error', 'no_items'); end if;
  if cardinality(p_item_ids) > 200 then return jsonb_build_object('error', 'too_many', 'max', 200); end if;
  if jsonb_typeof(v_ov) <> 'object' then return jsonb_build_object('error', 'bad_overrides'); end if;

  -- Whose items: the signed-in dealer's own; the service role works on one dealer's items per call.
  if v_service then
    select min(seller_id::text)::uuid into v_seller from public.listing_import_items where id = any(p_item_ids);
    if (select count(distinct seller_id) from public.listing_import_items where id = any(p_item_ids)) > 1 then
      return jsonb_build_object('error', 'multiple_sellers');
    end if;
    if v_seller is null then return jsonb_build_object('error', 'not_found'); end if;
  else
    v_seller := v_uid;
  end if;

  -- Check every edit before writing anything.
  for k, o in select key, value from jsonb_each(v_ov) loop
    if jsonb_typeof(o) <> 'object' then return jsonb_build_object('error', 'bad_overrides', 'item_id', k); end if;
    for f in select jsonb_object_keys(o) loop
      if not f = any(v_fields) then return jsonb_build_object('error', 'bad_field', 'item_id', k, 'field', f); end if;
    end loop;
    if coalesce(o->>'year', '') <> '' and (o->>'year') !~ '^\d{4}(-\d{2,4})?$' then
      return jsonb_build_object('error', 'bad_year', 'item_id', k); end if;
    if coalesce(o->>'grade', '') <> '' and (o->>'grade') !~ '^\d{1,2}(\.\d)?$' then
      return jsonb_build_object('error', 'bad_grade', 'item_id', k); end if;
    if coalesce(o->>'print_run_size', '') <> '' and (o->>'print_run_size') !~ '^\d{1,6}$' then
      return jsonb_build_object('error', 'bad_print_run', 'item_id', k); end if;
    if o ? 'price_cents' and jsonb_typeof(o->'price_cents') <> 'null' and coalesce(o->>'price_cents', '') <> ''
       and ((o->>'price_cents') !~ '^\d{1,9}$' or (o->>'price_cents')::bigint > 10000000) then
      return jsonb_build_object('error', 'bad_price', 'item_id', k); end if;
    if o ? 'features' and jsonb_typeof(o->'features') <> 'array' then
      return jsonb_build_object('error', 'bad_features', 'item_id', k); end if;
    if o ? 'features' then
      for f in select value from jsonb_array_elements_text(o->'features') loop
        if not exists (select 1 from unnest(v_vocab) v where lower(v) = lower(btrim(f))) then
          return jsonb_build_object('error', 'bad_features', 'item_id', k, 'allowed', to_jsonb(v_vocab)); end if;
      end loop;
    end if;
  end loop;

  -- inventory.source was made in the dashboard: only say 'instagram' if the column takes it.
  v_src_ok := not exists (select 1 from pg_constraint where conrelid = 'public.inventory'::regclass and contype = 'c'
                            and pg_get_constraintdef(oid) ~ '\msource\M' and pg_get_constraintdef(oid) !~ 'instagram');
  v_has_lstatus := exists (select 1 from pg_attribute where attrelid = 'public.inventory'::regclass
                             and attname = 'listing_status' and not attisdropped);

  for it in
    select i.*, imp.caption_read as imp_caption_read, imp.status as imp_status
      from public.listing_import_items i
      join public.listing_imports imp on imp.id = i.import_id
     where i.id = any(p_item_ids)
     order by i.import_id, i.image_idx nulls last, i.created_at, i.id
     for update of i
  loop
    if it.seller_id <> v_seller then
      v_skipped := v_skipped || jsonb_build_object('item_id', it.id, 'reason', 'not_found'); continue;
    end if;
    if it.status not in ('pending', 'needs_look') then
      v_skipped := v_skipped || jsonb_build_object('item_id', it.id, 'reason', 'already_' || it.status); continue;
    end if;
    if it.imp_status not in ('ready', 'done') then
      v_skipped := v_skipped || jsonb_build_object('item_id', it.id, 'reason', 'not_read_yet'); continue;
    end if;

    o := coalesce(v_ov->(it.id::text), '{}'::jsonb);
    v_edited := '{}';
    v_player := it.player; v_year := it.year; v_set := it.card_set; v_num := it.card_number; v_par := it.parallel;
    v_grader := it.grader; v_grade := it.grade; v_cert := it.cert_number; v_title := null;
    v_serial := null; v_run := null; v_feat := '{}';
    v_price := case when it.price_source = 'caption_card' then it.price_cents end;
    -- Edits ("" clears).
    if o ? 'player' then v_player := nullif(btrim(o->>'player'), ''); end if;
    if o ? 'year' then v_year := nullif(btrim(o->>'year'), ''); end if;
    if o ? 'set' then v_set := nullif(btrim(o->>'set'), ''); end if;
    if o ? 'card_number' then v_num := nullif(btrim(o->>'card_number'), ''); end if;
    if o ? 'parallel' then v_par := nullif(btrim(o->>'parallel'), ''); end if;
    if o ? 'grader' then v_grader := nullif(btrim(o->>'grader'), ''); end if;
    if o ? 'grade' then v_grade := nullif(btrim(o->>'grade'), ''); end if;
    if o ? 'cert_number' then v_cert := nullif(regexp_replace(o->>'cert_number', '\s', '', 'g'), ''); end if;
    if o ? 'title' then v_title := nullif(btrim(o->>'title'), ''); end if;
    if o ? 'price_cents' then v_price := nullif(nullif(o->>'price_cents', ''), '0')::bigint; end if;
    v_new_copy := coalesce((o->>'new_copy')::boolean, false);
    select coalesce(array_agg(x), '{}') into v_edited from (
      select x from unnest(array['player','year','set','card_number','parallel','grader','grade','cert_number',
                                 'serial_number','print_run_size','features','price_cents','title']) x where o ? x) s;

    -- Split the parallel; edited features / serial / print run win.
    sp := public._ig_split_parallel(v_par);
    v_par := sp->>'parallel';
    select coalesce(array_agg(x), '{}') into v_feat from jsonb_array_elements_text(sp->'features') x;
    v_serial := sp->>'serial_number'; v_run := sp->>'print_run_size';
    if o ? 'features' then
      select coalesce(array_agg(v), '{}') into v_feat from unnest(v_vocab) v
       where exists (select 1 from jsonb_array_elements_text(o->'features') e where lower(btrim(e)) = lower(v));
    end if;
    if o ? 'serial_number' then v_serial := nullif(btrim(o->>'serial_number'), ''); end if;
    if o ? 'print_run_size' then v_run := nullif(btrim(o->>'print_run_size'), ''); end if;
    v_cert := nullif(regexp_replace(coalesce(v_cert, ''), '\s', '', 'g'), '');
    if v_grader ~* '^(raw|ungraded|none)$' then v_grader := null; end if;
    if v_grader is null then v_grade := null; v_cert := null; end if;
    v_title := coalesce(v_title, nullif(concat_ws(' ', v_year, v_set, v_player, v_par,
      case when 'Auto' = any(v_feat) then 'Auto' end, case when 'RC' = any(v_feat) then 'RC' end,
      case when v_run is not null then coalesce(v_serial, '') || '/' || v_run end), ''));

    -- 1. Duplicate of a card they already have?
    v_dup := null;
    if not v_new_copy then
      if v_grader is not null and v_cert is not null then
        select id into v_dup from public.inventory
         where seller_id = v_seller and coalesce(status, '') <> 'Sold'
           and upper(regexp_replace(coalesce(cert_number, ''), '\s', '', 'g')) = upper(v_cert)
           and upper(coalesce(grader, '')) = upper(v_grader)
         order by created_at limit 1;
      elsif v_grader is null then
        v_key := public._ig_raw_key(v_player, v_year, v_set, v_num, v_par);
        if v_key is not null then
          select id into v_dup from public.inventory inv
           where seller_id = v_seller and coalesce(status, '') <> 'Sold'
             and coalesce(cert_number, '') = '' and coalesce(grader, '') in ('', 'Raw', 'raw')
             and coalesce(item_type, 'card') = 'card'
             and public._ig_raw_key(inv.player, inv.year::text, inv.card_set, inv.card_number,
                                    public._ig_split_parallel(inv.parallel)->>'parallel') = v_key
           order by created_at limit 1;
        end if;
      end if;
    end if;

    if v_dup is not null then
      select * into v_dup_row from public.inventory where id = v_dup for update;
      v_photo := false; v_priced := false;
      if it.crop_capture_id is not null and v_dup_row.primary_capture_id is null then
        update public.inventory set primary_capture_id = it.crop_capture_id, image_source = 'seller' where id = v_dup;
        v_photo := true;
      end if;
      if it.crop_capture_id is not null then
        update public.card_captures set inventory_id = v_dup, status = 'attached'
         where id = it.crop_capture_id and seller_id = v_seller and inventory_id is null;
      end if;
      if v_price is not null and not (v_has_lstatus and coalesce(to_jsonb(v_dup_row)->>'listing_status', '') in ('reserved', 'sold')) then
        update public.inventory set price = v_price / 100.0 where id = v_dup and price is distinct from v_price / 100.0;
        v_priced := found;
      end if;
      update public.listing_import_items set status = 'duplicate', inventory_id = v_dup, edited_fields = v_edited,
             decided_at = now(), decided_by = case when v_service then 'auto' else 'dealer' end, updated_at = now()
       where id = it.id;
      v_dups := v_dups || jsonb_build_object('item_id', it.id, 'inventory_id', v_dup, 'photo_added', v_photo, 'price_updated', v_priced);
      v_imports := v_imports || it.import_id;
      continue;
    end if;

    -- 2. A new card.
    v_id := gen_random_uuid();
    perform public._ig_inventory_insert(jsonb_strip_nulls(jsonb_build_object(
      'id', v_id, 'seller_id', v_seller, 'card_title', coalesce(v_title, ''), 'player', v_player, 'year', v_year,
      'card_set', v_set, 'card_number', v_num, 'parallel', v_par, 'grader', v_grader, 'grade', v_grade,
      'cert_number', v_cert, 'catalog_card_id', it.catalog_card_id,
      'price', coalesce(v_price, 0) / 100.0, 'status', 'Available', 'item_type', 'card',
      'features', case when cardinality(v_feat) > 0 then to_jsonb(v_feat) end,
      'serial_number', v_serial, 'print_run_size', v_run,
      'fingerprint', case when v_grader is not null and v_cert is not null
                          then upper(regexp_replace(v_grader || '-' || v_cert, '\s', '', 'g')) end,
      'primary_capture_id', it.crop_capture_id,
      'image_source', case when it.crop_capture_id is not null then 'seller' end,
      'identification_status', case when it.status = 'needs_look' then 'unidentified' end,
      'source', case when v_src_ok then 'instagram' end)));
    if it.crop_capture_id is not null then
      update public.card_captures set inventory_id = v_id, status = 'attached'
       where id = it.crop_capture_id and seller_id = v_seller;
    end if;
    update public.listing_import_items set status = 'added', inventory_id = v_id, edited_fields = v_edited,
           decided_at = now(), decided_by = case when v_service then 'auto' else 'dealer' end, updated_at = now()
     where id = it.id;
    v_new_ids := v_new_ids || v_id;
    v_imports := v_imports || it.import_id;
    if v_grader is not null and v_cert is not null then v_gtcr := v_gtcr || v_id; end if;
    v_added := v_added || jsonb_build_object('item_id', it.id, 'inventory_id', v_id,
                                             'needs_details', it.status = 'needs_look', 'priced', v_price is not null);
    -- Lot-priced cards: one price for the group, never split.
    if it.price_source = 'caption_lot' and it.lot_group is not null and not (o ? 'price_cents') then
      v_lotmap := jsonb_set(v_lotmap, array[it.import_id::text || ':' || it.lot_group],
        coalesce(v_lotmap->(it.import_id::text || ':' || it.lot_group), '[]'::jsonb) || to_jsonb(v_id));
    end if;
  end loop;

  -- Stock codes for the new cards.
  if cardinality(v_new_ids) > 0 and to_regprocedure('public._assign_stock_codes_for(uuid,uuid[])') is not null then
    execute 'select public._assign_stock_codes_for($1, $2)' into v_codes using v_seller, v_new_ids;
    if jsonb_typeof(v_codes) = 'array' then
      select coalesce(jsonb_agg(a || jsonb_build_object('stock_code',
               (select c->>'stock_code' from jsonb_array_elements(v_codes) c where c->>'id' = a->>'inventory_id'))), '[]'::jsonb)
        into v_added from jsonb_array_elements(v_added) a;
    end if;
  end if;

  -- Lots, with the caption's lot price ("List as a bundle at $X" in review).
  for k, v_lot in select key, value from jsonb_each(v_lotmap) loop
    select caption_read into v_cap from public.listing_imports where id = split_part(k, ':', 1)::uuid;
    v_lots := v_lots || jsonb_build_object('import_id', split_part(k, ':', 1), 'lot_group', split_part(k, ':', 2)::int,
      'price_cents', (select (l->>'price_cents')::bigint from jsonb_array_elements(coalesce(v_cap->'lots', '[]'::jsonb)) l
                        where l->>'group' = split_part(k, ':', 2) limit 1),
      'inventory_ids', v_lot);
  end loop;

  -- An import with nothing left to decide is done.
  update public.listing_imports imp set status = 'done', updated_at = now()
   where imp.id = any(v_imports) and imp.status = 'ready'
     and not exists (select 1 from public.listing_import_items x where x.import_id = imp.id and x.status in ('pending', 'needs_look'));

  return jsonb_strip_nulls(jsonb_build_object('added', v_added, 'duplicates', v_dups, 'skipped', v_skipped,
    'lots', case when jsonb_array_length(v_lots) > 0 then v_lots end,
    'gtcr_check_ids', case when cardinality(v_gtcr) > 0 then to_jsonb(v_gtcr) end));
end $$;
revoke all on function public.ig_import_add_items(uuid[], jsonb) from public, anon;
grant execute on function public.ig_import_add_items(uuid[], jsonb) to authenticated, service_role;

-- ── 4. A stolen / lost report on a card from an import marks its item ───────
-- Whatever sets the flag (the add check, a publish check, the daily recheck), the item says why.
create or replace function public._ig_item_flag_sync()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.trust_flag = 'flagged' and old.trust_flag is distinct from 'flagged' then
    update public.listing_import_items set status = 'flagged', reason = 'Stolen or lost report', updated_at = now()
     where inventory_id = new.id and status in ('added', 'listed', 'duplicate');
  end if;
  return new;
end $$;
drop trigger if exists inv_ig_item_flag on public.inventory;
create trigger inv_ig_item_flag after update of trust_flag on public.inventory
  for each row execute function public._ig_item_flag_sync();

-- Check: should return 5
select count(*) from pg_proc where proname in ('ig_import_add_items', '_ig_split_parallel', '_ig_raw_key',
  '_ig_inventory_insert', '_ig_item_flag_sync');
