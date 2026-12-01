-- =====================================================================
-- OddFramed: security fixes, per-user data and plan limits.
-- Run once in Supabase -> SQL Editor (after the earlier migrations).
-- Safe to run more than once.
--
-- What it fixes (all were exploitable with the public anon key):
--   * Anyone could create, rename or delete ANY collection.
--   * Every photo row of every user was readable by anyone.
--   * Users could set their own `plan` to 'ultra' (free upgrade) or reset
--     `storage_used` to 0, by updating their own `users` row directly.
--   * Anyone could call increment_user_storage() for any user.
--   * Collection names were unique across ALL users ("Japan" could only
--     exist once on the whole site).
-- And it makes the database enforce plan limits, so they can't be bypassed
-- by calling the API directly.
-- =====================================================================

begin;

-- 1. Collection names: unique per user, not globally ---------------------
alter table public.collections drop constraint if exists collections_slug_key;
create unique index if not exists collections_user_slug_key on public.collections (user_id, slug);
create index if not exists photos_user_created_idx on public.photos (user_id, created_at desc);
create index if not exists photos_user_collection_idx on public.photos (user_id, collection_slug);

-- 2. Row Level Security: each user only sees and changes their own rows --
alter table public.users enable row level security;
alter table public.collections enable row level security;
alter table public.photos enable row level security;

drop policy if exists "Users can view their own profile" on public.users;
drop policy if exists "Users can update their own profile" on public.users;
drop policy if exists "users_select_own" on public.users;
drop policy if exists "users_update_own" on public.users;
create policy "users_select_own" on public.users
  for select to authenticated using ((select auth.uid()) = id);
create policy "users_update_own" on public.users
  for update to authenticated using ((select auth.uid()) = id) with check ((select auth.uid()) = id);

drop policy if exists "Anyone can view collections" on public.collections;
drop policy if exists "Anyone can insert collections" on public.collections;
drop policy if exists "Anyone can update collections" on public.collections;
drop policy if exists "Anyone can delete collections" on public.collections;
drop policy if exists "Users can insert their own collections" on public.collections;
drop policy if exists "Users can update their own collections" on public.collections;
drop policy if exists "Users can delete their own collections" on public.collections;
drop policy if exists "collections_select_own" on public.collections;
drop policy if exists "collections_insert_own" on public.collections;
drop policy if exists "collections_update_own" on public.collections;
drop policy if exists "collections_delete_own" on public.collections;
create policy "collections_select_own" on public.collections
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "collections_insert_own" on public.collections
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "collections_update_own" on public.collections
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "collections_delete_own" on public.collections
  for delete to authenticated using ((select auth.uid()) = user_id);

drop policy if exists "Anyone can view photos" on public.photos;
drop policy if exists "Users can view their own photos" on public.photos;
drop policy if exists "Users can insert their own photos" on public.photos;
drop policy if exists "Users can update their own photos" on public.photos;
drop policy if exists "Users can delete their own photos" on public.photos;
drop policy if exists "photos_select_own" on public.photos;
drop policy if exists "photos_insert_own" on public.photos;
drop policy if exists "photos_update_own" on public.photos;
drop policy if exists "photos_delete_own" on public.photos;
create policy "photos_select_own" on public.photos
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "photos_insert_own" on public.photos
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "photos_update_own" on public.photos
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "photos_delete_own" on public.photos
  for delete to authenticated using ((select auth.uid()) = user_id);

-- 3. Column privileges: what users may change themselves -----------------
-- Logged-out visitors get nothing.
revoke all on public.users, public.collections, public.photos from anon;

-- Plan, storage and billing columns are only changed by the server
-- (Stripe webhook, triggers) — never by the user.
revoke insert, update, delete on public.users from authenticated;
grant update (full_name, avatar_url) on public.users to authenticated;

-- Photos: users can edit the descriptive fields, never the file fields
-- (file_size, r2_key, public_url, user_id).
revoke update on public.photos from authenticated;
grant update (title, description, collection_slug, latitude, longitude, taken_at,
              camera, lens, aperture, shutter_speed, iso)
  on public.photos to authenticated;

