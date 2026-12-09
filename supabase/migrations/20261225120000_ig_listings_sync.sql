-- Instagram posts to listings, Phase 6: keeping listings in sync with the post.
-- Run after 20261223120000_ig_listings_review.sql. Re-runnable.
--
-- A daily job (ig-listing-source-check.js) checks tagged posts whose cards were added or listed:
--   * post deleted (Instagram oEmbed says it doesn't exist) → active listings taken down (never deleted),
--     notice "Your post was deleted…" with Re-list;
--   * caption now says a card sold → that card's listing taken down, notice "Log the sale?";
--   * caption has a new price → asking price updated, unless the card is held / ordered / sold or the dealer
--     changed the price since the import; notice "Price updated from your post";
--   * a card sold on CardShow or at the table while the post still shows it → reminder "Mark your Instagram post sold".
-- Nothing is marked sold automatically. Uploads and shares have no post to check.
--
-- Check query at the bottom returns 6.

-- ── Delist as a given dealer (service role only) ─────────────────────────────
-- delist_listings()'s body, for a given dealer, with an optional reason kept in listing_events.detail.
create or replace function public._delist_listings_as(p_seller uuid, p_ids uuid[], p_actor_type text, p_actor_id text,
                                                      p_reason text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_ok uuid[] := '{}'; v_skip jsonb := '[]'::jsonb; r record;
begin
  if p_seller is null then raise exception 'not_signed_in'; end if;
  if p_ids is null or cardinality(p_ids) = 0 then return jsonb_build_object('ok', true, 'delisted', '[]'::jsonb, 'skipped', '[]'::jsonb); end if;
  perform set_config('cardshow.listing_fn', 'on', true);
  for r in select * from public.inventory where id = any(p_ids) and seller_id = p_seller order by id for update loop
    if r.listing_status in ('reserved','sold') then
      v_skip := v_skip || jsonb_build_object('id', r.id, 'reason', r.listing_status);
    else
      if r.listing_status = 'active' then
        update public.inventory set listing_status = 'delisted' where id = r.id;
        perform public._listing_log(array[r.id], p_seller, 'delisted', 'active', 'delisted', null, p_actor_type, p_actor_id,
          case when p_reason is not null then jsonb_build_object('reason', p_reason) end);
      end if;
      v_ok := v_ok || r.id;
    end if;
  end loop;
  select v_skip || coalesce(jsonb_agg(jsonb_build_object('id', x, 'reason', 'not_found')), '[]'::jsonb) into v_skip
    from unnest(p_ids) x where not exists (select 1 from public.inventory i where i.id = x and i.seller_id = p_seller);
  perform set_config('cardshow.listing_fn', 'off', true);
  return jsonb_build_object('ok', true, 'delisted', to_jsonb(v_ok), 'skipped', v_skip);
end $$;
revoke all on function public._delist_listings_as(uuid, uuid[], text, text, text) from public, anon, authenticated;
grant execute on function public._delist_listings_as(uuid, uuid[], text, text, text) to service_role;

create or replace function public.delist_listings(p_ids uuid[])
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'not_signed_in'; end if;
  return public._delist_listings_as(v_uid, p_ids, 'dealer', v_uid::text, null);
end $$;
revoke all on function public.delist_listings(uuid[]) from public, anon;
grant execute on function public.delist_listings(uuid[]) to authenticated;

-- ── Columns ──────────────────────────────────────────────────────────────────
alter table public.listing_import_items
  add column if not exists synced_price_cents integer,      -- the last price the sync wrote onto the card
  add column if not exists price_synced_at timestamptz;
alter table public.listing_imports
  add column if not exists caption_changed_at timestamptz;

-- ── Notices (Needs you) ──────────────────────────────────────────────────────
create table if not exists public.listing_import_notices (
  id            uuid primary key default gen_random_uuid(),
  seller_id     uuid not null references public.sellers(id) on delete cascade,
  import_id     uuid not null references public.listing_imports(id) on delete cascade,
  kind          text not null check (kind in ('post_deleted', 'post_sold', 'price_updated', 'mark_post_sold')),
  inventory_ids uuid[] not null default '{}',
  detail        jsonb,
  dismissed_at  timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (import_id, kind)
);
create index if not exists listing_import_notices_seller_idx on public.listing_import_notices (seller_id) where dismissed_at is null;
alter table public.listing_import_notices enable row level security;
drop policy if exists listing_import_notices_read_own on public.listing_import_notices;
create policy listing_import_notices_read_own on public.listing_import_notices for select to authenticated
  using (seller_id = auth.uid());
revoke all on public.listing_import_notices from anon;
revoke insert, update, delete on public.listing_import_notices from authenticated;
grant select on public.listing_import_notices to authenticated;
grant all on public.listing_import_notices to service_role;

-- Adds cards to a notice (opens it again if it was dismissed and new cards came in).
create or replace function public._ig_notice_add(p_import uuid, p_kind text, p_ids uuid[], p_detail jsonb default null)
returns void language plpgsql security definer set search_path = public as $$
declare v_seller uuid; v_old uuid[];
begin
  if p_ids is null or cardinality(p_ids) = 0 then return; end if;
  select seller_id into v_seller from public.listing_imports where id = p_import;
  if v_seller is null then return; end if;
  select inventory_ids into v_old from public.listing_import_notices where import_id = p_import and kind = p_kind;
  insert into public.listing_import_notices (seller_id, import_id, kind, inventory_ids, detail)
  values (v_seller, p_import, p_kind, (select array_agg(distinct x) from unnest(p_ids) x), p_detail)
  on conflict (import_id, kind) do update
    set inventory_ids = (select array_agg(distinct x) from unnest(listing_import_notices.inventory_ids || excluded.inventory_ids) x),
        detail = coalesce(listing_import_notices.detail, '{}'::jsonb) || coalesce(excluded.detail, '{}'::jsonb),
        dismissed_at = case when listing_import_notices.inventory_ids @> excluded.inventory_ids
                            then listing_import_notices.dismissed_at end,
        updated_at = now();
end $$;
revoke all on function public._ig_notice_add(uuid, text, uuid[], jsonb) from public, anon, authenticated;

-- A card linked to the import (added, listed or a duplicate it updated), not flagged.
create or replace function public._ig_sync_cards(p_import uuid)
returns table (item_id uuid, inventory_id uuid) language sql stable security definer set search_path = public as $$
  select it.id, it.inventory_id from public.listing_import_items it
   where it.import_id = p_import and it.inventory_id is not null and it.status in ('added', 'listed', 'duplicate')
$$;
revoke all on function public._ig_sync_cards(uuid) from public, anon, authenticated;

-- Reminder for cards sold on CardShow or at the table while the post still shows them for sale.
create or replace function public._ig_sync_sold_reminder(p_import uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_ids uuid[]; v_skip uuid[];
begin
  if exists (select 1 from public.listing_imports where id = p_import and (sold_marked_at is not null or source_deleted_at is not null)) then
    return;
  end if;
  select coalesce(array_agg(inventory_ids), '{}') into v_skip from (
    select unnest(inventory_ids) as inventory_ids from public.listing_import_notices where import_id = p_import and kind = 'post_sold') s;
  select array_agg(c.inventory_id) into v_ids
    from public._ig_sync_cards(p_import) c join public.inventory i on i.id = c.inventory_id
   where (i.status = 'Sold' or i.listing_status = 'sold') and coalesce(to_jsonb(i)->>'payment_method', '') <> 'Trade'
     and not (c.inventory_id = any(v_skip));
  perform public._ig_notice_add(p_import, 'mark_post_sold', v_ids, null);
end $$;
revoke all on function public._ig_sync_sold_reminder(uuid) from public, anon, authenticated;

-- ── Service role: the daily job ──────────────────────────────────────────────
-- Tagged posts (last 90 days) with cards added or listed, not known deleted, not checked in the last 20 hours.
create or replace function public.ig_sync_due_service(p_limit integer default 40)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public._listing_is_service() then raise exception 'not_allowed'; end if;
  return coalesce((
    select jsonb_agg(x order by x->>'checked' nulls first) from (
      select jsonb_build_object(
        'id', li.id, 'seller_id', li.seller_id, 'source', li.source, 'external_id', li.external_id,
        'permalink', li.permalink, 'caption_hash', li.caption_hash, 'checked', li.source_checked_at,
        'items', (select coalesce(jsonb_agg(jsonb_build_object(
            'id', it.id, 'inventory_id', it.inventory_id, 'status', it.status, 'image_idx', it.image_idx, 'box', it.box,
            'player', it.player, 'year', it.year, 'card_set', it.card_set, 'card_number', it.card_number,
            'parallel', it.parallel, 'grader', it.grader, 'grade', it.grade)
            order by it.image_idx nulls last, (it.box->>1)::numeric nulls last, (it.box->>0)::numeric nulls last, it.created_at, it.id), '[]'::jsonb)
          from public.listing_import_items it where it.import_id = li.id and it.status <> 'rejected')
      ) as x
      from public.listing_imports li
      where li.source in ('ig_tag', 'ig_connected')
        and li.created_at > now() - interval '90 days'
        and li.source_deleted_at is null
        and (li.external_id is not null or li.permalink is not null)
        and (li.source_checked_at is null or li.source_checked_at < now() - interval '20 hours')
        and exists (select 1 from public._ig_sync_cards(li.id))
      order by li.source_checked_at nulls first, li.created_at
      limit greatest(1, least(coalesce(p_limit, 40), 200))
    ) s), '[]'::jsonb);
end $$;
revoke all on function public.ig_sync_due_service(integer) from public, anon, authenticated;
grant execute on function public.ig_sync_due_service(integer) to service_role;

-- The post is still up and its caption didn't change (or couldn't be read).
create or replace function public.ig_sync_checked_service(p_import uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public._listing_is_service() then raise exception 'not_allowed'; end if;
  update public.listing_imports set source_checked_at = now(), updated_at = now() where id = p_import;
  if not found then return jsonb_build_object('error', 'not_found'); end if;
  perform public._ig_sync_sold_reminder(p_import);
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.ig_sync_checked_service(uuid) from public, anon, authenticated;
grant execute on function public.ig_sync_checked_service(uuid) to service_role;

-- The post is gone: listings taken down, cards kept, notice for the dealer. Runs once.
create or replace function public.ig_sync_post_deleted_service(p_import uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_imp public.listing_imports; v_active uuid[]; v_res jsonb; v_down uuid[];
begin
  if not public._listing_is_service() then raise exception 'not_allowed'; end if;
  select * into v_imp from public.listing_imports where id = p_import for update;
  if v_imp.id is null then return jsonb_build_object('error', 'not_found'); end if;
  if v_imp.source_deleted_at is not null then return jsonb_build_object('ok', true, 'already', true, 'delisted', 0); end if;
  select array_agg(i.id) into v_active from public._ig_sync_cards(p_import) c join public.inventory i on i.id = c.inventory_id
   where i.listing_status = 'active';
  if v_active is not null then
    v_res := public._delist_listings_as(v_imp.seller_id, v_active, 'system', 'ig_source_check', 'source_deleted');
    select array_agg(x::uuid) into v_down from jsonb_array_elements_text(v_res->'delisted') x;
  end if;
  update public.listing_imports set source_deleted_at = now(), source_checked_at = now(), updated_at = now() where id = p_import;
  perform public._ig_notice_add(p_import, 'post_deleted', v_down, null);
  return jsonb_build_object('ok', true, 'delisted', coalesce(cardinality(v_down), 0));
end $$;
revoke all on function public.ig_sync_post_deleted_service(uuid) from public, anon, authenticated;
grant execute on function public.ig_sync_post_deleted_service(uuid) to service_role;

-- The caption changed. p_items: [{item_id, sold: bool, price_cents: int|null}] from re-reading it.
-- p_post_sold: the whole post now says sold. Returns what changed.
create or replace function public.ig_sync_caption_service(p_import uuid, p_caption text, p_caption_read jsonb,
                                                          p_items jsonb, p_post_sold boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_imp public.listing_imports; e jsonb; it public.listing_import_items; c record;
  v_sold uuid[] := '{}'; v_down uuid[]; v_priced uuid[] := '{}'; v_res jsonb;
  v_new bigint; v_base bigint; v_detail jsonb := '{}'::jsonb; v_cur bigint;
begin
  if not public._listing_is_service() then raise exception 'not_allowed'; end if;
  select * into v_imp from public.listing_imports where id = p_import for update;
  if v_imp.id is null then return jsonb_build_object('error', 'not_found'); end if;

  update public.listing_imports
     set caption = left(p_caption, 2200),
         caption_hash = case when p_caption is not null then encode(sha256(convert_to(p_caption, 'UTF8')), 'hex') end,
         caption_read = coalesce(p_caption_read, caption_read), caption_changed_at = now(),
         source_checked_at = now(),
         sold_marked_at = case when coalesce(p_post_sold, false) then coalesce(sold_marked_at, now()) else sold_marked_at end,
         updated_at = now()
   where id = p_import;

  for c in select s.item_id, s.inventory_id, i.status as card_status, i.listing_status, i.price,
                  coalesce(to_jsonb(i)->>'payment_method', '') as pay
             from public._ig_sync_cards(p_import) s join public.inventory i on i.id = s.inventory_id loop
    select * into it from public.listing_import_items where id = c.item_id;
    select value into e from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) where value->>'item_id' = c.item_id::text limit 1;
    if c.card_status = 'Sold' or c.listing_status = 'sold' then continue; end if;   -- already sold: nothing to do

    if coalesce(p_post_sold, false) or coalesce((e->>'sold')::boolean, false) then
      v_sold := v_sold || c.inventory_id;
      continue;
    end if;

    v_new := case when coalesce(e->>'price_cents', '') ~ '^\d{1,9}$' then (e->>'price_cents')::bigint end;
    if v_new is null or v_new <= 0 or v_new > 10000000 then continue; end if;
    if c.listing_status = 'reserved' then continue; end if;                         -- held or ordered
    if 'price_cents' = any(it.edited_fields) then continue; end if;                  -- the dealer set it in review
    v_base := coalesce(it.synced_price_cents, case when it.price_source = 'caption_card' then it.price_cents end, 0);
    v_cur := round(coalesce(c.price, 0) * 100);
    if v_cur <> v_base then continue; end if;                                        -- the dealer changed it since
    if v_new = v_cur then continue; end if;
    update public.inventory set price = v_new / 100.0 where id = c.inventory_id;
    update public.listing_import_items set synced_price_cents = v_new, price_synced_at = now(), updated_at = now()
     where id = c.item_id;
    v_priced := v_priced || c.inventory_id;
    v_detail := v_detail || jsonb_build_object(c.inventory_id::text, jsonb_build_object('from_cents', v_cur, 'to_cents', v_new, 'at', now()));
  end loop;

  if cardinality(v_sold) > 0 then
    v_res := public._delist_listings_as(v_imp.seller_id, v_sold, 'system', 'ig_source_check', 'caption_sold');
    select array_agg(x::uuid) into v_down from jsonb_array_elements_text(v_res->'delisted') x;
    -- Prompt for every card the caption says sold (listed or not), so the dealer can log the sale.
    perform public._ig_notice_add(p_import, 'post_sold', v_sold, null);
  end if;
  if cardinality(v_priced) > 0 then
    perform public._ig_notice_add(p_import, 'price_updated', v_priced, v_detail);
  end if;
  perform public._ig_sync_sold_reminder(p_import);
  return jsonb_build_object('ok', true, 'sold', cardinality(v_sold), 'delisted', coalesce(cardinality(v_down), 0),
                            'priced', cardinality(v_priced));
end $$;
revoke all on function public.ig_sync_caption_service(uuid, text, jsonb, jsonb, boolean) from public, anon, authenticated;
grant execute on function public.ig_sync_caption_service(uuid, text, jsonb, jsonb, boolean) to service_role;

-- ── Dealer ───────────────────────────────────────────────────────────────────
-- Open notices, newest first, with each card's state.
create or replace function public.ig_sync_notices()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'not_signed_in'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', n.id, 'import_id', n.import_id, 'kind', n.kind, 'detail', n.detail, 'created_at', n.created_at,
      'updated_at', n.updated_at, 'permalink', li.permalink, 'posted_at', li.posted_at,
      'cards', (select coalesce(jsonb_agg(jsonb_build_object(
          'id', i.id, 'title', i.card_title, 'price', i.price, 'status', i.status, 'listing_status', i.listing_status,
          'stock_code', to_jsonb(i)->>'stock_code') order by i.card_title), '[]'::jsonb)
        from public.inventory i where i.id = any(n.inventory_ids) and i.seller_id = v_uid)
    ) order by n.updated_at desc)
    from public.listing_import_notices n join public.listing_imports li on li.id = n.import_id
    where n.seller_id = v_uid and n.dismissed_at is null), '[]'::jsonb);
