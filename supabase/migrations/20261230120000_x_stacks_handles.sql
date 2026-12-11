-- X stack sales: sellers' X handles on public pages (step 1 of the integrated Take plan, 2026-12-11).
-- Run after 20261229120000_x_stacks_events.sql. Re-runnable.
--
-- A seller's X account is the one they linked with Sign in with X (dealer_social_accounts, platform 'x',
-- verified, not disconnected). Its handle and X user id are public on X already; CardShow shows them so buyers
-- can reach the seller on X (profile link, direct message) from card pages, storefronts and sale pages.
--
-- 1. _xs_seller_x(seller)            {handle, user_id, url, dm_url} or null
-- 2. _xs_seller_brief(seller)        now carries 'x' (sale page dealer strip, host, MCP get_event)
-- 3. get_seller_x_accounts(handles)  public: handle -> X account, for card pages and storefronts (max 50 handles)

begin;

create or replace function public._xs_seller_x(p_seller uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('handle', a.username, 'user_id', a.x_user_id,
           'url', 'https://x.com/' || a.username,
           'dm_url', case when a.x_user_id is not null
                          then 'https://x.com/messages/compose?recipient_id=' || a.x_user_id end)
    from public.dealer_social_accounts a
   where a.seller_id = p_seller and a.platform = 'x'
     and a.verified_at is not null and a.revoked_at is null
   order by a.verified_at desc
   limit 1
$$;
revoke all on function public._xs_seller_x(uuid) from public, anon, authenticated;

create or replace function public._xs_seller_brief(p_seller uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('handle', j->>'handle',
           'display_name', coalesce(nullif(j->>'display_name', ''), j->>'handle'),
           'logo_path', j->>'store_logo_path', 'url', '/d/' || (j->>'handle'),
           'x', public._xs_seller_x(p_seller))
    from (select to_jsonb(s) j from public.sellers s where s.id = p_seller) x
$$;
revoke all on function public._xs_seller_brief(uuid) from public, anon, authenticated;

-- Public: { "<cardshow handle>": {handle, user_id, url, dm_url}, ... } for sellers with a linked X account.
create or replace function public.get_seller_x_accounts(p_handles text[]) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(s.handle, public._xs_seller_x(s.id)), '{}'::jsonb)
    from public.sellers s
   where s.handle = any((coalesce(p_handles, '{}'))[1:50])
     and public._xs_seller_x(s.id) is not null
$$;
revoke all on function public.get_seller_x_accounts(text[]) from public;
grant execute on function public.get_seller_x_accounts(text[]) to anon, authenticated, service_role;

commit;

-- Check: returns 2 when the migration ran.
-- select count(*) from pg_proc where proname in ('_xs_seller_x', 'get_seller_x_accounts');
