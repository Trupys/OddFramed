-- =====================================================================
-- OddFramed: collections and their photos stay together, old sign-up
-- records are cleared daily, and photo locations must be real places.
--
-- Run once in Supabase -> SQL Editor, after 20261211. Safe to run more than
-- once, and to run before or after the matching site version is live.
--
-- What it fixes:
--   * A collection's record could be renamed or deleted straight through
--     Supabase's API while its photos kept the old name. The site then showed
--     that name as a collection of its own, so the collection limit could be
--     dodged (one extra collection per photo). Now renaming a collection
--     moves its photos with it, and deleting one moves any photos still in it
--     to Unsorted. (The site's own rename and delete already do both, so
--     nothing changes for it.)
--   * The codes used to limit free accounts per network are deleted after
--     90 days, as the Privacy page says, every night (with pg_cron, which
--     this switches on), not only when someone signs in.
--   * A photo's location must be a real place (latitude -90..90, longitude
--     -180..180); a made-up one could break that user's map.
-- =====================================================================

begin;

-- 1. A collection's photos follow it ---------------------------------------
create or replace function public.collection_moves_photos()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    if new.slug is distinct from old.slug then
      update public.photos
         set collection_slug = new.slug
       where user_id = old.user_id
         and collection_slug = old.slug;
    end if;
    return new;
  end if;

  -- Deleted: photos still in it go to Unsorted (which needs no record).
  if old.slug not in ('unsorted', 'new-collection') then
    update public.photos
       set collection_slug = 'unsorted'
     where user_id = old.user_id
       and collection_slug = old.slug;
  end if;
  return old;
end;
$$;
revoke execute on function public.collection_moves_photos() from public, anon, authenticated;

drop trigger if exists collections_move_photos on public.collections;
create trigger collections_move_photos
  after update of slug or delete on public.collections
  for each row execute function public.collection_moves_photos();

-- 2. Real coordinates only ---------------------------------------------------
-- "not valid": existing rows aren't rechecked until they're next changed.
alter table public.photos drop constraint if exists photos_coordinates_range;
alter table public.photos add constraint photos_coordinates_range
  check (
    (latitude is null or latitude between -90 and 90)
    and (longitude is null or longitude between -180 and 180)
  ) not valid;

commit;

-- 3. Nightly clean-up of sign-up records (outside the transaction above, so a
--    project without pg_cron still gets parts 1 and 2). The site also clears
--    them at every sign-in.
do $$
begin
  begin
    create extension if not exists pg_cron;
    perform cron.schedule(
      'oddframed-clear-signup-ips',
      '17 3 * * *',
      $job$delete from public.signup_ips where created_at < now() - interval '90 days'$job$
    );
  exception when others then
    raise notice 'pg_cron is not available (%): old sign-up records are cleared at sign-in only.', sqlerrm;
  end;
end;
$$;
