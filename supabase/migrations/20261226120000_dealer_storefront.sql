-- Dealer storefront: a bio and logo on getcardshow.com/d/<handle>, plus the shows the dealer is at.
-- Run after the sellers security, show pages and Card Shop Finder migrations. Re-runnable.
-- See CLAUDE.md "Dealer storefront".
--
-- 1. sellers.store_bio (up to 200 characters) and sellers.store_logo_path (a path in the public
--    store-logos bucket). The seller writes both through the normal own-row update (sellers security).
-- 2. Public store-logos bucket: anyone reads; a signed-in seller writes only in their own folder
--    (store-logos/<auth uid>/...).
-- 3. get_dealer_storefront(handle) also returns bio, logo_path, WhatsApp digits and the dealer's
--    upcoming shows (joined, listed, not over), each with the table number and its /s/<key> link.

begin;

alter table public.sellers
  add column if not exists store_bio text,
  add column if not exists store_logo_path text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'sellers_store_bio_len') then
    alter table public.sellers add constraint sellers_store_bio_len check (store_bio is null or char_length(store_bio) <= 200);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'sellers_store_logo_path_ok') then
    -- Only a path inside the seller's own folder (or nothing).
    alter table public.sellers add constraint sellers_store_logo_path_ok
      check (store_logo_path is null or store_logo_path = id::text || '/' || split_part(store_logo_path, '/', 2)
             and store_logo_path ~ '^[0-9a-f-]{36}/[A-Za-z0-9._-]{1,80}$');
  end if;
end $$;

-- sellers security revoked table-wide SELECT; new columns need their own grant.
grant select (store_bio, store_logo_path) on public.sellers to anon, authenticated;

-- Public bucket for storefront logos.
insert into storage.buckets (id, name, public)
values ('store-logos', 'store-logos', true)
on conflict (id) do update set public = true;

drop policy if exists store_logos_public_read on storage.objects;
create policy store_logos_public_read on storage.objects for select
  using (bucket_id = 'store-logos');
drop policy if exists store_logos_own_insert on storage.objects;
create policy store_logos_own_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'store-logos' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists store_logos_own_update on storage.objects;
create policy store_logos_own_update on storage.objects for update to authenticated
  using (bucket_id = 'store-logos' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'store-logos' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists store_logos_own_delete on storage.objects;
create policy store_logos_own_delete on storage.objects for delete to authenticated
  using (bucket_id = 'store-logos' and (storage.foldername(name))[1] = auth.uid()::text);

-- The storefront header. As 20261130120000, plus bio, logo_path, whatsapp (digits) and shows.
create or replace function public.get_dealer_storefront(p_handle text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare s jsonb; v_id uuid; v_count int; v_shows jsonb;
begin
  select to_jsonb(x) into s from public.sellers x where lower(x.handle) = lower(p_handle);
  if s is null then return jsonb_build_object('error', 'not_found'); end if;
  v_id := (s->>'id')::uuid;
  select count(*) into v_count from public.inventory i
   where i.seller_id = v_id and public._listing_is_public(i.status, i.listing_status, i.early_access_until, to_jsonb(i)->>'trust_flag');
  select coalesce(jsonb_agg(row order by row->>'start_date' nulls last, row->>'name'), '[]'::jsonb) into v_shows
    from (
      select jsonb_strip_nulls(jsonb_build_object(
               'id', sh.id, 'name', sh.name, 'start_date', sh.start_date,
               'end_date', coalesce(sh.end_date, sh.start_date),
               'venue', sh.venue, 'city', sh.city, 'state', sh.state,
               'table_number', nullif(btrim(ss.table_number::text), ''),
               'url', '/s/' || coalesce(nullif(to_jsonb(sh)->>'slug', ''), sh.id),
               'cards', (select count(*) from public.show_inventory si join public.inventory i on i.id = si.card_id
                          where si.show_id = sh.id and i.seller_id = v_id
                            and public._listing_is_public(i.status, i.listing_status, i.early_access_until, to_jsonb(i)->>'trust_flag'))
             )) || public._show_feed(sh.id) as row
        from public.show_sellers ss join public.shows sh on sh.id = ss.show_id
       where ss.seller_id = v_id
         and coalesce((to_jsonb(sh)->>'listed')::boolean, true)
         and to_jsonb(sh)->>'merged_into' is null
         and to_jsonb(sh)->>'feed_removed_at' is null
         and coalesce(sh.end_date, sh.start_date) >= current_date
       order by sh.start_date nulls last
       limit 10) z;
  return jsonb_strip_nulls(jsonb_build_object(
    'handle', s->>'handle',
    'display_name', coalesce(nullif(s->>'display_name', ''), s->>'handle'),
    'instagram', nullif(btrim(coalesce(s->>'instagram', ''), ' @'), ''),
    'whatsapp', nullif(regexp_replace(coalesce(s->>'whatsapp', ''), '[^0-9]', '', 'g'), ''),
    'bio', nullif(btrim(coalesce(s->>'store_bio', '')), ''),
    'logo_path', nullif(s->>'store_logo_path', ''),
    'listings', v_count,
    'shows', v_shows,
    'url', '/d/' || (s->>'handle')));
end $$;
revoke all on function public.get_dealer_storefront(text) from public;
grant execute on function public.get_dealer_storefront(text) to anon, authenticated;

commit;

-- Check (run after): expect 4.
--   select count(*) from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname like 'store_logos_%';
