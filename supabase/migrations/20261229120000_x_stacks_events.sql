-- X stack sales, Phase 2: stack events, joining, the public event hub, event filters in search.
-- Spec: "CardShow: X Instant Listing for Stack Sales — Build Spec v1" (2026-12-10), Phase 0 report docs/x-stacks-phase0.md.
-- Run after 20261228120000_x_stacks.sql (and the dealer storefront migration, for logos). Re-runnable.
--
-- 1. stack_event_save()            platform owner creates and edits events; a host edits their own (not host or link)
-- 2. stack_event_join() / _leave() a seller joins with a connected X account and saved stack sale rules
-- 3. stack_event_add_listings() / _remove_listings()  a joined seller puts their own listed cards in the sale
--    (Phase 4 adds cards from X posts automatically; this lets a seller add cards already listed)
-- 4. get_stack_event()             public: the event, its phase, host, joined sellers, card counts
-- 5. my_stack_events(), dealer_stack_events(), list_stack_events()
-- 6. search_listings(): new filters event (slug), numbered, auto
--
-- An event's status: draft (only the platform owner and host see it), live (published: sellers can join, buyers
-- see the hub; the phase upcoming / live / ended comes from the times), ended (closed by hand).

begin;

-- Keys an event's suggested rules may carry (the same names as seller_house_rules). Values are checked by
-- set_house_rules() when a seller adopts them.
create or replace function public._xs_rule_keys() returns text[]
language sql immutable as $$
  select array['claim_word','accepts_offers','takes_beat_offers','gs_fee_pct','shipping_rules','free_over_cents',
               'max_cards_per_stack','ships_with','holder_not_included','pay_within_hours']
$$;

-- upcoming / live / ended from the times (ended also when closed by hand).
create or replace function public._xs_event_phase(p_status text, p_starts timestamptz, p_ends timestamptz) returns text
language sql stable as $$
  select case when p_status = 'ended' or now() >= p_ends then 'ended'
              when now() < p_starts then 'upcoming' else 'live' end
$$;

-- Cards of an event a buyer can see right now (per seller, or all).
create or replace function public._xs_event_card_count(p_event uuid, p_seller uuid default null) returns integer
language sql stable security definer set search_path = public as $$
  select count(*)::int
    from public.stack_event_listings sel join public.inventory i on i.id = sel.inventory_id
   where sel.event_id = p_event and (p_seller is null or i.seller_id = p_seller)
     and public._listing_is_public(i.status, i.listing_status, i.early_access_until, to_jsonb(i)->>'trust_flag')
$$;
revoke all on function public._xs_event_card_count(uuid, uuid) from public, anon, authenticated;

