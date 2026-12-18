-- X stack sales, Phase 6: keeping it in sync (see CLAUDE.md "Phase 6" under "X stack sales").
-- Run after 20270103120000_x_stacks_invoices.sql and 20261225120000_ig_listings_sync.sql. Re-runnable.
--
-- 1. Deleted posts: x_sync_due_service() lists X imports in sales that are live (or in their grace hours) and weren't
--    checked in the last 20 hours; x-stack-source-check.js looks their post ids up on X once a day. A deleted post goes
--    through ig_sync_post_deleted_service() (Instagram Phase 6): untaken listings come down, cards stay in inventory,
--    the seller gets a "post deleted" notice with Re-list. Taken cards (held for a stack) stay with their buyer.
--    x_sync_checked_service() marks the rest as checked.
-- 2. Sold elsewhere: nothing new. A sold card isn't a public listing, so it leaves the hub and search at once, and a
--    take on it ends (20261231120000).
-- 3. Sale end: stack_events_end_service() (5-minute job) handles each stack sale once, when it ends:
--    - cards nobody took stay listed, unless the seller's after-sale setting is 'take_down' (set_after_sale());
--    - every open stack with cards in it gets one end_reminder to the seller and one to the buyer.
-- 4. ig_sync_notices() adds the import's source, so the app can say "X post" or "Instagram post".
-- Nothing here posts to X.

begin;

-- ── 1. Columns ───────────────────────────────────────────────────────────────
alter table public.stack_events add column if not exists end_processed_at timestamptz;

alter table public.seller_house_rules add column if not exists after_sale text not null default 'keep';
alter table public.seller_house_rules drop constraint if exists seller_house_rules_after_sale_check;
alter table public.seller_house_rules add constraint seller_house_rules_after_sale_check
  check (after_sale in ('keep', 'take_down'));

alter table public.stack_notices drop constraint if exists stack_notices_kind_check;
alter table public.stack_notices add constraint stack_notices_kind_check
  check (kind in ('take','take_confirmed','invoice_requested','released','ended','end_reminder'));
create unique index if not exists stack_notices_end_reminder_once
  on public.stack_notices (stack_id, to_whom) where kind = 'end_reminder';

-- ── 2. Deleted posts ─────────────────────────────────────────────────────────
-- X imports with cards on CardShow, in a sale that's live or in its grace hours, not known deleted, not checked in
-- 20 hours. Oldest check first. → [{id, seller_id, x_post_id, permalink, event_id}]
create or replace function public.x_sync_due_service(p_limit integer default 300)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public._xs_is_service() then raise exception 'service_only'; end if;
  return coalesce((
    select jsonb_agg(x) from (
      select jsonb_build_object('id', li.id, 'seller_id', li.seller_id, 'x_post_id', li.x_post_id,
                                'permalink', li.permalink, 'event_id', li.event_id, 'checked', li.source_checked_at) as x
        from public.listing_imports li
        join public.stack_events e on e.id = li.event_id
       where li.x_post_id is not null
         and li.source_deleted_at is null
         and e.status <> 'draft'
         and now() >= e.starts_at
         and now() < e.ends_at + make_interval(hours => e.grace_hours)
         and (li.source_checked_at is null or li.source_checked_at < now() - interval '20 hours')
         and exists (select 1 from public._ig_sync_cards(li.id))
       order by li.source_checked_at nulls first, li.created_at
       limit greatest(1, least(coalesce(p_limit, 300), 1000))) q), '[]'::jsonb);
end $$;

