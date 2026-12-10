-- Show Vendor Directory, Phase 2: automatic collection from organizer captions (spec v1). See "Show vendor directory"
-- in CLAUDE.md. Run after 20261228120000_show_vendors.sql. Re-runnable.
--
-- 1. organizer_accounts.last_error, posts_checked_at (the collector's notes per organizer)
-- 2. organizer_posts.media_urls (photo links from business discovery, read right after collection),
--    auto_published_at (vendors published automatically)
-- 3. show_vendors_organizers()               the platform owner's list of organizer accounts + counts + last run
-- 4. show_vendors_set_organizer(handle, on)  add / pause / resume an organizer account
-- 5. show_vendors_collect_post(p)            the collector stores one new post (service role only)

alter table public.organizer_accounts
  add column if not exists last_error text,
  add column if not exists posts_checked_at timestamptz;
alter table public.organizer_posts
  add column if not exists media_urls text[] not null default '{}',
  add column if not exists auto_published_at timestamptz;

create index if not exists organizer_posts_org_idx on public.organizer_posts (organizer_id, created_at desc);

-- ── The platform owner's organizer list ───────────────────────────────────────────────────────────────────────
-- Counts from organizer_posts: collected (found by the collector), announcements (read as a vendor announcement),
-- published, auto (published automatically), and how many automatically published vendors were later removed
-- (the Phase 2 gate: fewer than 1 in 10 should need a fix). last_run: the newest collector health row.
create or replace function public.show_vendors_organizers()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_run jsonb;
begin
  if not public._sv_is_owner() then return jsonb_build_object('error', 'platform_owner_only'); end if;
  if to_regclass('public.integration_health') is not null then
    execute $q$ select to_jsonb(h) from (select status, detail, created_at from public.integration_health
                 where integration = 'show_vendors_collector' order by created_at desc limit 1) h $q$ into v_run;
  end if;
  return jsonb_build_object(
    'organizers', coalesce((select jsonb_agg(x order by x.active desc, x.username) from (
        select o.id, o.username, o.display_name, o.active, o.last_checked_at, o.posts_checked_at, o.last_error, o.created_at,
               count(p.id) filter (where p.intake = 'collector') as collected,
               count(p.id) filter (where p.is_vendor_announcement) as announcements,
               count(p.id) filter (where p.status = 'published') as published,
               count(p.id) filter (where p.auto_published_at is not null) as auto_published,
               count(p.id) filter (where p.status in ('new', 'parsing', 'review', 'failed', 'parsed')) as to_review
          from public.organizer_accounts o
          left join public.organizer_posts p on p.organizer_id = o.id
         group by o.id) x), '[]'::jsonb),
    'auto', (select jsonb_build_object(
        'vendors', count(*),
        'removed', count(*) filter (where sv.status = 'removed' or sv.suppressed))
       from public.show_vendors sv join public.organizer_posts p on p.id = sv.source_post_id
      where p.auto_published_at is not null),
    'last_run', v_run);
end $$;

-- ── Add, pause or resume an organizer the collector checks ────────────────────────────────────────────────────
create or replace function public.show_vendors_set_organizer(p_username text, p_active boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_handle text := public._sv_handle(p_username); v_id uuid;
begin
  if not public._sv_is_owner() then return jsonb_build_object('error', 'platform_owner_only'); end if;
  if v_handle is null or v_handle = 'cardshow.io' then return jsonb_build_object('error', 'bad_organizer'); end if;
  insert into public.organizer_accounts (username, active) values (v_handle, coalesce(p_active, true))
  on conflict (platform, username) do update set active = coalesce(p_active, true),
    last_error = case when coalesce(p_active, true) then null else organizer_accounts.last_error end
  returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id, 'username', v_handle, 'active', coalesce(p_active, true));
end $$;

-- ── The collector stores one new post ─────────────────────────────────────────────────────────────────────────
-- p: { organizer_id, external_id, permalink, caption, posted_at, media_urls[] }
-- The same post twice (media id or link) → { duplicate: true, post_id }. Service role only.
create or replace function public.show_vendors_collect_post(p jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_org   uuid := nullif(p->>'organizer_id', '')::uuid;
  v_ext   text := nullif(btrim(coalesce(p->>'external_id', '')), '');
  v_link  text := nullif(btrim(coalesce(p->>'permalink', '')), '');
  v_code  text;
  v_urls  text[] := coalesce((select array_agg(x) from (select x from jsonb_array_elements_text(coalesce(p->'media_urls', '[]'::jsonb)) x
                     where x ~ '^https://' limit 6) y), '{}');
  v_posted timestamptz;
  v_old   uuid;
  v_id    uuid;
begin
  if coalesce(current_setting('role', true), '') <> 'service_role'
     and coalesce(current_setting('request.jwt.claim.role', true), '') <> 'service_role'
     and coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'role', '') <> 'service_role' then
    return jsonb_build_object('error', 'service_role_only');
  end if;
  if v_org is null or not exists (select 1 from public.organizer_accounts where id = v_org) then
    return jsonb_build_object('error', 'organizer_not_found');
  end if;
  if v_ext is null then return jsonb_build_object('error', 'external_id_required'); end if;
  if v_link is not null then
    v_code := substring(v_link from '^(?:https?://)?(?:www\.)?instagram\.com/(?:[A-Za-z0-9._]+/)?(?:p|reel|reels|tv)/([A-Za-z0-9_-]{5,40})');
    v_link := case when v_code is not null then 'https://www.instagram.com/p/' || v_code || '/' end;
  end if;
  begin v_posted := nullif(p->>'posted_at', '')::timestamptz; exception when others then v_posted := null; end;

  select id into v_old from public.organizer_posts where external_id = v_ext or (v_code is not null and shortcode = v_code) limit 1;
  if v_old is not null then return jsonb_build_object('ok', true, 'duplicate', true, 'post_id', v_old); end if;

  insert into public.organizer_posts (organizer_id, external_id, shortcode, permalink, caption, posted_at, intake, media_urls)
  values (v_org, v_ext, v_code, v_link, left(nullif(btrim(coalesce(p->>'caption', '')), ''), 2200), v_posted, 'collector', v_urls)
  returning id into v_id;
  return jsonb_build_object('ok', true, 'duplicate', false, 'post_id', v_id);
end $$;

revoke all on function public.show_vendors_organizers() from public, anon;
revoke all on function public.show_vendors_set_organizer(text, boolean) from public, anon;
revoke all on function public.show_vendors_collect_post(jsonb) from public, anon, authenticated;
grant execute on function public.show_vendors_organizers(), public.show_vendors_set_organizer(text, boolean) to authenticated, service_role;
grant execute on function public.show_vendors_collect_post(jsonb) to service_role;

-- Check: returns 3.
-- select count(*) from pg_proc where proname in ('show_vendors_organizers','show_vendors_set_organizer','show_vendors_collect_post');
