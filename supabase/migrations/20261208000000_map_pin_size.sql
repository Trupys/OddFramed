-- How big photos appear on the map (Settings -> Map): small, medium or
-- large. Run once in Supabase -> SQL Editor, after the earlier migrations.
-- Safe to run more than once. Until it runs, photos show at the medium size
-- and the setting can't be saved.

alter table public.user_settings
  add column if not exists map_pin_size text not null default 'medium';

alter table public.user_settings drop constraint if exists user_settings_map_pin_size_values;
alter table public.user_settings add constraint user_settings_map_pin_size_values
  check (map_pin_size in ('small', 'medium', 'large'));
