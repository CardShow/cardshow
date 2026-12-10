-- Show Vendor Directory from organizer posts, Phase 1 (spec v1, 2026-12-09). See "Show vendor directory" in CLAUDE.md.
-- Run after 20261210120000_csf_events.sql (uses _csf_norm_name) and the Show Directory migration (platform_admins).
-- Re-runnable.
--
-- 1. organizer_accounts   Instagram accounts of show organizers (handles, lowercase, no @)
-- 2. organizer_shows      which shows an organizer's posts were about (matches later posts on dates alone)
-- 3. vendor_profiles      one row per vendor Instagram account; categories sports / tcg / other
-- 4. organizer_posts      one row per organizer post read (link or screenshots); raw caption, admin only
-- 5. show_vendors         vendor ↔ show, status likely / confirmed / removed, sources
-- 6. private bucket show-vendor-posts (screenshots for the parser; platform owner only)
-- 7. functions: intake / match / publish / ignore / remove (platform owner or service role);
--    get_show_vendors(show_id) and v_show_vendors_public for everyone (confirmed, not suppressed only)

create extension if not exists pg_trgm;

-- ── Who may manage vendor lists: the platform owner, or the service role (the parse job) ─────────────────────
create or replace function public._sv_is_owner() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(current_setting('role', true), '') = 'service_role'
      or coalesce(current_setting('request.jwt.claim.role', true), '') = 'service_role'
      or coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'role', '') = 'service_role'
      or exists (select 1 from public.platform_admins where id = auth.uid())
$$;
revoke all on function public._sv_is_owner() from public, anon;
grant execute on function public._sv_is_owner() to authenticated, service_role;

-- An Instagram username as stored: lowercase, no @, no URL. null when it isn't a valid username.
create or replace function public._sv_handle(p text) returns text
language sql immutable as $$
  select case when h ~ '^[a-z0-9._]{1,30}$' and h !~ '^\.|\.$' then h end
    from (select lower(regexp_replace(regexp_replace(btrim(coalesce(p, '')),
                 '^(https?://)?(www\.)?instagram\.com/', '', 'i'), '^@+|/.*$', '', 'g')) as h) x
$$;

-- ── Tables ────────────────────────────────────────────────────────────────────────────────────────────────────
create table if not exists public.organizer_accounts (
  id                   uuid primary key default gen_random_uuid(),
  platform             text not null default 'instagram' check (platform in ('instagram')),
  username             text not null check (username ~ '^[a-z0-9._]{1,30}$'),
  ig_user_id           text,
  display_name         text,
  show_series          text,
  connected            boolean not null default false,
  connected_seller_id  uuid references auth.users(id) on delete set null,
  last_checked_at      timestamptz,
  active               boolean not null default true,
  created_at           timestamptz not null default now(),
  unique (platform, username)
);

create table if not exists public.organizer_shows (
  organizer_id  uuid not null references public.organizer_accounts(id) on delete cascade,
  show_id       text not null references public.shows(id) on delete cascade,
  created_at    timestamptz not null default now(),
  primary key (organizer_id, show_id)
);

create table if not exists public.vendor_profiles (
  id                     uuid primary key default gen_random_uuid(),
  platform               text not null default 'instagram' check (platform in ('instagram')),
  username               text not null check (username ~ '^[a-z0-9._]{1,30}$'),
  ig_user_id             text,
  display_name           text,
  bio                    text,
  website                text,
  is_professional        boolean,
  categories             text[] not null default '{}' check (categories <@ array['sports','tcg','other']::text[]),
  category_confidence    numeric check (category_confidence is null or (category_confidence >= 0 and category_confidence <= 1)),
  categories_checked_at  timestamptz,
  claimed_seller_id      uuid references auth.users(id) on delete set null,
  claimed_at             timestamptz,
  suppressed             boolean not null default false,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),
  unique (platform, username)
);

create table if not exists public.organizer_posts (
  id                      uuid primary key default gen_random_uuid(),
  organizer_id            uuid not null references public.organizer_accounts(id) on delete cascade,
  external_id             text unique,
  shortcode               text unique,
  permalink               text,
  caption                 text,
  posted_at               timestamptz,
  intake                  text not null default 'link' check (intake in ('link', 'screenshot', 'collector')),
  image_paths             text[] not null default '{}',
  is_vendor_announcement  boolean,
  matched_show_id         text references public.shows(id) on delete set null,
  parsed                  jsonb,
  status                  text not null default 'new'
                          check (status in ('new', 'parsing', 'parsed', 'review', 'published', 'ignored', 'failed')),
  error                   text,
  attempts                int not null default 0,
  created_by              uuid,
  published_at            timestamptz,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now()
);
create index if not exists organizer_posts_status_idx on public.organizer_posts (status, created_at desc);