create or replace function public._xs_seller_brief(p_seller uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('handle', j->>'handle',
           'display_name', coalesce(nullif(j->>'display_name', ''), j->>'handle'),
           'logo_path', j->>'store_logo_path', 'url', '/d/' || (j->>'handle'))
    from (select to_jsonb(s) j from public.sellers s where s.id = p_seller) x
$$;
revoke all on function public._xs_seller_brief(uuid) from public, anon, authenticated;

create or replace function public._xs_event_json(e public.stack_events, p_detail boolean default false) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v jsonb;
begin
  v := jsonb_build_object(
    'id', e.id, 'slug', e.slug, 'name', e.name, 'hashtags', to_jsonb(e.hashtags),
    'starts_at', e.starts_at, 'ends_at', e.ends_at, 'grace_hours', e.grace_hours,
    'status', e.status, 'phase', public._xs_event_phase(e.status, e.starts_at, e.ends_at),
    'raffle_note', e.raffle_note, 'url', '/e/' || e.slug,
    'host', case when e.host_seller_id is not null then public._xs_seller_brief(e.host_seller_id)
                 when e.host_name is not null then jsonb_build_object('display_name', e.host_name) end,
    'default_rules', e.default_rules,
    'cards', public._xs_event_card_count(e.id),
    'sellers_count', (select count(*)::int from public.stack_event_sellers where event_id = e.id and status = 'joined'));
  if p_detail then
    v := v || jsonb_build_object('sellers', coalesce((
      select jsonb_agg(public._xs_seller_brief(es.seller_id)
                       || jsonb_build_object('cards', public._xs_event_card_count(e.id, es.seller_id),
                                             'joined_at', es.joined_at,
                                             'rules', public._xs_rules_json(r),
                                             'payment_kinds', public._xs_payment_kinds(es.seller_id))
                       order by public._xs_event_card_count(e.id, es.seller_id) desc, es.joined_at)
        from public.stack_event_sellers es
        left join public.seller_house_rules r on r.seller_id = es.seller_id
       where es.event_id = e.id and es.status = 'joined'), '[]'::jsonb));
  end if;
  return jsonb_strip_nulls(v);
end $$;
revoke all on function public._xs_event_json(public.stack_events, boolean) from public, anon, authenticated;

-- ── 1. Create and edit ────────────────────────────────────────────────────────
-- p: id (edit), slug (new only; made from the name when missing), name, hashtags (array or "a, #b"), host_handle
-- ('' = none), host_name, starts_at, ends_at, grace_hours, default_rules {…}, raffle_note, status draft|live|ended.
-- Missing keys keep their value on an edit. Errors: {error: not_allowed|not_found|bad_field (field)|slug_taken|
-- hashtag_overlap (hashtag, event)|host_not_found}.
create or replace function public.stack_event_save(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_admin boolean := public._xs_is_platform_admin();
  e public.stack_events;
  v_id uuid;
  v_slug text; v_base text; n int := 1;
  v_tags text[]; v_tag text; v_hit record; v_host uuid; v_key text;
  v_name text; v_start timestamptz; v_end timestamptz; v_grace int; v_rules jsonb; v_note text; v_status text; v_host_name text;
begin
  if auth.uid() is null then return jsonb_build_object('error', 'not_allowed'); end if;
  if jsonb_typeof(p) is distinct from 'object' then return jsonb_build_object('error', 'bad_field', 'field', 'p'); end if;
  if nullif(p->>'id', '') is not null then
    begin v_id := (p->>'id')::uuid; exception when others then return jsonb_build_object('error', 'not_found'); end;
    select * into e from public.stack_events where id = v_id for update;
    if e.id is null then return jsonb_build_object('error', 'not_found'); end if;
    if not v_admin and e.host_seller_id is distinct from auth.uid() then return jsonb_build_object('error', 'not_allowed'); end if;
  elsif not v_admin then
    return jsonb_build_object('error', 'not_allowed');
  end if;

  v_name := coalesce(btrim(p->>'name'), e.name);
  if v_name is null or length(v_name) not between 2 and 100 then return jsonb_build_object('error', 'bad_field', 'field', 'name'); end if;

  if p ? 'hashtags' then
    if jsonb_typeof(p->'hashtags') = 'array' then
      v_tags := array(select x from jsonb_array_elements_text(p->'hashtags') x);
    else
      v_tags := regexp_split_to_array(coalesce(p->>'hashtags', ''), '[\s,]+');
    end if;
    v_tags := array(select distinct lower(regexp_replace(btrim(t), '^#+', '')) from unnest(v_tags) t where btrim(t) <> '' and btrim(t) <> '#');
  else
    v_tags := e.hashtags;
  end if;
  if v_tags is null or cardinality(v_tags) not between 1 and 5 or not public._xs_hashtags_ok(v_tags) then
    return jsonb_build_object('error', 'bad_field', 'field', 'hashtags'); end if;

  begin
    v_start := coalesce(nullif(p->>'starts_at', '')::timestamptz, e.starts_at);
    v_end := coalesce(nullif(p->>'ends_at', '')::timestamptz, e.ends_at);
  exception when others then return jsonb_build_object('error', 'bad_field', 'field', 'starts_at'); end;
  if v_start is null then return jsonb_build_object('error', 'bad_field', 'field', 'starts_at'); end if;
  if v_end is null or v_end <= v_start then return jsonb_build_object('error', 'bad_field', 'field', 'ends_at'); end if;
  if v_end - v_start > interval '31 days' then return jsonb_build_object('error', 'bad_field', 'field', 'ends_at'); end if;

  if p ? 'grace_hours' then
    if coalesce(p->>'grace_hours', '') !~ '^\d{1,3}$' or (p->>'grace_hours')::int > 168 then
      return jsonb_build_object('error', 'bad_field', 'field', 'grace_hours'); end if;
    v_grace := (p->>'grace_hours')::int;
  else v_grace := coalesce(e.grace_hours, 24); end if;

  if p ? 'default_rules' then
    v_rules := coalesce(p->'default_rules', '{}'::jsonb);
    if jsonb_typeof(v_rules) <> 'object' then return jsonb_build_object('error', 'bad_field', 'field', 'default_rules'); end if;
    for v_key in select jsonb_object_keys(v_rules) loop
      if not v_key = any(public._xs_rule_keys()) then return jsonb_build_object('error', 'bad_field', 'field', 'default_rules', 'key', v_key); end if;
    end loop;
  else v_rules := coalesce(e.default_rules, '{}'::jsonb); end if;

  if p ? 'raffle_note' then
    v_note := nullif(btrim(p->>'raffle_note'), '');
    if length(v_note) > 500 then return jsonb_build_object('error', 'bad_field', 'field', 'raffle_note'); end if;
  else v_note := e.raffle_note; end if;

  v_status := coalesce(nullif(p->>'status', ''), e.status, 'draft');
  if v_status not in ('draft', 'live', 'ended') then return jsonb_build_object('error', 'bad_field', 'field', 'status'); end if;

  -- Host (platform owner only; the guard also stops a host changing it).
  v_host := e.host_seller_id; v_host_name := e.host_name;
  if v_admin and p ? 'host_handle' then
    if nullif(btrim(regexp_replace(coalesce(p->>'host_handle', ''), '^@+', '')), '') is null then v_host := null;
    else
      select id into v_host from public.sellers where lower(handle) = lower(btrim(regexp_replace(p->>'host_handle', '^@+', '')));
      if v_host is null then return jsonb_build_object('error', 'host_not_found'); end if;
    end if;
  end if;
  if p ? 'host_name' then
    v_host_name := nullif(btrim(p->>'host_name'), '');
    if length(v_host_name) > 60 then return jsonb_build_object('error', 'bad_field', 'field', 'host_name'); end if;
  end if;

  -- A hashtag can only belong to one published event at a time (an event is a hashtag plus a time window).
  for v_tag in select unnest(v_tags) loop
    select se.slug into v_hit from public.stack_events se
     where se.id is distinct from e.id and se.status <> 'ended' and v_tag = any(se.hashtags)
       and tstzrange(se.starts_at, se.ends_at + make_interval(hours => se.grace_hours))
           && tstzrange(v_start, v_end + make_interval(hours => v_grace))
     limit 1;
    if found then return jsonb_build_object('error', 'hashtag_overlap', 'hashtag', v_tag, 'event', v_hit.slug); end if;
  end loop;

  if e.id is null then
    v_base := nullif(lower(btrim(p->>'slug')), '');
    if v_base is not null then
      if v_base !~ '^[a-z0-9][a-z0-9-]{2,59}$' then return jsonb_build_object('error', 'bad_field', 'field', 'slug'); end if;
      if exists (select 1 from public.stack_events where slug = v_base) then return jsonb_build_object('error', 'slug_taken'); end if;
      v_slug := v_base;
    else
      v_base := left(btrim(regexp_replace(lower(coalesce(v_tags[1], v_name)), '[^a-z0-9]+', '-', 'g'), '-'), 50);
      if length(v_base) < 3 then v_base := v_base || '-sale'; end if;
      v_slug := v_base;
      while exists (select 1 from public.stack_events where slug = v_slug) loop
        n := n + 1; v_slug := v_base || '-' || n;
      end loop;
    end if;
    insert into public.stack_events (slug, name, hashtags, host_seller_id, host_name, starts_at, ends_at, grace_hours,
                                     default_rules, raffle_note, status, created_by)
    values (v_slug, v_name, v_tags, v_host, v_host_name, v_start, v_end, v_grace, v_rules, v_note, v_status, auth.uid())
    returning * into e;
  else
    update public.stack_events
       set name = v_name, hashtags = v_tags, host_seller_id = v_host, host_name = v_host_name, starts_at = v_start,
           ends_at = v_end, grace_hours = v_grace, default_rules = v_rules, raffle_note = v_note, status = v_status
     where id = e.id returning * into e;
  end if;
  return jsonb_build_object('ok', true, 'event', public._xs_event_json(e, false));
end $$;
revoke all on function public.stack_event_save(jsonb) from public, anon;
grant execute on function public.stack_event_save(jsonb) to authenticated;

-- Platform owner (all events) or host (theirs), newest first.
create or replace function public.list_stack_events() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_admin boolean := public._xs_is_platform_admin();
begin
  if auth.uid() is null then return jsonb_build_object('error', 'not_allowed'); end if;
  return jsonb_build_object('events', coalesce((
    select jsonb_agg(public._xs_event_json(e, false) order by e.starts_at desc)
      from public.stack_events e where v_admin or e.host_seller_id = auth.uid()), '[]'::jsonb),
    'platform_owner', v_admin);
end $$;
revoke all on function public.list_stack_events() from public, anon;
grant execute on function public.list_stack_events() to authenticated;

-- ── 2. Join and leave ─────────────────────────────────────────────────────────
-- Needs a connected X account and saved stack sale rules (p_use_event_rules = true saves the event's suggested
-- rules as the seller's own first). Errors: not_a_seller, not_found, ended, x_not_connected, rules_needed, bad_event_rules.
create or replace function public.stack_event_join(p_slug text, p_use_event_rules boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
declare e public.stack_events; v jsonb;
begin
  if not public._xs_is_seller() then return jsonb_build_object('error', 'not_a_seller'); end if;
  select * into e from public.stack_events where slug = lower(btrim(coalesce(p_slug, ''), '# '));
  if e.id is null or (e.status = 'draft' and not public._xs_is_platform_admin() and e.host_seller_id is distinct from auth.uid()) then
    return jsonb_build_object('error', 'not_found'); end if;
  if e.status <> 'live' or now() >= e.ends_at then return jsonb_build_object('error', 'ended'); end if;
  if not exists (select 1 from public.dealer_social_accounts where seller_id = auth.uid() and platform = 'x'
                   and revoked_at is null and verified_at is not null) then
    return jsonb_build_object('error', 'x_not_connected'); end if;
  if not exists (select 1 from public.seller_house_rules where seller_id = auth.uid()) then
    if not coalesce(p_use_event_rules, false) then return jsonb_build_object('error', 'rules_needed', 'default_rules', e.default_rules); end if;
    v := public.set_house_rules(coalesce(e.default_rules, '{}'::jsonb));
    if v ? 'error' then return jsonb_build_object('error', 'bad_event_rules', 'detail', v); end if;
  end if;
  insert into public.stack_event_sellers (event_id, seller_id, status, joined_at)
  values (e.id, auth.uid(), 'joined', now())
  on conflict (event_id, seller_id) do update
     set status = 'joined', joined_at = coalesce(case when stack_event_sellers.status = 'joined' then stack_event_sellers.joined_at end, now()),
         updated_at = now();
  return jsonb_build_object('ok', true, 'event', public._xs_event_json(e, false));
end $$;
revoke all on function public.stack_event_join(text, boolean) from public, anon;
grant execute on function public.stack_event_join(text, boolean) to authenticated;

-- The seller's cards leave the event (they stay listed). Errors: not_a_seller, not_found, not_joined.
create or replace function public.stack_event_leave(p_slug text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare e public.stack_events; n int;
begin
  if not public._xs_is_seller() then return jsonb_build_object('error', 'not_a_seller'); end if;
  select * into e from public.stack_events where slug = lower(btrim(coalesce(p_slug, ''), '# '));
  if e.id is null then return jsonb_build_object('error', 'not_found'); end if;
  update public.stack_event_sellers set status = 'left', updated_at = now()
   where event_id = e.id and seller_id = auth.uid() and status = 'joined';
  if not found then return jsonb_build_object('error', 'not_joined'); end if;
  delete from public.stack_event_listings sel using public.inventory i
   where sel.event_id = e.id and i.id = sel.inventory_id and i.seller_id = auth.uid();
  get diagnostics n = row_count;
  return jsonb_build_object('ok', true, 'cards_removed', n);
end $$;
revoke all on function public.stack_event_leave(text) from public, anon;
grant execute on function public.stack_event_leave(text) to authenticated;

-- ── 3. Cards in the sale ──────────────────────────────────────────────────────
-- Only the seller's own cards that are on sale (active or held), while joined and before the event ends.
-- Returns {ok, added, skipped: [{id, reason: not_found|not_listed|flagged}]}. Errors: not_a_seller, not_found, not_joined, ended, too_many.
create or replace function public.stack_event_add_listings(p_slug text, p_ids uuid[]) returns jsonb
language plpgsql security definer set search_path = public as $$
declare e public.stack_events; v_id uuid; r record; v_added int := 0; v_skipped jsonb := '[]'::jsonb;
begin
  if not public._xs_is_seller() then return jsonb_build_object('error', 'not_a_seller'); end if;
  if coalesce(cardinality(p_ids), 0) = 0 then return jsonb_build_object('ok', true, 'added', 0, 'skipped', '[]'::jsonb); end if;
  if cardinality(p_ids) > 500 then return jsonb_build_object('error', 'too_many'); end if;
  select * into e from public.stack_events where slug = lower(btrim(coalesce(p_slug, ''), '# '));
  if e.id is null then return jsonb_build_object('error', 'not_found'); end if;
  if not exists (select 1 from public.stack_event_sellers where event_id = e.id and seller_id = auth.uid() and status = 'joined') then
    return jsonb_build_object('error', 'not_joined'); end if;
  if e.status <> 'live' or now() >= e.ends_at then return jsonb_build_object('error', 'ended'); end if;
  for v_id in select distinct x from unnest(p_ids) x loop
    select i.id, i.status, i.listing_status, to_jsonb(i)->>'trust_flag' as flag into r
      from public.inventory i where i.id = v_id and i.seller_id = auth.uid();
    if r.id is null then v_skipped := v_skipped || jsonb_build_object('id', v_id, 'reason', 'not_found');
    elsif r.flag in ('flagged', 'disputed') then v_skipped := v_skipped || jsonb_build_object('id', v_id, 'reason', 'flagged');
    elsif r.status = 'Sold' or r.listing_status not in ('active', 'reserved') then
      v_skipped := v_skipped || jsonb_build_object('id', v_id, 'reason', 'not_listed');
    else
      insert into public.stack_event_listings (event_id, inventory_id) values (e.id, v_id) on conflict do nothing;
      if found then v_added := v_added + 1; end if;
    end if;
  end loop;
  return jsonb_build_object('ok', true, 'added', v_added, 'skipped', v_skipped);
end $$;
revoke all on function public.stack_event_add_listings(text, uuid[]) from public, anon;
grant execute on function public.stack_event_add_listings(text, uuid[]) to authenticated;

create or replace function public.stack_event_remove_listings(p_slug text, p_ids uuid[]) returns jsonb
language plpgsql security definer set search_path = public as $$
declare e public.stack_events; n int;
begin
  if not public._xs_is_seller() then return jsonb_build_object('error', 'not_a_seller'); end if;
  select * into e from public.stack_events where slug = lower(btrim(coalesce(p_slug, ''), '# '));
  if e.id is null then return jsonb_build_object('error', 'not_found'); end if;
  delete from public.stack_event_listings sel using public.inventory i
   where sel.event_id = e.id and sel.inventory_id = any(coalesce(p_ids, '{}')) and i.id = sel.inventory_id and i.seller_id = auth.uid();
  get diagnostics n = row_count;
  return jsonb_build_object('ok', true, 'removed', n);
end $$;
revoke all on function public.stack_event_remove_listings(text, uuid[]) from public, anon;
grant execute on function public.stack_event_remove_listings(text, uuid[]) to authenticated;

-- ── 4. Public event page ──────────────────────────────────────────────────────
-- p_key: the slug, or a hashtag (with or without #: the newest published event using it).
-- Drafts only for the platform owner and the host. Never payment handles (kinds only).
create or replace function public.get_stack_event(p_key text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare e public.stack_events; v_key text := lower(btrim(coalesce(p_key, ''), '# ')); v_admin boolean := public._xs_is_platform_admin();
begin
  if v_key = '' or length(v_key) > 100 then return jsonb_build_object('error', 'not_found'); end if;
  select * into e from public.stack_events where slug = v_key;
  if e.id is null then
    select * into e from public.stack_events
     where v_key = any(hashtags) and (status in ('live', 'ended') or v_admin)
     order by (status = 'live') desc, starts_at desc limit 1;
  end if;
  if e.id is null or (e.status = 'draft' and not v_admin and (auth.uid() is null or e.host_seller_id is distinct from auth.uid())) then
    return jsonb_build_object('error', 'not_found'); end if;
  return public._xs_event_json(e, true);
end $$;
revoke all on function public.get_stack_event(text) from public;
grant execute on function public.get_stack_event(text) to anon, authenticated, service_role;

-- ── 5. Lists ──────────────────────────────────────────────────────────────────
-- The seller's events (joined or left) and published events still open to join.
create or replace function public.my_stack_events() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public._xs_is_seller() then return jsonb_build_object('error', 'not_a_seller'); end if;
  return jsonb_build_object('events', coalesce((
    select jsonb_agg(public._xs_event_json(e, false)
                     || jsonb_build_object('my_status', es.status, 'my_cards', public._xs_event_card_count(e.id, auth.uid()),
                                           'can_join', e.status = 'live' and now() < e.ends_at)
                     order by e.starts_at)
      from public.stack_events e
      left join public.stack_event_sellers es on es.event_id = e.id and es.seller_id = auth.uid()
     where (es.seller_id is not null and e.status <> 'draft')
        or (e.status = 'live' and now() < e.ends_at)
        or (e.status = 'draft' and e.host_seller_id = auth.uid())), '[]'::jsonb));
end $$;
revoke all on function public.my_stack_events() from public, anon;
grant execute on function public.my_stack_events() to authenticated;

-- Public: the published events a dealer joined that haven't ended (plus the grace hours), for the storefront chip.
create or replace function public.dealer_stack_events(p_handle text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_id uuid;
begin
  select id into v_id from public.sellers where lower(handle) = lower(btrim(coalesce(p_handle, '')));
  if v_id is null then return '[]'::jsonb; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('slug', e.slug, 'name', e.name, 'hashtags', to_jsonb(e.hashtags),
                       'starts_at', e.starts_at, 'ends_at', e.ends_at, 'url', '/e/' || e.slug,
                       'phase', public._xs_event_phase(e.status, e.starts_at, e.ends_at),
                       'cards', public._xs_event_card_count(e.id, v_id)) order by e.starts_at)
      from public.stack_event_sellers es join public.stack_events e on e.id = es.event_id
     where es.seller_id = v_id and es.status = 'joined' and e.status in ('live', 'ended')
       and now() < e.ends_at + make_interval(hours => e.grace_hours)), '[]'::jsonb);
end $$;
revoke all on function public.dealer_stack_events(text) from public;
grant execute on function public.dealer_stack_events(text) to anon, authenticated, service_role;

-- ── 6. Search ─────────────────────────────────────────────────────────────────
-- As 20261205120000, plus: event (slug of a published event: only cards added to it), numbered, auto.
create or replace function public.search_listings(p jsonb default '{}'::jsonb)
returns jsonb language plpgsql stable security definer set search_path = public, extensions as $$
declare
  v_q text := nullif(lower(btrim(p->>'q')), '');
  v_ts tsquery := public._search_tsquery(p->>'q');
  v_words text[] := array(select w from regexp_split_to_table(lower(coalesce(p->>'q', '')), '[^a-z0-9]+') w where w <> '' limit 12);
  v_limit int := least(greatest(coalesce((p->>'limit')::int, 24), 1), 50);
  v_offset int := least(greatest(coalesce((p->>'offset')::int, 0), 0), 5000);
  v_sort text := coalesce(nullif(p->>'sort', ''), 'best');
  v_deal numeric := (public._listing_setting('deal_max_pct', '0.90'::jsonb))::text::numeric;
  v_lat numeric := nullif(p->'near'->>'lat', '')::numeric;
  v_lng numeric := nullif(p->'near'->>'lng', '')::numeric;
  v_miles numeric := least(coalesce(nullif(p->'near'->>'miles', '')::numeric, 25), 500);
  v_from date := nullif(p->>'date_from', '')::date;
  v_to date := nullif(p->>'date_to', '')::date;
  v_state text := nullif(upper(btrim(p->>'state')), '');
  v_show text := nullif(p->>'show_id', '');
  v_dealer uuid;
  v_event uuid;
  v_ids uuid[]; v_miles_arr numeric[]; v_total int; v_rows jsonb;
begin
  if nullif(p->>'dealer', '') is not null then
    select id into v_dealer from public.sellers where lower(handle) = lower(p->>'dealer');
    if v_dealer is null then return jsonb_build_object('total', 0, 'limit', v_limit, 'offset', v_offset, 'results', '[]'::jsonb); end if;
  end if;
  -- A stack sale (slug): only cards added to that public event.
  if nullif(p->>'event', '') is not null then
    select id into v_event from public.stack_events
     where slug = lower(btrim(p->>'event', '# ')) and status in ('live', 'ended');
    if v_event is null then return jsonb_build_object('total', 0, 'limit', v_limit, 'offset', v_offset, 'results', '[]'::jsonb); end if;
  end if;
  if v_sort not in ('best','price_asc','price_desc','deal','newest','distance') then v_sort := 'best'; end if;

  with cand as (
    select i.id, i.price_cents,
           -- Only a comp buyers can see counts (see _comp_visible).
           case when public._comp_visible(i.pricing_match_status, i.pct_of_comp) then i.pct_of_comp end as pct_of_comp,
           i.listed_at, i.pickup_show_id,
           -- The dealer's own photo, public and current (same test as _listing_json's photo_path).
           (i.public_photo_path is not null and i.public_photo_capture_id = i.primary_capture_id) as has_photo,
           case when v_q is null then 0
                else coalesce(ts_rank(i.search_doc, v_ts), 0) + word_similarity(v_q, i.search_text) end as rank
      from public.inventory i
     where public._listing_is_public(i.status, i.listing_status, i.early_access_until, to_jsonb(i)->>'trust_flag')
       -- Every word must match: as a word prefix, or (4+ letters) close enough to catch a typo.
       and (v_q is null or (v_ts is not null and i.search_doc @@ v_ts)
            or (cardinality(v_words) > 0 and not exists (
                  select 1 from unnest(v_words) w
                   where not (i.search_doc @@ to_tsquery('simple', quote_literal(w) || ':*')
                              -- Typo match. Not the <% operator: its threshold is a setting Supabase
                              -- won't let a function change (permission denied for pg_trgm.*).
                              or (length(w) >= 4 and word_similarity(w, i.search_text) >= 0.45)))))
       and (nullif(p->>'category', '') is null or lower(i.category) = lower(p->>'category'))
       and (nullif(p->>'subcategory', '') is null or lower(i.subcategory) = lower(p->>'subcategory'))
       and (nullif(p->>'player', '') is null or i.player ilike '%' || (p->>'player') || '%')
       and (nullif(p->>'year_min', '') is null or (case when i.year::text ~ '^\d{4}$' then i.year::text::int end) >= (p->>'year_min')::int)
       and (nullif(p->>'year_max', '') is null or (case when i.year::text ~ '^\d{4}$' then i.year::text::int end) <= (p->>'year_max')::int)
       and (nullif(p->>'set', '') is null or i.card_set ilike '%' || (p->>'set') || '%')
       and (nullif(p->>'number', '') is null or lower(btrim(i.card_number, '# ')) = lower(btrim(p->>'number', '# ')))
       and (nullif(p->>'parallel', '') is null or i.parallel ilike '%' || (p->>'parallel') || '%')
       and (nullif(p->>'grader', '') is null or upper(btrim(i.grader)) = upper(btrim(p->>'grader')))
       and (nullif(p->>'grade_min', '') is null or (case when i.grade_key <> 'Raw' then btrim(i.grade::text)::numeric end) >= (p->>'grade_min')::numeric)
       and (nullif(p->>'grade_max', '') is null or (case when i.grade_key <> 'Raw' then btrim(i.grade::text)::numeric end) <= (p->>'grade_max')::numeric)
       and (nullif(p->>'raw', '') is null or (p->>'raw')::boolean = (i.grade_key = 'Raw'))
       and (nullif(p->>'price_min_cents', '') is null or i.price_cents >= (p->>'price_min_cents')::int)
       and (nullif(p->>'price_max_cents', '') is null or i.price_cents <= (p->>'price_max_cents')::int)
       and (nullif(p->>'comp_min_cents', '') is null or (public._comp_visible(i.pricing_match_status, i.pct_of_comp) and i.comp_value_cents >= (p->>'comp_min_cents')::int))
       and (nullif(p->>'comp_max_cents', '') is null or (public._comp_visible(i.pricing_match_status, i.pct_of_comp) and i.comp_value_cents <= (p->>'comp_max_cents')::int))
       and (not coalesce((p->>'deals_only')::boolean, false)
            or (public._comp_visible(i.pricing_match_status, i.pct_of_comp) and i.pct_of_comp <= v_deal))
       and (nullif(p->>'sale_mode', '') is null or (p->>'sale_mode') = any(coalesce(i.sale_modes, '{ship}')))
       and (v_dealer is null or i.seller_id = v_dealer)
       and (nullif(p->>'listed_after', '') is null or i.listed_at > (p->>'listed_after')::timestamptz)
       and (v_event is null or exists (select 1 from public.stack_event_listings sel
                                        where sel.event_id = v_event and sel.inventory_id = i.id))
       -- Numbered (a serial number or a print run) and autographs. Dashboard-made columns, read through to_jsonb.
       and (not coalesce((p->>'numbered')::boolean, false)
            or nullif(to_jsonb(i)->>'print_run_size', '') is not null or nullif(btrim(to_jsonb(i)->>'serial_number'), '') is not null)
       and (not coalesce((p->>'auto')::boolean, false)
            or (jsonb_typeof(to_jsonb(i)->'features') = 'array' and to_jsonb(i)->'features' ? 'Auto'))
  ), placed as (
    -- Location filters: the card is at a show (its pickup show or a show it's published to)
    -- in the date window, the state, and/or within the distance.
    select c.*,
           (select min(public._miles(v_lat, v_lng, s.latitude, s.longitude))
              from public.shows s
             where (s.id = c.pickup_show_id or exists (select 1 from public.show_inventory si where si.show_id = s.id and si.card_id = c.id))
               and coalesce(s.end_date, s.start_date, current_date) >= coalesce(v_from, current_date)
               and (v_to is null or coalesce(s.start_date, s.end_date) <= v_to)
               and (v_state is null or upper(s.state) = v_state)) as miles
      from cand c
     where (v_show is null or c.pickup_show_id = v_show
            or exists (select 1 from public.show_inventory si where si.show_id = v_show and si.card_id = c.id))
       and (v_state is null and v_from is null and v_to is null and v_lat is null or exists (
             select 1 from public.shows s
              where (s.id = c.pickup_show_id or exists (select 1 from public.show_inventory si where si.show_id = s.id and si.card_id = c.id))
                and (v_state is null or upper(s.state) = v_state)
                and coalesce(s.end_date, s.start_date, current_date) >= coalesce(v_from, current_date)
                and (v_to is null or coalesce(s.start_date, s.end_date) <= v_to)))
  ), ordered as (
    select id, miles, row_number() over (order by
             -- Best: listings with the dealer's own photo first (catalog images are low resolution).
             -- With a query, a photo is a small boost on the text rank; without one, photos first, then newest.
             case when v_sort = 'best' then -(rank + case when has_photo then 0.1 else 0 end) end,
             case when v_sort = 'price_asc' then price_cents end,
             case when v_sort = 'price_desc' then -price_cents end,
             case when v_sort = 'deal' then coalesce(pct_of_comp, 99) end,
             case when v_sort = 'distance' then coalesce(miles, 99999) end,
             listed_at desc nulls last, id) as ord
      from placed
     where v_lat is null or (miles is not null and miles <= v_miles)
  )
  select count(*)::int,
         coalesce(array_agg(id order by ord) filter (where ord > v_offset and ord <= v_offset + v_limit), '{}'),
         coalesce(array_agg(miles order by ord) filter (where ord > v_offset and ord <= v_offset + v_limit), '{}')
    into v_total, v_ids, v_miles_arr
    from ordered;

  select coalesce(jsonb_agg(public._listing_json(x.id)
                            || case when x.m is not null then jsonb_build_object('miles', round(x.m, 1)) else '{}'::jsonb end
                            order by x.n), '[]'::jsonb)
    into v_rows
    from unnest(v_ids, v_miles_arr) with ordinality as x(id, m, n);

  return jsonb_build_object('total', v_total, 'limit', v_limit, 'offset', v_offset, 'results', v_rows);
end $$;
revoke all on function public.search_listings(jsonb) from public;
grant execute on function public.search_listings(jsonb) to anon, authenticated, service_role;

commit;

-- Check: returns 9 when the migration ran.
-- select count(*) from pg_proc where proname in ('stack_event_save', 'list_stack_events', 'stack_event_join',
--   'stack_event_leave', 'stack_event_add_listings', 'stack_event_remove_listings', 'get_stack_event',
--   'my_stack_events', 'dealer_stack_events');