end $$;
revoke all on function public.ig_sync_notices() from public, anon;
grant execute on function public.ig_sync_notices() to authenticated;

create or replace function public.ig_sync_notice_dismiss(p_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'not_signed_in'; end if;
  update public.listing_import_notices set dismissed_at = now(), updated_at = now()
   where id = p_id and seller_id = v_uid and dismissed_at is null;
  if not found then return jsonb_build_object('error', 'not_found'); end if;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.ig_sync_notice_dismiss(uuid) from public, anon;
grant execute on function public.ig_sync_notice_dismiss(uuid) to authenticated;

-- Re-list the cards a "post deleted" notice took down; the notice closes when nothing is left to list.
create or replace function public.ig_sync_relist(p_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); n public.listing_import_notices; v_res jsonb;
begin
  if v_uid is null then raise exception 'not_signed_in'; end if;
  select * into n from public.listing_import_notices where id = p_id and seller_id = v_uid;
  if n.id is null then return jsonb_build_object('error', 'not_found'); end if;
  if n.kind <> 'post_deleted' then return jsonb_build_object('error', 'bad_kind'); end if;
  v_res := public._publish_listings_as(v_uid, n.inventory_ids, 'dealer', v_uid::text);
  update public.listing_import_notices set dismissed_at = now(), updated_at = now() where id = p_id;
  return v_res;
end $$;
revoke all on function public.ig_sync_relist(uuid) from public, anon;
grant execute on function public.ig_sync_relist(uuid) to authenticated;

-- Check: returns 6.
select count(*) as ig_sync_functions from pg_proc
 where pronamespace = 'public'::regnamespace
   and proname in ('_delist_listings_as', 'ig_sync_due_service', 'ig_sync_caption_service', 'ig_sync_post_deleted_service',
                   'ig_sync_notices', 'ig_sync_relist');
