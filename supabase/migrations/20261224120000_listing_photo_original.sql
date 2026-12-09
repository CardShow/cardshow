-- Listing photo rule: a seller photo counts whether it was saved as a crop or only as the full photo.
-- Photos added through an assistant (photo link page, add_cards_from_photos) were saved with
-- original_key only, so publish_listings() refused them as "No photo" even though the photo was there.
-- Re-runnable.

-- 1. Those photos get crop_key = their full photo, so the app's thumbnails show them too.
update public.card_captures
   set crop_key = original_key
 where crop_key is null and original_key is not null and deleted_at is null;

-- 2. The rule accepts either key from now on.
create or replace function public._listing_photo_state(p_capture_id text) returns text
language plpgsql stable security definer set search_path = public as $$
declare v_row record;
begin
  if p_capture_id is null or p_capture_id = '' then return 'no_photo'; end if;
  if to_regclass('public.card_captures') is null then return 'no_photo'; end if;
  execute 'select coalesce(nullif(crop_key, ''''), nullif(original_key, '''')) as photo_key, uploaded_at, deleted_at
             from public.card_captures where id = $1::uuid'
    into v_row using p_capture_id;
  if v_row is null or v_row.deleted_at is not null or v_row.photo_key is null then return 'no_photo'; end if;
  if v_row.uploaded_at is null then return 'photo_uploading'; end if;
  return null;
end $$;
revoke all on function public._listing_photo_state(text) from public, anon, authenticated;

-- Check: returns 0 (no live photo left without a crop_key).
select count(*) as photos_without_crop_key from public.card_captures
 where crop_key is null and original_key is not null and deleted_at is null;
