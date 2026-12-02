-- =====================================================================
-- OddFramed: per-user settings (Settings page).
-- Run once in Supabase -> SQL Editor, after the earlier migrations.
-- Safe to run more than once. The site keeps working before it is run
-- (settings then show their defaults and can't be saved).
--
--   display_name     shown instead of the Google name (optional)
--   avatar_key       profile photo in R2, always avatars/<user id>/...
--   theme            light | dark | system
--   font             signature | clean | editorial | typewriter
--   cameras, lenses  the "camera bag": offered when editing a photo, and
--                    filled automatically from uploaded photos
--   default_collection  collection slug new uploads go to (optional)
--   strip_location   remove GPS from the stored photo files (the map
--                    location is still saved with the photo)
-- =====================================================================

begin;

create table if not exists public.user_settings (
  user_id            uuid primary key references public.users(id) on delete cascade,
  display_name       text check (display_name is null or char_length(display_name) between 1 and 60),
  avatar_key         text,
  theme              text not null default 'light' check (theme in ('light', 'dark', 'system')),
  font               text not null default 'signature' check (font in ('signature', 'clean', 'editorial', 'typewriter')),
  cameras            text[] not null default '{}',
  lenses             text[] not null default '{}',
  default_collection text check (default_collection is null or char_length(default_collection) <= 120),
  strip_location     boolean not null default true,
  updated_at         timestamptz not null default now()
);

-- The profile photo must live in the user's own avatars folder.
alter table public.user_settings drop constraint if exists user_settings_avatar_in_owner_folder;
alter table public.user_settings add constraint user_settings_avatar_in_owner_folder
  check (avatar_key is null or avatar_key like 'avatars/' || user_id::text || '/%');

-- Keep the camera bag a reasonable size (each name at most 80 characters).
alter table public.user_settings drop constraint if exists user_settings_gear_size;
alter table public.user_settings add constraint user_settings_gear_size
  check (
    cardinality(cameras) <= 100 and cardinality(lenses) <= 200
    and coalesce(char_length(array_to_string(cameras, '')), 0) <= 8000
    and coalesce(char_length(array_to_string(lenses, '')), 0) <= 16000
  );

-- Owner-only access.
alter table public.user_settings enable row level security;
revoke all on public.user_settings from anon;
grant select, insert, update on public.user_settings to authenticated;

drop policy if exists "user_settings_select_own" on public.user_settings;
drop policy if exists "user_settings_insert_own" on public.user_settings;
drop policy if exists "user_settings_update_own" on public.user_settings;
create policy "user_settings_select_own" on public.user_settings
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "user_settings_insert_own" on public.user_settings
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "user_settings_update_own" on public.user_settings
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

-- Existing users: start their camera bag with the cameras and lenses they
-- already have photos from.
insert into public.user_settings (user_id, cameras, lenses)
select u.id,
       coalesce((select array_agg(distinct p.camera order by p.camera)
                   from public.photos p
                  where p.user_id = u.id and nullif(trim(p.camera), '') is not null
                    and char_length(p.camera) <= 80), '{}'),
       coalesce((select array_agg(distinct p.lens order by p.lens)
                   from public.photos p
                  where p.user_id = u.id and nullif(trim(p.lens), '') is not null
                    and char_length(p.lens) <= 80), '{}')
  from public.users u
on conflict (user_id) do nothing;

commit;
