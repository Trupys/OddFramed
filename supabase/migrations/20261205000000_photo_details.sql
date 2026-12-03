-- =====================================================================
-- OddFramed: more photo details, small previews, and "Unsorted".
-- Run once in Supabase -> SQL Editor, after the earlier migrations.
-- Safe to run more than once. The site keeps working before it is run
-- (the new details simply aren't saved until then).
--
--   focal_length   "16.9 mm"
--   exposure_bias  "+0.7 EV"
--   place          "Glenfinnan, United Kingdom" (looked up from the location)
--   thumb_key      a small JPEG preview in R2 (photos/<user>/..._thumb.jpg),
--                  so galleries and the map don't load full-size originals
--
-- Also: photos uploaded without a collection used to go to "new-collection"
-- (shown as "New Collection"); they now live in "unsorted" ("Unsorted").
-- =====================================================================

begin;

alter table public.photos add column if not exists focal_length text;
alter table public.photos add column if not exists exposure_bias text;
alter table public.photos add column if not exists place text;
alter table public.photos add column if not exists thumb_key text;

alter table public.photos drop constraint if exists photos_detail_lengths;
alter table public.photos add constraint photos_detail_lengths
  check (
    (focal_length is null or char_length(focal_length) <= 20)
    and (exposure_bias is null or char_length(exposure_bias) <= 20)
    and (place is null or char_length(place) <= 160)
  ) not valid;

-- The preview must live in the owner's own folder, like the photo itself.
alter table public.photos drop constraint if exists photos_thumb_in_owner_folder;
alter table public.photos add constraint photos_thumb_in_owner_folder
  check (thumb_key is null or thumb_key like 'photos/' || user_id::text || '/%') not valid;

-- Users may edit the new descriptive fields (never thumb_key: the server sets it).
grant update (focal_length, exposure_bias, place) on public.photos to authenticated;

-- "New Collection" -> "Unsorted", unless someone deliberately made a
-- collection called "New Collection" (then it keeps its photos).
update public.photos p
   set collection_slug = 'unsorted'
 where p.collection_slug = 'new-collection'
   and not exists (
     select 1 from public.collections c where c.user_id = p.user_id and c.slug = 'new-collection'
   );

commit;