create table if not exists public.show_vendors (
  id                uuid primary key default gen_random_uuid(),
  show_id           text not null references public.shows(id) on delete cascade,
  vendor_id         uuid not null references public.vendor_profiles(id) on delete cascade,
  status            text not null default 'likely' check (status in ('likely', 'confirmed', 'removed')),
  sources           text[] not null default '{}'
                    check (sources <@ array['caption','collab_organizer','collab_vendor','manual','vendor_post','organizer_tag','image']::text[]),
  source_post_id    uuid references public.organizer_posts(id) on delete set null,
  source_permalink  text,
  announced_at      timestamptz,
  suppressed        boolean not null default false,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  unique (show_id, vendor_id)
);
create index if not exists show_vendors_show_idx on public.show_vendors (show_id) where status = 'confirmed' and not suppressed;

-- ── RLS: the platform owner reads the raw tables; nobody writes from the app (functions only) ──────────────────
do $$ declare t text; begin
  foreach t in array array['organizer_accounts','organizer_shows','vendor_profiles','organizer_posts','show_vendors'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_owner_read', t);
    execute format('create policy %I on public.%I for select to authenticated using (public._sv_is_owner())', t || '_owner_read', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('revoke insert, update, delete, truncate on public.%I from authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;

-- ── Storage: screenshots for the parser (never shown publicly) ─────────────────────────────────────────────────
insert into storage.buckets (id, name, public) values ('show-vendor-posts', 'show-vendor-posts', false)
on conflict (id) do nothing;
drop policy if exists show_vendor_posts_owner_read on storage.objects;
create policy show_vendor_posts_owner_read on storage.objects for select to authenticated
  using (bucket_id = 'show-vendor-posts' and public._sv_is_owner());
drop policy if exists show_vendor_posts_owner_insert on storage.objects;
create policy show_vendor_posts_owner_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'show-vendor-posts' and public._sv_is_owner());
drop policy if exists show_vendor_posts_owner_delete on storage.objects;
create policy show_vendor_posts_owner_delete on storage.objects for delete to authenticated
  using (bucket_id = 'show-vendor-posts' and public._sv_is_owner());

-- ── Intake: an organizer post to read ─────────────────────────────────────────────────────────────────────────
-- p_post: { id?, organizer, permalink?, caption?, posted_at?, image_paths?[] , intake: link|screenshot }
-- A link must be an Instagram post (/p/, /reel/, /tv/); the same post twice → { duplicate: true, post_id }.
create or replace function public.show_vendors_intake(p_post jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_handle text := public._sv_handle(p_post->>'organizer');
  v_link   text := nullif(btrim(coalesce(p_post->>'permalink', '')), '');
  v_code   text;
  v_caption text := nullif(btrim(coalesce(p_post->>'caption', '')), '');
  v_paths  text[] := coalesce((select array_agg(x) from jsonb_array_elements_text(coalesce(p_post->'image_paths', '[]'::jsonb)) x), '{}');
  v_intake text := coalesce(p_post->>'intake', case when v_paths = '{}' then 'link' else 'screenshot' end);
  v_id     uuid := coalesce(nullif(p_post->>'id', '')::uuid, gen_random_uuid());
  v_org    uuid;
  v_old    record;
  v_posted timestamptz;
begin
  if not public._sv_is_owner() then return jsonb_build_object('error', 'platform_owner_only'); end if;
  if v_handle is null then return jsonb_build_object('error', 'bad_organizer'); end if;
  if v_intake not in ('link', 'screenshot', 'collector') then return jsonb_build_object('error', 'bad_intake'); end if;
  if v_link is not null then
    v_code := substring(v_link from '^(?:https?://)?(?:www\.)?instagram\.com/(?:[A-Za-z0-9._]+/)?(?:p|reel|reels|tv)/([A-Za-z0-9_-]{5,40})');
    if v_code is null then return jsonb_build_object('error', 'bad_link'); end if;
    v_link := 'https://www.instagram.com/p/' || v_code || '/';
  end if;
  if v_intake = 'link' and v_link is null then return jsonb_build_object('error', 'link_required'); end if;
  if v_intake = 'screenshot' and v_caption is null and v_paths = '{}' then return jsonb_build_object('error', 'nothing_to_read'); end if;
  if array_length(v_paths, 1) > 10 then return jsonb_build_object('error', 'too_many_images'); end if;
  if exists (select 1 from unnest(v_paths) p where p !~ ('^' || v_id::text || '/[0-9]{1,2}\.(jpg|png|webp)$')) then
    return jsonb_build_object('error', 'bad_image_path');
  end if;
  if length(coalesce(v_caption, '')) > 2200 then return jsonb_build_object('error', 'caption_too_long'); end if;
  begin v_posted := nullif(p_post->>'posted_at', '')::timestamptz; exception when others then v_posted := null; end;

  select * into v_old from public.organizer_posts where id = v_id or (v_code is not null and shortcode = v_code) limit 1;
  if found then
    return jsonb_build_object('ok', true, 'duplicate', v_old.id <> v_id, 'post_id', v_old.id, 'status', v_old.status);
  end if;

  insert into public.organizer_accounts (username) values (v_handle)
  on conflict (platform, username) do update set active = true
  returning id into v_org;

  insert into public.organizer_posts (id, organizer_id, shortcode, permalink, caption, posted_at, intake, image_paths, created_by)
  values (v_id, v_org, v_code, v_link, v_caption, v_posted, v_intake, v_paths, auth.uid());
  return jsonb_build_object('ok', true, 'duplicate', false, 'post_id', v_id, 'status', 'new');
end $$;

-- ── Which show is a post about? ────────────────────────────────────────────────────────────────────────────────
-- p: { organizer_id, name, date_from, date_to, city, state, venue, posted_at }
-- → { show_id | null, method: 'organizer' | 'name' | null, score, candidates: [...] }
-- Matched when: a show this organizer was matched to before overlaps the dates, or the name is ≥ 0.6 similar, the
-- dates overlap (no dates: the show starts within 45 days after the post), the place agrees (same city, similar
-- venue, or same state when the post names neither) and no other show is within 0.1. Never creates a show.
create or replace function public.show_vendors_match_show(p jsonb)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_from   date; v_to date;
  v_posted date := coalesce(nullif(p->>'posted_at', '')::timestamptz::date, current_date);
  v_name   text := public._csf_norm_name(nullif(btrim(coalesce(p->>'name', '')), ''));
  v_city   text := lower(nullif(btrim(coalesce(p->>'city', '')), ''));
  v_state  text := upper(nullif(btrim(coalesce(p->>'state', '')), ''));
  v_venue  text := lower(nullif(btrim(coalesce(p->>'venue', '')), ''));
  v_org    uuid := nullif(p->>'organizer_id', '')::uuid;
  v_cands  jsonb;
  v_best   jsonb; v_second jsonb;
begin
  if not public._sv_is_owner() then return jsonb_build_object('error', 'platform_owner_only'); end if;
  begin v_from := nullif(p->>'date_from', '')::date; exception when others then v_from := null; end;
  begin v_to := nullif(p->>'date_to', '')::date; exception when others then v_to := null; end;
  v_to := coalesce(v_to, v_from);
  if length(coalesce(v_state, '')) <> 2 then v_state := null; end if;

  with c as (
    select s.id, s.name, s.start_date, s.end_date, s.city, s.state, s.venue,
           exists (select 1 from public.organizer_shows os where os.organizer_id = v_org and os.show_id = s.id) as remembered,
           -- Organizers add a venue or theme to the show's name ("West Coast Hobby Expo - Lakewood Center Card &
           -- Collectibles Show"), so a show name found whole inside the post's name (or the reverse) counts too,
           -- when the shorter one is 10+ characters. It counts as 0.85, so an exact name still wins over a longer one.
           case when v_name is null then 0
                else greatest(similarity(public._csf_norm_name(s.name), v_name),
                       case when least(length(public._csf_norm_name(s.name)), length(v_name)) >= 10
                            then 0.85 * greatest(word_similarity(public._csf_norm_name(s.name), v_name),
                                                 word_similarity(v_name, public._csf_norm_name(s.name))) else 0 end) end as sim,
           (v_city is not null and lower(btrim(coalesce(s.city, ''))) = v_city) as same_city,
           (v_venue is not null and similarity(lower(coalesce(s.venue, '')), v_venue) >= 0.5) as same_venue,
           (v_state is not null and upper(btrim(coalesce(s.state, ''))) = v_state) as same_state
      from public.shows s
     where s.start_date is not null
       and nullif(to_jsonb(s)->>'merged_into', '') is null
       and case when v_from is not null
                then s.start_date <= v_to + 1 and coalesce(s.end_date, s.start_date) >= v_from - 1
                else s.start_date between v_posted - 1 and v_posted + 45 end
  ), scored as (
    select c.*, case when remembered then 1.0 else sim end as score,
           (same_city or same_venue or (v_city is null and v_venue is null and (same_state or v_state is null))) as place_ok
      from c
     where remembered or sim >= 0.2 or same_city or same_venue
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'start_date', start_date, 'end_date', end_date,
           'city', city, 'state', state, 'venue', venue, 'score', round(score::numeric, 3), 'remembered', remembered,
           'place_ok', place_ok) order by score desc, start_date), '[]'::jsonb)
    into v_cands
    from (select * from scored order by score desc, start_date limit 6) x;

  -- Only shows in the right place can match; candidates still lists the rest for review.
  select x into v_best from jsonb_array_elements(v_cands) x where (x->>'place_ok')::boolean limit 1;
  select x into v_second from jsonb_array_elements(v_cands) x where (x->>'place_ok')::boolean offset 1 limit 1;
  if v_best is not null and (v_best->>'remembered')::boolean
     and coalesce((v_second->>'remembered')::boolean, false) = false then
    return jsonb_build_object('show_id', v_best->>'id', 'method', 'organizer', 'score', 1, 'candidates', v_cands);
  end if;
  if v_best is not null and (v_best->>'score')::numeric >= 0.6 and (v_best->>'place_ok')::boolean
     and (v_second is null or (v_second->>'score')::numeric < (v_best->>'score')::numeric - 0.1) then
    return jsonb_build_object('show_id', v_best->>'id', 'method', 'name', 'score', (v_best->>'score')::numeric, 'candidates', v_cands);
  end if;
  return jsonb_build_object('show_id', null, 'method', null, 'score', coalesce((v_cands->0->>'score')::numeric, 0), 'candidates', v_cands);
end $$;

-- ── Publish a reviewed post's vendors to a show ────────────────────────────────────────────────────────────────
-- p_vendors: [{ username, display_name?, categories?[], category_confidence?, status: confirmed|likely,
--               evidence: caption|header|image|manual, bio?, website?, is_professional?, ig_user_id? }]
-- Idempotent: publishing again adds sources, never downgrades confirmed, never brings back a removed or
-- suppressed vendor. → { ok, added, updated, skipped: [{username, reason}] }
create or replace function public.show_vendors_publish(p_post uuid, p_show text, p_vendors jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_post   public.organizer_posts;
  v        jsonb;
  v_handle text;
  v_vid    uuid;
  v_vend   public.vendor_profiles;
  v_cats   text[];
  v_status text;
  v_src    text;
  v_old    public.show_vendors;
  v_added  int := 0; v_updated int := 0;
  v_skip   jsonb := '[]'::jsonb;
  v_seen   text[] := '{}';
begin
  if not public._sv_is_owner() then return jsonb_build_object('error', 'platform_owner_only'); end if;
  select * into v_post from public.organizer_posts where id = p_post for update;
  if not found then return jsonb_build_object('error', 'post_not_found'); end if;
  if v_post.status in ('new', 'parsing') then return jsonb_build_object('error', 'not_read_yet'); end if;
  if not exists (select 1 from public.shows where id = p_show and nullif(to_jsonb(shows)->>'merged_into', '') is null) then
    return jsonb_build_object('error', 'show_not_found');
  end if;
  if jsonb_typeof(coalesce(p_vendors, 'null')) <> 'array' then return jsonb_build_object('error', 'bad_vendors'); end if;
  if jsonb_array_length(p_vendors) > 300 then return jsonb_build_object('error', 'too_many_vendors'); end if;

  for v in select * from jsonb_array_elements(p_vendors) loop
    v_handle := public._sv_handle(v->>'username');
    if v_handle is null then
      v_skip := v_skip || jsonb_build_object('username', v->>'username', 'reason', 'bad_username'); continue;
    end if;
    if v_handle = any (v_seen) then continue; end if;
    v_seen := v_seen || v_handle;
    v_status := case when v->>'status' = 'confirmed' then 'confirmed' else 'likely' end;
    v_src := case v->>'evidence' when 'image' then 'image' when 'header' then 'collab_organizer'
                                 when 'manual' then 'manual' else 'caption' end;
    v_cats := coalesce((select array_agg(distinct c) from jsonb_array_elements_text(coalesce(v->'categories', '[]'::jsonb)) c
                         where c in ('sports', 'tcg', 'other')), null);

    insert into public.vendor_profiles (username) values (v_handle)
    on conflict (platform, username) do nothing;
    select * into v_vend from public.vendor_profiles where platform = 'instagram' and username = v_handle for update;
    if v_vend.suppressed then
      v_skip := v_skip || jsonb_build_object('username', v_handle, 'reason', 'suppressed'); continue;
    end if;
    update public.vendor_profiles set
        display_name = coalesce(nullif(btrim(v->>'display_name'), ''), display_name),
        bio = coalesce(nullif(left(v->>'bio', 1000), ''), bio),
        website = coalesce(nullif(left(v->>'website', 300), ''), website),
        is_professional = coalesce((v->>'is_professional')::boolean, is_professional),
        ig_user_id = coalesce(nullif(v->>'ig_user_id', ''), ig_user_id),
        categories = case when v_cats is not null then v_cats else categories end,
        category_confidence = case when v_cats is not null then
                                least(1, greatest(0, coalesce(nullif(v->>'category_confidence', '')::numeric, 1))) else category_confidence end,
        categories_checked_at = case when v_cats is not null then now() else categories_checked_at end,
        updated_at = now()
      where id = v_vend.id;
    v_vid := v_vend.id;

    select * into v_old from public.show_vendors where show_id = p_show and vendor_id = v_vid for update;
    if found then
      if v_old.suppressed or v_old.status = 'removed' then
        v_skip := v_skip || jsonb_build_object('username', v_handle, 'reason', 'removed'); continue;
      end if;
      update public.show_vendors set
          status = case when status = 'confirmed' or v_status = 'confirmed' then 'confirmed' else 'likely' end,
          sources = (select array_agg(distinct s) from unnest(sources || v_src) s),
          source_post_id = coalesce(source_post_id, p_post),
          source_permalink = coalesce(source_permalink, v_post.permalink),
          announced_at = least(announced_at, coalesce(v_post.posted_at, v_post.created_at)),
          updated_at = now()
        where id = v_old.id;
      v_updated := v_updated + 1;
    else
      insert into public.show_vendors (show_id, vendor_id, status, sources, source_post_id, source_permalink, announced_at)
      values (p_show, v_vid, v_status, array[v_src], p_post, v_post.permalink, coalesce(v_post.posted_at, v_post.created_at));
      v_added := v_added + 1;
    end if;
  end loop;

  update public.organizer_posts set status = 'published', matched_show_id = p_show, published_at = now(),
         is_vendor_announcement = true, updated_at = now()
   where id = p_post;
  insert into public.organizer_shows (organizer_id, show_id) values (v_post.organizer_id, p_show)
  on conflict do nothing;
  return jsonb_build_object('ok', true, 'added', v_added, 'updated', v_updated, 'skipped', v_skip);
end $$;

-- ── Ignore a post / remove or restore a vendor at a show / hide a vendor everywhere ────────────────────────────
create or replace function public.show_vendors_ignore(p_post uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public._sv_is_owner() then return jsonb_build_object('error', 'platform_owner_only'); end if;
  update public.organizer_posts set status = 'ignored', updated_at = now() where id = p_post and status <> 'published';
  if not found then return jsonb_build_object('error', 'not_found_or_published'); end if;
  return jsonb_build_object('ok', true);
end $$;

-- p_action: remove (sticks: later posts never bring it back) | restore | confirm | likely
create or replace function public.show_vendors_set(p_id uuid, p_action text)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public._sv_is_owner() then return jsonb_build_object('error', 'platform_owner_only'); end if;
  if p_action not in ('remove', 'restore', 'confirm', 'likely') then return jsonb_build_object('error', 'bad_action'); end if;
  update public.show_vendors set
      status = case p_action when 'remove' then 'removed' when 'restore' then 'confirmed' when 'confirm' then 'confirmed' else 'likely' end,
      suppressed = (p_action = 'remove'),
      updated_at = now()
    where id = p_id;
  if not found then return jsonb_build_object('error', 'not_found'); end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.show_vendors_suppress_vendor(p_vendor uuid, p_suppress boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public._sv_is_owner() then return jsonb_build_object('error', 'platform_owner_only'); end if;
  update public.vendor_profiles set suppressed = coalesce(p_suppress, true), updated_at = now() where id = p_vendor;
  if not found then return jsonb_build_object('error', 'not_found'); end if;
  return jsonb_build_object('ok', true);
end $$;

-- ── Admin list: recent posts and the shows that have vendor lists ──────────────────────────────────────────────
create or replace function public.show_vendors_admin_list(p_limit int default 50)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public._sv_is_owner() then return jsonb_build_object('error', 'platform_owner_only'); end if;
  return jsonb_build_object(
    'posts', coalesce((select jsonb_agg(x order by x.created_at desc) from (
        select p.id, p.status, p.intake, p.permalink, p.caption, p.posted_at, p.created_at, p.error, p.parsed,
               p.matched_show_id, p.is_vendor_announcement, p.image_paths, o.username as organizer,
               (select name from public.shows where id = p.matched_show_id) as show_name
          from public.organizer_posts p join public.organizer_accounts o on o.id = p.organizer_id
         order by p.created_at desc limit least(greatest(coalesce(p_limit, 50), 1), 200)) x), '[]'::jsonb),
    'shows', coalesce((select jsonb_agg(x order by x.start_date desc nulls last) from (
        select s.id, s.name, s.start_date, s.end_date, s.city, s.state,
               count(*) filter (where sv.status = 'confirmed' and not sv.suppressed) as confirmed,
               count(*) filter (where sv.status = 'likely' and not sv.suppressed) as likely,
               count(*) filter (where sv.status = 'removed' or sv.suppressed) as removed,
               jsonb_agg(jsonb_build_object('id', sv.id, 'username', vp.username, 'display_name', vp.display_name,
                   'categories', vp.categories, 'status', sv.status, 'suppressed', sv.suppressed or vp.suppressed,
                   'vendor_id', vp.id, 'sources', sv.sources) order by vp.username) as vendors
          from public.show_vendors sv
          join public.shows s on s.id = sv.show_id
          join public.vendor_profiles vp on vp.id = sv.vendor_id
         group by s.id, s.name, s.start_date, s.end_date, s.city, s.state) x), '[]'::jsonb));
end $$;

-- ── Public: a show's vendor list (confirmed, not suppressed) ──────────────────────────────────────────────────
-- dealer_handle: the CardShow dealer who verified this Instagram account (instant listing), when there is one.
create or replace function public.get_show_vendors(p_show_id text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_has_dsa boolean := to_regclass('public.dealer_social_accounts') is not null;
  v_vendors jsonb;
  v_sources jsonb;
  v_dealer_cats jsonb;
begin
  if not exists (select 1 from public.shows where id = p_show_id) then return jsonb_build_object('error', 'not_found'); end if;
  execute format($q$
    select coalesce(jsonb_agg(jsonb_build_object(
             'username', vp.username, 'display_name', coalesce(nullif(vp.display_name, ''), vp.username),
             'categories', vp.categories, 'claimed', vp.claimed_seller_id is not null, 'dealer_handle', %s,
             'announced_at', sv.announced_at, 'source_permalink', sv.source_permalink, 'organizer', o.username)
           order by lower(coalesce(nullif(vp.display_name, ''), vp.username))), '[]'::jsonb)
      from public.show_vendors sv
      join public.vendor_profiles vp on vp.id = sv.vendor_id
      left join public.organizer_posts p on p.id = sv.source_post_id
      left join public.organizer_accounts o on o.id = p.organizer_id
     where sv.show_id = $1 and sv.status = 'confirmed' and not sv.suppressed and not vp.suppressed $q$,
    -- else a seller in this show whose profile Instagram is that handle, so the two lists can show them once.
    'coalesce(' || case when v_has_dsa then
      '(select se.handle from public.dealer_social_accounts d join public.sellers se on se.id = d.seller_id
         where d.platform = ''instagram'' and d.username = vp.username and d.verified_at is not null
           and d.revoked_at is null limit 1)'
    else 'null::text' end || ',
      (select se.handle from public.show_sellers ss join public.sellers se on se.id = ss.seller_id
        where ss.show_id = $1 and lower(ltrim(btrim(coalesce(se.instagram, '''')), ''@'')) = vp.username limit 1))')
    into v_vendors using p_show_id;

  select coalesce(jsonb_agg(x order by x.posted_at desc nulls last), '[]'::jsonb) into v_sources from (
    select distinct on (o.username) o.username as organizer, p.permalink, coalesce(p.posted_at, p.created_at) as posted_at
      from public.organizer_posts p join public.organizer_accounts o on o.id = p.organizer_id
     where p.matched_show_id = p_show_id and p.status = 'published'
       and exists (select 1 from public.show_vendors sv where sv.source_post_id = p.id and sv.status = 'confirmed' and not sv.suppressed)
     order by o.username, coalesce(p.posted_at, p.created_at) desc) x;

  -- What each CardShow seller in the show sells (sports / tcg / other), from the categories of their public
  -- listings at this show, for "What you'll find". Category first, else a known subcategory.
  select coalesce(jsonb_object_agg(h, cats), '{}'::jsonb) into v_dealer_cats from (
    select se.handle as h, jsonb_agg(distinct k.c) as cats
      from public.show_sellers ss join public.sellers se on se.id = ss.seller_id
      join public.inventory i on i.seller_id = se.id
      cross join lateral (select case
           when i.category = 'Sports' then 'sports' when i.category = 'TCG' then 'tcg' when i.category = 'Non-Sport' then 'other'
           when i.subcategory ~* '^(marvel|star wars|disney|dc|star trek|other non-sport)$' then 'other'
           when i.subcategory ~* '^(pok[eé]mon|magic|yu-gi-oh|one piece|disney lorcana|lorcana|digimon|dragon ball|gundam|flesh and blood|star wars unlimited|weiss schwarz|union arena|other tcg)' then 'tcg'
           when i.subcategory ~* '^(baseball|basketball|football|hockey|soccer|golf|boxing|mma|wrestling|racing|tennis|other sport)' then 'sports'
         end as c) k
     where ss.show_id = p_show_id and se.handle is not null and k.c is not null
       and (i.pickup_show_id = p_show_id or exists (select 1 from public.show_inventory si where si.show_id = p_show_id and si.card_id = i.id))
       and public._listing_is_public(i.status, i.listing_status, i.early_access_until, to_jsonb(i)->>'trust_flag')
     group by se.handle) d;

  return jsonb_build_object('show_id', p_show_id, 'count', jsonb_array_length(v_vendors), 'vendors', v_vendors, 'sources', v_sources,
                            'dealer_categories', v_dealer_cats);
end $$;

drop view if exists public.v_show_vendors_public;
create view public.v_show_vendors_public as
  select sv.show_id, coalesce(nullif(vp.display_name, ''), vp.username) as display_name, vp.username, vp.categories,
         sv.status, sv.source_permalink, sv.announced_at, (vp.claimed_seller_id is not null) as claimed
    from public.show_vendors sv join public.vendor_profiles vp on vp.id = sv.vendor_id
   where sv.status = 'confirmed' and not sv.suppressed and not vp.suppressed;
grant select on public.v_show_vendors_public to anon, authenticated, service_role;

-- ── Grants ────────────────────────────────────────────────────────────────────────────────────────────────────
revoke all on function public.show_vendors_intake(jsonb) from public, anon;
revoke all on function public.show_vendors_match_show(jsonb) from public, anon;
revoke all on function public.show_vendors_publish(uuid, text, jsonb) from public, anon;
revoke all on function public.show_vendors_ignore(uuid) from public, anon;
revoke all on function public.show_vendors_set(uuid, text) from public, anon;
revoke all on function public.show_vendors_suppress_vendor(uuid, boolean) from public, anon;
revoke all on function public.show_vendors_admin_list(int) from public, anon;
grant execute on function public.show_vendors_intake(jsonb), public.show_vendors_match_show(jsonb),
  public.show_vendors_publish(uuid, text, jsonb), public.show_vendors_ignore(uuid), public.show_vendors_set(uuid, text),
  public.show_vendors_suppress_vendor(uuid, boolean), public.show_vendors_admin_list(int) to authenticated, service_role;
grant execute on function public.get_show_vendors(text) to anon, authenticated, service_role;

-- Check: returns 6.
-- select count(*) from pg_proc where proname in ('show_vendors_intake','show_vendors_match_show','show_vendors_publish',
--   'show_vendors_set','show_vendors_admin_list','get_show_vendors');
