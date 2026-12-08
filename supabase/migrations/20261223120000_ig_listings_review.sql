-- Instagram listings Phase 5: review inbox and listing. Re-runnable.
-- Run after 20261222120000_ig_listings_add.sql (and the marketplace listing / photo / show pages migrations).
-- See CLAUDE.md "Instagram posts to listings" → "Phase 5".
--
-- 1. listing_imports.summary_sent_at / auto_listed_at (the automatic-listing summary email is sent once).
-- 2. _publish_listings_as(seller, ids, actor_type, actor_id): publish_listings() for one dealer, callable by the
--    service role for automatic listing. publish_listings() is now a wrapper (same checks, same results).
-- 3. ig_review_imports(): the dealer's imports waiting for review, with their items (the inbox).
-- 4. ig_import_reject_items(ids, reason): "Not a card" / "Skip" (item rejected).
-- 5. ig_import_list_items(ids): put added cards on sale with the dealer's listing defaults and what the caption
--    said (offers, shipping, pickup show), then list them through _publish_listings_as.
-- 6. Automatic listing (pilot): ig_import_auto_list_ok_service(import), ig_import_summary_claim_service /
--    ig_import_summary_release_service.

begin;

-- ── 1. Columns ────────────────────────────────────────────────────────────────
alter table public.listing_imports
  add column if not exists summary_sent_at timestamptz,
  add column if not exists auto_listed_at timestamptz;

-- ── 2. Publish for one dealer ─────────────────────────────────────────────────
-- Same body as publish_listings() (20261129120000), for a given dealer. Not callable from the app.
create or replace function public._publish_listings_as(p_seller uuid, p_ids uuid[], p_actor_type text, p_actor_id text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_ok uuid[] := '{}'; v_skip jsonb := '[]'::jsonb; r record; v_why text;
begin
  if p_seller is null then raise exception 'not_signed_in'; end if;
  if p_ids is null or cardinality(p_ids) = 0 then return jsonb_build_object('ok', true, 'published', '[]'::jsonb, 'skipped', '[]'::jsonb); end if;
  if cardinality(p_ids) > 1000 then raise exception 'too_many'; end if;
  perform set_config('cardshow.listing_fn', 'on', true);
  for r in select i.*, to_jsonb(i) j from public.inventory i
            where i.id = any(p_ids) and i.seller_id = p_seller order by i.id for update loop
    v_why := case
      when r.status = 'Sold' or r.listing_status = 'sold' then 'sold'
      when r.listing_status = 'reserved' then 'reserved'
      when r.j->>'trust_flag' in ('flagged','disputed') then 'trust_flag'
      when r.j->>'identification_status' = 'unidentified' then 'needs_details'
      when coalesce(r.price, 0) <= 0 then 'no_price'
      else public._listing_image_state(r.j) end;
    if v_why is not null then
      v_skip := v_skip || jsonb_build_object('id', r.id, 'reason', v_why);
    else
      if r.listing_status <> 'active' then
        update public.inventory set listing_status = 'active' where id = r.id;
        perform public._listing_log(array[r.id], p_seller, 'published', r.listing_status, 'active', null,
                                    coalesce(p_actor_type, 'dealer'), coalesce(p_actor_id, p_seller::text), null);
      end if;
      v_ok := v_ok || r.id;
    end if;
  end loop;
  select v_skip || coalesce(jsonb_agg(jsonb_build_object('id', x, 'reason', 'not_found')), '[]'::jsonb) into v_skip
    from unnest(p_ids) x where not exists (select 1 from public.inventory i where i.id = x and i.seller_id = p_seller);
  perform set_config('cardshow.listing_fn', 'off', true);
  return jsonb_build_object('ok', true, 'published', to_jsonb(v_ok), 'skipped', v_skip);
end $$;
revoke all on function public._publish_listings_as(uuid, uuid[], text, text) from public, anon, authenticated;
grant execute on function public._publish_listings_as(uuid, uuid[], text, text) to service_role;

create or replace function public.publish_listings(p_ids uuid[])
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'not_signed_in'; end if;
  return public._publish_listings_as(v_uid, p_ids, 'dealer', v_uid::text);
end $$;
revoke all on function public.publish_listings(uuid[]) from public, anon;
grant execute on function public.publish_listings(uuid[]) to authenticated;

-- ── 3. The review inbox ───────────────────────────────────────────────────────
-- Imports that have cards waiting (status 'ready'), newest first, with every item. Photos come as storage
-- paths in the dealer's own card-captures folder (the app signs them).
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
        select jsonb_build_object(
          'id', imp.id, 'source', imp.source, 'permalink', imp.permalink, 'posted_at', imp.posted_at,
          'created_at', imp.created_at, 'caption', left(imp.caption, 600), 'caption_read', imp.caption_read,
          'error', imp.error,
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
            from public.listing_import_items i where i.import_id = imp.id), '[]'::jsonb)) x
          from public.listing_imports imp
         where imp.seller_id = v_uid and imp.status = 'ready'
         order by imp.created_at desc
         limit greatest(1, least(coalesce(p_limit, 30), 100))) s), '[]'::jsonb));
