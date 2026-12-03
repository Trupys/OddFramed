-- What the photo card on the map shows (Settings -> Map): any of title,
-- place, date, exposure (aperture, shutter, ISO) and camera (camera and
-- lens); the photo itself always shows. Run once in Supabase -> SQL Editor,
-- after the earlier migrations. Safe to run more than once. Until it runs,
-- the card shows the default and the setting can't be saved.

alter table public.user_settings
  add column if not exists map_card text[] not null default '{title,place,exposure,camera}';

alter table public.user_settings drop constraint if exists user_settings_map_card_values;
alter table public.user_settings add constraint user_settings_map_card_values
  check (map_card <@ array['title', 'place', 'date', 'exposure', 'camera']::text[]);