-- The posts are still up (or X couldn't say): checked now, looked at again tomorrow.
create or replace function public.x_sync_checked_service(p_ids uuid[])
returns integer language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  if not public._xs_is_service() then raise exception 'service_only'; end if;
  update public.listing_imports set source_checked_at = now(), updated_at = now()
   where id = any(coalesce(p_ids, '{}')) and x_post_id is not null;
  get diagnostics n = row_count;
  return n;
end $$;

-- ── 3. After-sale setting ────────────────────────────────────────────────────
-- 'keep': cards nobody took stay listed on the storefront (default). 'take_down': they come off sale when it ends.
create or replace function public.set_after_sale(p_value text) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not public._xs_is_seller() then return jsonb_build_object('error', 'not_a_seller'); end if;
  if coalesce(p_value, '') not in ('keep', 'take_down') then return jsonb_build_object('error', 'bad_field', 'field', 'after_sale'); end if;
  update public.seller_house_rules set after_sale = p_value, updated_at = now() where seller_id = auth.uid();
  if not found then return jsonb_build_object('error', 'rules_needed'); end if;
  return jsonb_build_object('ok', true, 'after_sale', p_value);
end $$;

-- As 20261228120000, plus after_sale (the seller's own setting; not part of the public rules).
create or replace function public.my_house_rules() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare r public.seller_house_rules;
begin
  if not public._xs_is_seller() then return jsonb_build_object('error', 'not_a_seller'); end if;
  select * into r from public.seller_house_rules where seller_id = auth.uid();
  return jsonb_build_object('rules', public._xs_rules_json(r), 'payment_kinds', public._xs_payment_kinds(auth.uid()),
                            'after_sale', coalesce(r.after_sale, 'keep'));
end $$;

-- ── 4. Sale end ──────────────────────────────────────────────────────────────
-- Each published stack sale once, after it ends (or was ended early). Sales that ended over 30 days ago are skipped.
create or replace function public.stack_events_end_service()
returns jsonb language plpgsql security definer set search_path = public as $$
declare e public.stack_events; s record; st public.stacks; v_res jsonb;
        n_events int := 0; n_down int := 0; n_remind int := 0;
begin
  if not public._xs_is_service() then raise exception 'service_only'; end if;
  for e in select * from public.stack_events
            where kind = 'stack' and status <> 'draft' and end_processed_at is null
              and (status = 'ended' or ends_at <= now())
              and ends_at > now() - interval '30 days'
            order by ends_at for update skip locked loop
    -- Cards nobody took, for sellers who want them off sale.
    for s in select i.seller_id, array_agg(i.id) as ids
               from public.stack_event_listings sel
               join public.inventory i on i.id = sel.inventory_id
               join public.seller_house_rules h on h.seller_id = i.seller_id and h.after_sale = 'take_down'
              where sel.event_id = e.id and i.listing_status = 'active'
              group by i.seller_id loop
      v_res := public._delist_listings_as(s.seller_id, s.ids, 'system', 'x_event_end', 'event_ended');
      n_down := n_down + jsonb_array_length(coalesce(v_res->'delisted', '[]'::jsonb));
    end loop;
    -- One reminder per open stack and side.
    for st in select * from public.stacks x
               where x.event_id = e.id and x.status = 'open'
                 and exists (select 1 from public.stack_items it where it.stack_id = x.id and it.status = 'held') loop
      if not exists (select 1 from public.stack_notices where stack_id = st.id and kind = 'end_reminder') then
        perform public._stack_notice(st.id, 'end_reminder', 'dealer');
        perform public._stack_notice(st.id, 'end_reminder', 'buyer');
        n_remind := n_remind + 1;
      end if;
    end loop;
    update public.stack_events set end_processed_at = now() where id = e.id;
    n_events := n_events + 1;
  end loop;
  return jsonb_build_object('events', n_events, 'delisted', n_down, 'reminders', n_remind);
end $$;

-- ── 5. Notices say where the post was ────────────────────────────────────────
-- As 20261225120000, plus 'source' (ig_tag, x_hashtag, …).
create or replace function public.ig_sync_notices()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'not_signed_in'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', n.id, 'import_id', n.import_id, 'kind', n.kind, 'detail', n.detail, 'created_at', n.created_at,
      'updated_at', n.updated_at, 'permalink', li.permalink, 'posted_at', li.posted_at, 'source', li.source,
      'cards', (select coalesce(jsonb_agg(jsonb_build_object(
          'id', i.id, 'title', i.card_title, 'price', i.price, 'status', i.status, 'listing_status', i.listing_status,
          'stock_code', to_jsonb(i)->>'stock_code') order by i.card_title), '[]'::jsonb)
        from public.inventory i where i.id = any(n.inventory_ids) and i.seller_id = v_uid)
    ) order by n.updated_at desc)
    from public.listing_import_notices n join public.listing_imports li on li.id = n.import_id
    where n.seller_id = v_uid and n.dismissed_at is null), '[]'::jsonb);
end $$;

-- ── Grants ───────────────────────────────────────────────────────────────────
revoke all on function public.x_sync_due_service(integer) from public, anon, authenticated;
revoke all on function public.x_sync_checked_service(uuid[]) from public, anon, authenticated;
revoke all on function public.stack_events_end_service() from public, anon, authenticated;
grant execute on function public.x_sync_due_service(integer) to service_role;
grant execute on function public.x_sync_checked_service(uuid[]) to service_role;
grant execute on function public.stack_events_end_service() to service_role;
revoke all on function public.set_after_sale(text) from public, anon;
grant execute on function public.set_after_sale(text) to authenticated;
revoke all on function public.my_house_rules() from public, anon;
grant execute on function public.my_house_rules() to authenticated;
revoke all on function public.ig_sync_notices() from public, anon;
grant execute on function public.ig_sync_notices() to authenticated;

commit;

-- Check: should return 4.
-- select count(*) from pg_proc where pronamespace = 'public'::regnamespace
--    and proname in ('x_sync_due_service','x_sync_checked_service','set_after_sale','stack_events_end_service');
