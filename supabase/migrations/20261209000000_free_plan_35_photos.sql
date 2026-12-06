-- Free accounts can keep up to 35 photos (was 50). Storage limits are
-- unchanged:
--   free   500 MB,     35 photos
--   pro     25 GB,  2,500 photos
--   ultra  150 GB, 15,000 photos
-- The upload checks in the app use the same numbers (src/lib/constants.ts);
-- keep both in sync. Photos a free account already has above 35 stay; it just
-- can't upload more. Safe to run more than once.

create or replace function public.plan_photo_limit(p_plan text)
returns integer language sql immutable set search_path = '' as $$
  select case lower(coalesce(p_plan, 'free'))
           when 'pro'   then 2500
           when 'ultra' then 15000
           else              35
         end
$$;
