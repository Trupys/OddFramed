-- New defaults (Settings):
--   * Theme: follow the device ("system") instead of always light.
--   * The map's photo card: the photo, title, place and date. Exposure and
--     camera become extras, joined by two new ones: collection and
--     description.
-- Settings nobody has changed yet still hold the old card default
-- ({title,place,exposure,camera}); they move to the new one. Settings a user
-- chose stay as they are. Run once in Supabase -> SQL Editor, after the
-- earlier migrations. Safe to run more than once.

alter table public.user_settings alter column theme set default 'system';

alter table public.user_settings drop constraint if exists user_settings_map_card_values;
alter table public.user_settings add constraint user_settings_map_card_values
  check (map_card <@ array['title', 'place', 'date', 'collection', 'description', 'exposure', 'camera']::text[]);

alter table public.user_settings alter column map_card set default '{title}';

update public.user_settings
   set map_card = '{title}'
 where map_card = '{title,place,exposure,camera}';
