-- Instagram listings Phase 7: pilot metrics for the platform owner, and the gate for automatic listing.
-- Run after 20261225120000_ig_listings_sync.sql (and the Show Directory migration, for is_platform_admin()).
-- Re-runnable.
--
-- 1. listing_import_items.cert_check ('ok' | 'wrong') + cert_checked_at: the platform owner's answer for a listed
--    graded card that may have gone up with the wrong cert.
-- 2. Settings ig_auto_list_gate_reviewed (200) and ig_auto_list_gate_pct (0.95).
-- 3. ig_pilot_metrics(): totals, per dealer, usage against the limits, the gate, and the cert cards to check.
--    "Matched" = the reader's clear match (identification.state 'matched' and, for a slab, a cert number read).
--    "Reviewed" = a matched card the dealer added (added / listed / duplicate / flagged) or turned away as
--    "Not a card". "Unchanged" = added without editing player, year, set or grade.
--    "To check" = a card from a post that was listed, is graded, and whose cert on the card now differs from the
--    cert that was read (and the dealer didn't edit the cert in review): a sign it went up with the wrong one.
-- 4. ig_pilot_cert_check(item, 'ok' | 'wrong' | null).
-- 5. ig_pilot_set_auto_list(on): turns the pilot switch (marketplace_settings.ig_auto_list_enabled) on only
--    when the gate is met; off always works. Turning it off also turns off every dealer's auto_list.
-- 6. ig_pilot_exclude_seller(seller, exclude): leaves a dealer (a test account) out of every pilot number and the gate.
--    Stored in marketplace_settings.ig_pilot_excluded_sellers (a list of seller ids). Usage numbers stay platform-wide.
-- All of these are platform owner only. Added 2026-12-09 after the first run; re-running the file is safe.

alter table public.listing_import_items
  add column if not exists cert_check text check (cert_check in ('ok', 'wrong')),
  add column if not exists cert_checked_at timestamptz;

insert into public.marketplace_settings (key, value) values
  ('ig_auto_list_gate_reviewed', '200'::jsonb),
  ('ig_auto_list_gate_pct', '0.95'::jsonb)
on conflict (key) do nothing;
insert into public.marketplace_settings (key, value) values ('ig_pilot_excluded_sellers', '[]'::jsonb)
on conflict (key) do nothing;

create or replace function public._ig_pilot_excluded(p_seller uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public._listing_setting('ig_pilot_excluded_sellers', '[]'::jsonb) ? p_seller::text, false)
$$;
revoke all on function public._ig_pilot_excluded(uuid) from public, anon, authenticated;

create or replace function public._ig_cert_norm(p text) returns text
language sql immutable as $$ select nullif(upper(regexp_replace(coalesce(p, ''), '[^A-Za-z0-9]', '', 'g')), '') $$;

-- One row per item with what the metrics need.
create or replace function public._ig_pilot_items()
returns table (item_id uuid, import_id uuid, seller_id uuid, status text, matched boolean, reviewed boolean,
               unchanged boolean, any_edit boolean, needs_look boolean, priced boolean, decided_by text,
               rejected_reason text, listed boolean, post_to_list_minutes numeric, cert_suspect boolean,
               cert_check text, inventory_id uuid)
language sql stable security definer set search_path = public as $$
  select it.id, it.import_id, it.seller_id, it.status,
         m.matched,
         m.matched and (it.status in ('added', 'listed', 'duplicate', 'flagged')
                        or (it.status = 'rejected' and it.reason = 'Not a card')),
         m.matched and it.status in ('added', 'listed', 'duplicate', 'flagged')
           and not (it.edited_fields && array['player', 'year', 'set', 'grade']),
         coalesce(array_length(it.edited_fields, 1), 0) > 0,
         not m.matched,
         it.price_source <> 'none',
         it.decided_by,
         case when it.status = 'rejected' then it.reason end,
         inv.listed_at is not null and it.status in ('listed', 'added', 'duplicate'),
         case when inv.listed_at is not null and it.status in ('listed', 'added', 'duplicate')
                   and inv.listed_at >= coalesce(li.posted_at, li.created_at)
              then round(extract(epoch from inv.listed_at - coalesce(li.posted_at, li.created_at)) / 60.0, 1) end,
         inv.listed_at is not null
           and nullif(btrim(coalesce(inv.grader, it.grader, '')), '') is not null
           and lower(coalesce(inv.grader, it.grader)) <> 'raw'
           and not ('cert_number' = any(it.edited_fields))
           and public._ig_cert_norm(it.cert_number) is not null
           and public._ig_cert_norm(inv.cert_number) is distinct from public._ig_cert_norm(it.cert_number),
         it.cert_check,
         it.inventory_id
    from public.listing_import_items it
    join public.listing_imports li on li.id = it.import_id
    left join public.inventory inv on inv.id = it.inventory_id
    cross join lateral (select coalesce(it.identification->>'state', '') = 'matched'
                               and not (nullif(btrim(coalesce(it.grader, '')), '') is not null
                                        and lower(it.grader) <> 'raw'
                                        and public._ig_cert_norm(it.cert_number) is null) as matched) m
   where not public._ig_pilot_excluded(it.seller_id)
$$;
revoke all on function public._ig_pilot_items() from public, anon, authenticated;

create or replace function public._ig_pilot_gate() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_need int := public._ig_setting_int('ig_auto_list_gate_reviewed', 200);
  v_pct numeric := coalesce((public._listing_setting('ig_auto_list_gate_pct', '0.95'::jsonb))::text::numeric, 0.95);
  v_rev int; v_unch int; v_wrong int; v_open int;
begin
  select count(*) filter (where reviewed), count(*) filter (where unchanged),
         count(*) filter (where cert_check = 'wrong'),
         count(*) filter (where cert_suspect and cert_check is null)
    into v_rev, v_unch, v_wrong, v_open
    from public._ig_pilot_items();
  return jsonb_build_object(
    'reviewed', v_rev, 'reviewed_needed', v_need,
    'unchanged', v_unch, 'unchanged_pct', case when v_rev > 0 then round(v_unch::numeric / v_rev, 4) end,
    'pct_needed', v_pct,
    'wrong_cert', v_wrong, 'cert_to_check', v_open,
    'met', v_rev >= v_need and v_rev > 0 and v_unch::numeric / v_rev >= v_pct and v_wrong = 0 and v_open = 0);
end $$;
revoke all on function public._ig_pilot_gate() from public, anon, authenticated;

create or replace function public.ig_pilot_metrics(p_days int default null) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  v_since timestamptz := case when p_days is null or p_days <= 0 then null else now() - make_interval(days => p_days) end;
  v_today date := public._ig_today();
  v_month date := date_trunc('month', (now() at time zone 'America/Los_Angeles'))::date;
  v jsonb; v_dealers jsonb; v_totals jsonb; v_usage jsonb; v_suspects jsonb; v_imports jsonb;
begin
  if not public.is_platform_admin() then return jsonb_build_object('error', 'platform_owner_only'); end if;

  -- Imports in range.
  perform set_config('client_min_messages', 'warning', true);
  drop table if exists _igp_imp; drop table if exists _igp_it;
  create temp table _igp_imp on commit drop as
    select * from public.listing_imports
     where (v_since is null or created_at >= v_since) and not public._ig_pilot_excluded(seller_id);
  create temp table _igp_it on commit drop as
    select p.* from public._ig_pilot_items() p join _igp_imp i on i.id = p.import_id;

  select jsonb_build_object(
      'imports', (select count(*) from _igp_imp),
      'by_status', coalesce((select jsonb_object_agg(status, n) from (select status, count(*) n from _igp_imp group by status) s), '{}'),
      'by_source', coalesce((select jsonb_object_agg(source, n) from (select source, count(*) n from _igp_imp group by source) s), '{}'),
      'images', coalesce((select sum(image_count) from _igp_imp), 0),
      'items', (select count(*) from _igp_it),
      'matched', (select count(*) from _igp_it where matched),
      'needs_look', (select count(*) from _igp_it where needs_look),
      'priced', (select count(*) from _igp_it where priced),
      'reviewed', (select count(*) from _igp_it where reviewed),
      'unchanged', (select count(*) from _igp_it where unchanged),
      'any_edit', (select count(*) from _igp_it where any_edit and status in ('added', 'listed', 'duplicate', 'flagged')),
      'added', (select count(*) from _igp_it where status in ('added', 'listed', 'duplicate', 'flagged')),
      'listed', (select count(*) from _igp_it where listed),
      'auto_listed', (select count(*) from _igp_it where listed and decided_by = 'auto'),
      'not_a_card', (select count(*) from _igp_it where rejected_reason = 'Not a card'),
      'skipped', (select count(*) from _igp_it where rejected_reason = 'Skipped'),
      'open', (select count(*) from _igp_it where status in ('pending', 'needs_look')),
      'flagged', (select count(*) from _igp_it where status = 'flagged'),
      'median_post_to_list_minutes', (select percentile_cont(0.5) within group (order by post_to_list_minutes)
                                        from _igp_it where post_to_list_minutes is not null),
      'failed_reasons', coalesce((select jsonb_agg(jsonb_build_object('error', error, 'n', n) order by n desc)
                                    from (select coalesce(error, 'Unknown') error, count(*) n from _igp_imp
                                           where status = 'failed' group by 1 order by 2 desc limit 5) f), '[]'))
    into v_totals;

  select coalesce(jsonb_agg(d order by (d->>'excluded')::boolean, (d->>'imports')::int desc, d->>'handle'), '[]') into v_dealers from (
    select jsonb_build_object(
      'seller_id', s.id, 'handle', s.handle, 'display_name', s.display_name,
      'instagram', a.username, 'verified_at', a.verified_at, 'opt_in', coalesce(a.listing_opt_in, false),
      'auto_list', coalesce(a.auto_list, false), 'revoked', a.revoked_at is not null,
      'excluded', public._ig_pilot_excluded(s.id),
      'imports', (select count(*) from _igp_imp i where i.seller_id = s.id),
      'images', coalesce((select sum(image_count) from _igp_imp i where i.seller_id = s.id), 0),
      'images_today', coalesce((select sum(image_count) from public.listing_imports i
                                  where i.seller_id = s.id and i.quota_day = v_today), 0),
      'failed', (select count(*) from _igp_imp i where i.seller_id = s.id and i.status = 'failed'),
      'items', (select count(*) from _igp_it t where t.seller_id = s.id),
      'matched', (select count(*) from _igp_it t where t.seller_id = s.id and t.matched),
      'needs_look', (select count(*) from _igp_it t where t.seller_id = s.id and t.needs_look),
      'priced', (select count(*) from _igp_it t where t.seller_id = s.id and t.priced),
      'reviewed', (select count(*) from _igp_it t where t.seller_id = s.id and t.reviewed),
      'unchanged', (select count(*) from _igp_it t where t.seller_id = s.id and t.unchanged),
      'listed', (select count(*) from _igp_it t where t.seller_id = s.id and t.listed),
      'open', (select count(*) from _igp_it t where t.seller_id = s.id and t.status in ('pending', 'needs_look')),
      'median_post_to_list_minutes', (select percentile_cont(0.5) within group (order by post_to_list_minutes)
                                         from _igp_it t where t.seller_id = s.id and t.post_to_list_minutes is not null),
      'last_import_at', (select max(created_at) from public.listing_imports i where i.seller_id = s.id)) d
      from public.sellers s
      left join lateral (select * from public.dealer_social_accounts x
                          where x.seller_id = s.id and x.platform = 'instagram'
                          order by (x.revoked_at is null) desc, x.created_at desc limit 1) a on true
     where a.id is not null or exists (select 1 from public.listing_imports i where i.seller_id = s.id)
  ) q;

  v_usage := jsonb_build_object(
    'month', v_month,
    'cardsight_calls', coalesce((select cardsight_calls from public.ig_import_usage where month = v_month), 0),
    'cardsight_cap', public._ig_setting_int('ig_import_cardsight_monthly', 250),
    'claude_images', coalesce((select claude_images from public.ig_import_usage where month = v_month), 0),
    'images_today', coalesce((select sum(image_count) from public.listing_imports where quota_day = v_today), 0),
    'platform_daily_cap', public._ig_setting_int('ig_import_platform_daily_images', 1000),
    'dealer_daily_cap', public._ig_setting_int('ig_import_dealer_daily_images', 100),
    'waiting_for_limit', (select count(*) from public.listing_imports where status = 'received' and not_before > now()));

  -- Cards to check for a wrong cert (all time, not just the range).
  select coalesce(jsonb_agg(x order by x->>'listed_at' desc), '[]') into v_suspects from (
    select jsonb_build_object(
      'item_id', it.id, 'cert_check', it.cert_check, 'handle', s.handle,
      'title', inv.card_title, 'grader', coalesce(inv.grader, it.grader), 'grade', coalesce(inv.grade::text, it.grade),
      'cert_read', it.cert_number, 'cert_now', inv.cert_number, 'listed_at', inv.listed_at,
      'listing_status', inv.listing_status, 'permalink', li.permalink) x
      from public._ig_pilot_items() p
      join public.listing_import_items it on it.id = p.item_id
      join public.listing_imports li on li.id = it.import_id
      join public.sellers s on s.id = it.seller_id
      left join public.inventory inv on inv.id = it.inventory_id
     where p.cert_suspect or p.cert_check is not null
     limit 200) q;

  select coalesce(jsonb_agg(x order by x->>'created_at' desc), '[]') into v_imports from (
    select jsonb_build_object('id', i.id, 'handle', s.handle, 'source', i.source, 'status', i.status,
                              'intent', i.intent, 'images', i.image_count, 'error', i.error, 'permalink', i.permalink,
                              'created_at', i.created_at, 'posted_at', i.posted_at, 'read_at', i.read_at,
                              'items', (select count(*) from _igp_it t where t.import_id = i.id),
                              'listed', (select count(*) from _igp_it t where t.import_id = i.id and t.listed)) x
      from _igp_imp i join public.sellers s on s.id = i.seller_id
     order by i.created_at desc limit 30) q;

  return jsonb_build_object('ok', true, 'days', p_days, 'generated_at', now(),
    'totals', v_totals, 'dealers', v_dealers, 'usage', v_usage, 'gate', public._ig_pilot_gate(),
    'cert_checks', v_suspects, 'recent_imports', v_imports,
    'pilot_switch', public._ig_auto_list_available(),
    'flags_hint', 'IG_LISTINGS_ENABLED / IG_AUTO_LIST_ENABLED are Netlify settings and are not visible here');
end $$;
revoke all on function public.ig_pilot_metrics(int) from public, anon;
grant execute on function public.ig_pilot_metrics(int) to authenticated;

create or replace function public.ig_pilot_cert_check(p_item uuid, p_result text) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
begin
  if not public.is_platform_admin() then return jsonb_build_object('error', 'platform_owner_only'); end if;
  if p_result is not null and p_result not in ('ok', 'wrong') then return jsonb_build_object('error', 'bad_result'); end if;
  update public.listing_import_items
     set cert_check = p_result, cert_checked_at = case when p_result is null then null else now() end
   where id = p_item;
  if not found then return jsonb_build_object('error', 'not_found'); end if;
  return jsonb_build_object('ok', true, 'gate', public._ig_pilot_gate());
end $$;
revoke all on function public.ig_pilot_cert_check(uuid, text) from public, anon;
grant execute on function public.ig_pilot_cert_check(uuid, text) to authenticated;

create or replace function public.ig_pilot_set_auto_list(p_on boolean) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare g jsonb := public._ig_pilot_gate(); v_off int := 0;
begin
  if not public.is_platform_admin() then return jsonb_build_object('error', 'platform_owner_only'); end if;
  if p_on and not coalesce((g->>'met')::boolean, false) then
    return jsonb_build_object('error', 'gate_not_met', 'gate', g);
  end if;
  insert into public.marketplace_settings (key, value, updated_at) values ('ig_auto_list_enabled', to_jsonb(p_on), now())
  on conflict (key) do update set value = excluded.value, updated_at = now();
  if not p_on then
    update public.dealer_social_accounts set auto_list = false, updated_at = now() where auto_list;
    get diagnostics v_off = row_count;
  end if;
  return jsonb_build_object('ok', true, 'on', p_on, 'dealers_turned_off', v_off, 'gate', g);
end $$;
revoke all on function public.ig_pilot_set_auto_list(boolean) from public, anon;
grant execute on function public.ig_pilot_set_auto_list(boolean) to authenticated;

create or replace function public.ig_pilot_exclude_seller(p_seller uuid, p_exclude boolean) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare v jsonb;
begin
  if not public.is_platform_admin() then return jsonb_build_object('error', 'platform_owner_only'); end if;
  if not exists (select 1 from public.sellers where id = p_seller) then return jsonb_build_object('error', 'not_found'); end if;
  select coalesce(jsonb_agg(x), '[]') into v from (
    select x from jsonb_array_elements_text(public._listing_setting('ig_pilot_excluded_sellers', '[]'::jsonb)) x
     where x <> p_seller::text
    union all select p_seller::text where p_exclude) q;
  insert into public.marketplace_settings (key, value, updated_at) values ('ig_pilot_excluded_sellers', v, now())
  on conflict (key) do update set value = excluded.value, updated_at = now();
  return jsonb_build_object('ok', true, 'excluded', p_exclude, 'gate', public._ig_pilot_gate());
end $$;
revoke all on function public.ig_pilot_exclude_seller(uuid, boolean) from public, anon;
grant execute on function public.ig_pilot_exclude_seller(uuid, boolean) to authenticated;

-- Check: returns 5.
-- select count(*) from pg_proc where proname in ('ig_pilot_metrics', 'ig_pilot_cert_check', 'ig_pilot_set_auto_list',
--   '_ig_pilot_gate', 'ig_pilot_exclude_seller');
