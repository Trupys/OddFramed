-- Pixel size of each photo, so pages can reserve the right amount of space
-- before an image loads (stops the gallery grid from jumping while loading).
-- The uploader should fill these in; existing rows can stay empty.
-- The site works with or without this migration.
alter table public.photos
  add column if not exists width integer check (width > 0),
  add column if not exists height integer check (height > 0);

-- The site reads photos in upload order, a page of 1000 at a time.
create index if not exists photos_created_at_id_idx on public.photos (created_at, id);