end $$;
revoke all on function public.ig_review_imports(int) from public, anon;
grant execute on function public.ig_review_imports(int) to authenticated;

-- ── 4. Not a card / Skip ──────────────────────────────────────────────────────
create or replace function public._ig_import_close_done(p_imports uuid[]) returns void
language sql security definer set search_path = public as $$
  update public.listing_imports imp set status = 'done', updated_at = now()
   where imp.id = any(p_imports) and imp.status = 'ready'
     and not exists (select 1 from public.listing_import_items x where x.import_id = imp.id and x.status in ('pending', 'needs_look'))
$$;
revoke all on function public._ig_import_close_done(uuid[]) from public, anon, authenticated;

create or replace function public.ig_import_reject_items(p_item_ids uuid[], p_reason text default 'skipped')
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_ids uuid[]; v_imports uuid[];
begin
  if v_uid is null then return jsonb_build_object('error', 'not_signed_in'); end if;
  if p_reason not in ('not_a_card', 'skipped') then return jsonb_build_object('error', 'bad_reason'); end if;
  if p_item_ids is null or cardinality(p_item_ids) = 0 then return jsonb_build_object('error', 'no_items'); end if;
  if cardinality(p_item_ids) > 200 then return jsonb_build_object('error', 'too_many', 'max', 200); end if;
  with u as (
    update public.listing_import_items set status = 'rejected',
           reason = case p_reason when 'not_a_card' then 'Not a card' else 'Skipped' end,
           decided_at = now(), decided_by = 'dealer', updated_at = now()
     where id = any(p_item_ids) and seller_id = v_uid and status in ('pending', 'needs_look', 'flagged')
    returning id, import_id)
  select coalesce(array_agg(id), '{}'), coalesce(array_agg(distinct import_id), '{}') into v_ids, v_imports from u;
  perform public._ig_import_close_done(v_imports);
  return jsonb_build_object('ok', true, 'rejected', to_jsonb(v_ids),
    'skipped', (select coalesce(jsonb_agg(x), '[]'::jsonb) from unnest(p_item_ids) x where not x = any(v_ids)));
end $$;
revoke all on function public.ig_import_reject_items(uuid[], text) from public, anon;
grant execute on function public.ig_import_reject_items(uuid[], text) to authenticated;

-- ── 5. Put added cards on sale ────────────────────────────────────────────────
-- For items already added (status added or duplicate). Each card gets, when it isn't on sale yet:
--   accepts_offers  the caption's answer (OBO / firm), else the dealer's default
--   sale_modes      the dealer's defaults (ship / local_pickup); a caption that says shipping adds ship,
--                   a caption pickup show adds local_pickup
--   shipping        "shipped" / "ships free" in the caption = free; else the dealer's flat price (none = ask)
--   pickup show     the caption's show, else the default pickup show (only shows the dealer is still in)
-- then _publish_listings_as. A card already on sale (a duplicate) keeps its settings. Offer rules apply as usual.
-- Returns { listed: [{item_id, inventory_id}], not_listed: [{item_id, inventory_id, reason}] }.
create or replace function public.ig_import_list_items(p_item_ids uuid[]) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_service boolean := public._listing_is_service();
  v_seller uuid; d public.dealer_listing_defaults; it record; inv record;
  v_offers boolean; v_ship boolean; v_pickup boolean; v_modes text[]; v_flat int; v_show text; v_ship_note text;
  v_ids uuid[] := '{}'; v_items jsonb := '{}'::jsonb; res jsonb; v_listed jsonb := '[]'::jsonb; v_not jsonb := '[]'::jsonb;
  s jsonb; v_pub uuid[];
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

  for it in select * from public.listing_import_items
             where id = any(p_item_ids) and seller_id = v_seller order by created_at, id for update loop
    if it.status not in ('added', 'duplicate', 'listed') or it.inventory_id is null then
      v_not := v_not || jsonb_build_object('item_id', it.id, 'reason', 'not_added'); continue;
    end if;
    select id, listing_status, status into inv from public.inventory where id = it.inventory_id and seller_id = v_seller for update;
    if inv.id is null then
      v_not := v_not || jsonb_build_object('item_id', it.id, 'reason', 'not_found'); continue;
    end if;
    if coalesce(inv.listing_status, 'draft') in ('draft', 'delisted') and coalesce(inv.status, '') <> 'Sold' then
      v_offers := coalesce(it.accepts_offers, d.accepts_offers, true);
      v_ship_note := it.caption_notes->>'shipping';
      v_ship := coalesce(d.ship, true) or v_ship_note is not null;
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
      v_flat := case when not v_ship then null when v_ship_note = 'included' then 0 else d.flat_shipping_cents end;
      update public.inventory
         set accepts_offers = v_offers, sale_modes = v_modes,
             shipping_options = case when v_flat is not null then jsonb_build_object('flat_cents', v_flat) end,
             pickup_show_id = v_show
       where id = inv.id;
    end if;
    v_ids := v_ids || inv.id;
    v_items := v_items || jsonb_build_object(inv.id::text, it.id);
  end loop;

  if cardinality(v_ids) > 0 then
    res := public._publish_listings_as(v_seller, v_ids, case when v_service then 'system' else 'dealer' end,
                                       case when v_service then 'ig_auto_list' else v_seller::text end);
    select coalesce(array_agg((x)::uuid), '{}') into v_pub from jsonb_array_elements_text(res->'published') x;
    update public.listing_import_items set status = 'listed', updated_at = now()
     where seller_id = v_seller and inventory_id = any(v_pub) and id = any(p_item_ids) and status in ('added', 'duplicate');
    select coalesce(jsonb_agg(jsonb_build_object('item_id', v_items->>(p::text), 'inventory_id', p)), '[]'::jsonb)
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

