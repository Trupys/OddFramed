-- =====================================================================
-- OddFramed: photo rows only through the site's server, collection limits
-- per plan, and length limits on everything users can write themselves.
--
-- Run once in Supabase -> SQL Editor, after the site version that saves and
-- deletes photos through its server is live (that version works with or
-- without this migration). Safe to run more than once.
--
-- What it fixes:
--   * Signed-in users could add or delete their own photo rows directly
--     through Supabase's API, skipping the site. Deleting a row that way
--     lowered their storage counter but left the file in storage, still
--     reachable by its address: unlimited free storage, and files with no
--     record of whose they are. Now only the server (service role) adds and
--     removes photo rows, together with their files. Users still edit their
--     photos' details.
--   * Users could create any number of collections. Now each plan has a
--     limit (besides Unsorted, which is always there): free 3, pro 100,
--     ultra 500. Accounts already above it keep their collections; they just
--     can't add more. The site checks the same numbers (COLLECTION_LIMITS in
--     src/lib/constants.ts): keep both in sync.
--   * Every collection now has a row: a photo moved to a collection name
--     that has none creates it (within the limit), so the limit can't be
--     dodged by naming collections only on photos.
--   * Text columns users can write directly get length limits.
-- =====================================================================

begin;

-- 1. Photo rows: added and removed by the server only --------------------
revoke insert, delete on public.photos from authenticated;
drop policy if exists "photos_insert_own" on public.photos;
drop policy if exists "photos_delete_own" on public.photos;

-- Profiles are written only by sign-up and the server (the display name the
-- user chooses lives in user_settings).
revoke update (full_name, avatar_url) on public.users from authenticated;
revoke update on public.users from authenticated;

-- 2. Collection limits ----------------------------------------------------
create or replace function public.plan_collection_limit(p_plan text)
returns integer language sql immutable set search_path = '' as $$
  select case lower(coalesce(p_plan, 'free'))
           when 'pro'   then 100
           when 'ultra' then 500
           else              3
         end
$$;

-- (Re)created below; dropped first so the backfill isn't limited.
drop trigger if exists collections_enforce_limit on public.collections;
drop trigger if exists photos_ensure_collection on public.photos;

-- Collections that so far existed only as a name on photos get their row
-- (titled from the name, as the site already shows them). "unsorted" and the
-- old "new-collection" are Unsorted, which needs no row.
insert into public.collections (user_id, title, slug, description)
select distinct on (p.user_id, p.collection_slug)
       p.user_id,
       initcap(replace(p.collection_slug, '-', ' ')),
       p.collection_slug,
       'Collection: ' || initcap(replace(p.collection_slug, '-', ' '))
  from public.photos p
 where p.collection_slug is not null
   and p.collection_slug not in ('', 'unsorted', 'new-collection')
   and not exists (
     select 1 from public.collections c
      where c.user_id = p.user_id and c.slug = p.collection_slug
   )
on conflict do nothing;

create or replace function public.enforce_collection_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_plan  text;
  v_count integer;
begin
  -- Refuse rows for someone else before looking at anyone's plan.
  -- (auth.uid() is null for the service role, which may add for anyone.)
  if auth.uid() is not null and new.user_id is distinct from auth.uid() then
    raise exception 'new row violates row-level security policy for table "collections"'
      using errcode = '42501';
  end if;

  -- Unsorted is always there and doesn't count.
  if new.slug in ('unsorted', 'new-collection') then
    return new;
  end if;

  -- Lock the user's row so parallel requests are checked one at a time.
  select plan::text into v_plan from public.users where id = new.user_id for update;
  if not found then
    raise exception 'User profile not found';
  end if;

  -- Already there (two saves into the same new collection at once): not a
  -- new collection. The unique index or "on conflict do nothing" handles it.
  if exists (
    select 1 from public.collections
     where user_id = new.user_id and slug = new.slug
  ) then
    return new;
  end if;

  select count(*) into v_count
    from public.collections
   where user_id = new.user_id
     and slug not in ('unsorted', 'new-collection');
  if v_count >= public.plan_collection_limit(v_plan) then
    raise exception 'Collection limit reached for the % plan. Upgrade to make more.', coalesce(v_plan, 'free');
  end if;
  return new;
end;
$$;
revoke execute on function public.enforce_collection_limit() from public, anon, authenticated;

create trigger collections_enforce_limit
  before insert on public.collections
  for each row execute function public.enforce_collection_limit();

-- A photo saved to (or moved to) a collection name without a row creates
-- the row, through the limit above.
create or replace function public.ensure_photo_collection()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and new.collection_slug is not distinct from old.collection_slug then
    return new;
  end if;
  if new.collection_slug is null or new.collection_slug in ('', 'unsorted', 'new-collection') then
    return new;
  end if;
  if not exists (
    select 1 from public.collections
     where user_id = new.user_id and slug = new.collection_slug
  ) then
    insert into public.collections (user_id, title, slug, description)
    values (
      new.user_id,
      initcap(replace(new.collection_slug, '-', ' ')),
      new.collection_slug,
      'Collection: ' || initcap(replace(new.collection_slug, '-', ' '))
    )
    on conflict do nothing;
  end if;
  return new;
end;
$$;
revoke execute on function public.ensure_photo_collection() from public, anon, authenticated;

-- Runs after photos_enforce_quota (triggers run in name order), so a full
-- plan stops a photo before any collection is made for it.
create trigger photos_ensure_collection
  before insert or update of collection_slug on public.photos
  for each row execute function public.ensure_photo_collection();

-- 3. Length limits (the site's own limits are smaller) ---------------------
-- "not valid": existing rows aren't rechecked until they're next changed.
alter table public.photos drop constraint if exists photos_text_lengths;
alter table public.photos add constraint photos_text_lengths
  check (
    char_length(title) <= 200
    and char_length(coalesce(description, '')) <= 2000
    and char_length(coalesce(collection_slug, '')) <= 120
    and char_length(coalesce(camera, '')) <= 200
    and char_length(coalesce(lens, '')) <= 200
    and char_length(coalesce(aperture, '')) <= 40
    and char_length(coalesce(shutter_speed, '')) <= 40
    and char_length(coalesce(iso, '')) <= 40
  ) not valid;

alter table public.collections drop constraint if exists collections_text_lengths;
alter table public.collections add constraint collections_text_lengths
  check (
    char_length(title) <= 100
    and char_length(slug) <= 120
    and char_length(coalesce(description, '')) <= 500
  ) not valid;

alter table public.user_settings drop constraint if exists user_settings_avatar_key_length;
alter table public.user_settings add constraint user_settings_avatar_key_length
  check (avatar_key is null or char_length(avatar_key) <= 300) not valid;

commit;
