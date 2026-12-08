-- Plans sized by storage, with generous photo counts on top:
--   free     1 GB,    100 photos
--   pro     50 GB, 10,000 photos
--   ultra  250 GB, no photo limit (null)
-- A null photo limit never stops an upload: the photo trigger's
-- "count >= plan_photo_limit(plan)" is then null, which is not true.
-- The upload checks in the app use the same numbers (src/lib/constants.ts);
-- keep both in sync. Limits only went up, so no account ends up over one.
-- Safe to run more than once.

create or replace function public.plan_storage_limit(p_plan text)
returns bigint language sql immutable set search_path = '' as $$
  select case lower(coalesce(p_plan, 'free'))
           when 'pro'   then 53687091200::bigint    -- 50 GB
           when 'ultra' then 268435456000::bigint   -- 250 GB
           else              1073741824::bigint     -- 1 GB
         end
$$;

create or replace function public.plan_photo_limit(p_plan text)
returns integer language sql immutable set search_path = '' as $$
  select case lower(coalesce(p_plan, 'free'))
           when 'pro'   then 10000
           when 'ultra' then null      -- no photo limit
           else              100
         end
$$;
