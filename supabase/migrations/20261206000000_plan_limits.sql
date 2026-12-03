-- New plan limits, about 10 MB per photo on every plan:
--   free   500 MB,     50 photos
--   pro     25 GB,  2,500 photos
--   ultra  150 GB, 15,000 photos
-- The upload checks in the app use the same numbers (src/lib/constants.ts);
-- keep both in sync. Safe to run more than once.

create or replace function public.plan_storage_limit(p_plan text)
returns bigint language sql immutable set search_path = '' as $$
  select case lower(coalesce(p_plan, 'free'))
           when 'pro'   then 26843545600::bigint    -- 25 GB
           when 'ultra' then 161061273600::bigint   -- 150 GB
           else              524288000::bigint      -- 500 MB
         end
$$;

create or replace function public.plan_photo_limit(p_plan text)
returns integer language sql immutable set search_path = '' as $$
  select case lower(coalesce(p_plan, 'free'))
           when 'pro'   then 2500
           when 'ultra' then 15000
           else              50
         end
$$;