-- ── 6. Automatic listing (pilot) ─────────────────────────────────────────────
-- May this import list cards by itself? The pilot switch, the dealer's auto-list toggle (verified, opted in),
-- and for an upload / share / assistant import, "List when ready" ticked on it.
create or replace function public.ig_import_auto_list_ok_service(p_import_id uuid) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare r public.listing_imports;
begin
  if not public._listing_is_service() and current_user in ('anon', 'authenticated') then raise exception 'service_only'; end if;
  select * into r from public.listing_imports where id = p_import_id;
  if r.id is null or r.status <> 'ready' or r.auto_listed_at is not null then return false; end if;
  if not public._ig_list_when_ready_ok(r.seller_id) then return false; end if;
  if r.source in ('upload', 'share', 'mcp') and not r.list_when_ready then return false; end if;
  return true;
end $$;
revoke all on function public.ig_import_auto_list_ok_service(uuid) from public, anon, authenticated;
grant execute on function public.ig_import_auto_list_ok_service(uuid) to service_role;

-- Claims the summary email for one import (once ever). Returns the dealer and the counts, or null when it was
-- already sent or there's nothing to say. ig_import_summary_release_service puts it back if sending failed.
create or replace function public.ig_import_summary_claim_service(p_import_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r public.listing_imports; v_email text; v_name text; v_listed int; v_look int; v_added int;
begin
  if not public._listing_is_service() and current_user in ('anon', 'authenticated') then raise exception 'service_only'; end if;
  update public.listing_imports set summary_sent_at = now(), auto_listed_at = coalesce(auto_listed_at, now())
   where id = p_import_id and summary_sent_at is null returning * into r;
  if r.id is null then return null; end if;
  select count(*) filter (where status = 'listed'),
         count(*) filter (where status in ('pending', 'needs_look', 'flagged')),
         count(*) filter (where status in ('added', 'duplicate'))
    into v_listed, v_look, v_added from public.listing_import_items where import_id = r.id;
  select u.email, coalesce(nullif(s.display_name, ''), s.handle) into v_email, v_name
    from public.sellers s left join auth.users u on u.id = s.id where s.id = r.seller_id;
  return jsonb_build_object('import_id', r.id, 'seller_id', r.seller_id, 'email', v_email, 'name', v_name,
    'permalink', r.permalink, 'listed', v_listed, 'need_look', v_look, 'added_not_listed', v_added);
end $$;
revoke all on function public.ig_import_summary_claim_service(uuid) from public, anon, authenticated;
grant execute on function public.ig_import_summary_claim_service(uuid) to service_role;

create or replace function public.ig_import_summary_release_service(p_import_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public._listing_is_service() and current_user in ('anon', 'authenticated') then raise exception 'service_only'; end if;
  update public.listing_imports set summary_sent_at = null where id = p_import_id;
end $$;
revoke all on function public.ig_import_summary_release_service(uuid) from public, anon, authenticated;
grant execute on function public.ig_import_summary_release_service(uuid) to service_role;

commit;

-- Check (run after): returns 6.
-- select count(*) from pg_proc where proname in ('_publish_listings_as', 'ig_review_imports', 'ig_import_reject_items',
--   'ig_import_list_items', 'ig_import_auto_list_ok_service', 'ig_import_summary_claim_service');