-- New rows must point at the owner's own folder and have a real size.
alter table public.photos drop constraint if exists photos_r2_key_in_owner_folder;
alter table public.photos add constraint photos_r2_key_in_owner_folder
  check (r2_key like 'photos/' || user_id::text || '/%') not valid;
alter table public.photos drop constraint if exists photos_file_size_positive;
alter table public.photos add constraint photos_file_size_positive
  check (file_size > 0) not valid;

-- 4. Storage counter: kept exact by triggers, not by a public function --
drop function if exists public.increment_user_storage(uuid, bigint);

create or replace function public.sync_user_storage()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    update public.users
       set storage_used = storage_used + coalesce(new.file_size, 0), updated_at = now()
     where id = new.user_id;
  elsif tg_op = 'DELETE' then
    update public.users
       set storage_used = greatest(0, storage_used - coalesce(old.file_size, 0)), updated_at = now()
     where id = old.user_id;
  end if;
  return null;
end;
$$;
revoke execute on function public.sync_user_storage() from public, anon, authenticated;

drop trigger if exists photos_sync_user_storage on public.photos;
create trigger photos_sync_user_storage
  after insert or delete on public.photos
  for each row execute function public.sync_user_storage();

-- Recalculate everyone's usage from their actual photos (fixes past drift).
update public.users u
   set storage_used = coalesce((select sum(p.file_size) from public.photos p where p.user_id = u.id), 0);

-- 5. Plan limits, enforced by the database ------------------------------
-- Keep in sync with STORAGE_LIMITS / PHOTO_LIMITS in src/lib/constants.ts.
create or replace function public.plan_storage_limit(p_plan text)
returns bigint language sql immutable set search_path = '' as $$
  select case lower(coalesce(p_plan, 'free'))
           when 'pro'   then 53687091200::bigint     -- 50 GB
           when 'ultra' then 1099511627776::bigint   -- 1 TB
           else              209715200::bigint       -- 200 MB
         end
$$;

create or replace function public.plan_photo_limit(p_plan text)
returns integer language sql immutable set search_path = '' as $$
  select case lower(coalesce(p_plan, 'free'))
           when 'pro'   then 1000
           when 'ultra' then 25000
           else              20
         end
$$;

create or replace function public.enforce_photo_quota()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_plan  text;
  v_used  bigint;
  v_count integer;
begin
  -- This trigger runs before Row Level Security checks the new row, so refuse
  -- rows for someone else first: never look at (or lock) another user's plan.
  -- (auth.uid() is null for the service role, which may insert for anyone.)
  if auth.uid() is not null and new.user_id is distinct from auth.uid() then
    raise exception 'new row violates row-level security policy for table "photos"'
      using errcode = '42501';
  end if;

  -- Lock the user's row so parallel uploads are checked one at a time.
  select plan::text, storage_used into v_plan, v_used
    from public.users where id = new.user_id for update;
  if not found then
    raise exception 'User profile not found';
  end if;

  select count(*) into v_count from public.photos where user_id = new.user_id;
  if v_count >= public.plan_photo_limit(v_plan) then
    raise exception 'Photo limit reached for the % plan. Upgrade to upload more.', v_plan;
  end if;
  if v_used + coalesce(new.file_size, 0) > public.plan_storage_limit(v_plan) then
    raise exception 'Storage limit reached for the % plan. Upgrade to upload more.', v_plan;
  end if;
  return new;
end;
$$;
revoke execute on function public.enforce_photo_quota() from public, anon, authenticated;

drop trigger if exists photos_enforce_quota on public.photos;
create trigger photos_enforce_quota
  before insert on public.photos
  for each row execute function public.enforce_photo_quota();

-- 6. Harden the sign-up trigger (fixed search_path) ---------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.users (id, email, full_name, avatar_url, plan, storage_used)
  values (
    new.id,
    new.email,
    new.raw_user_meta_data->>'full_name',
    new.raw_user_meta_data->>'avatar_url',
    'free',
    0
  )
  on conflict (id) do update set
    email = excluded.email,
    full_name = coalesce(excluded.full_name, public.users.full_name),
    avatar_url = coalesce(excluded.avatar_url, public.users.avatar_url),
    updated_at = now();
  return new;
end;
$$;

commit;
