-- =====================================================================
-- OddFramed: limit free accounts per network.
-- Run once in Supabase -> SQL Editor (after the security migration).
-- Safe to run more than once.
--
-- At sign-up the server stores a keyed hash of the visitor's network address
-- (never the address itself). When too many new accounts come from the same
-- network, the newest ones keep working but cannot upload on the free plan.
-- Paid plans are never affected.
-- =====================================================================

begin;

create table if not exists public.signup_ips (
  user_id    uuid primary key references public.users(id) on delete cascade,
  ip_hash    text not null,
  created_at timestamptz not null default now()
);
create index if not exists signup_ips_hash_created_idx on public.signup_ips (ip_hash, created_at desc);

-- Only the server (service role) may read or write it.
alter table public.signup_ips enable row level security;
revoke all on public.signup_ips from anon, authenticated;

-- Set by the server at sign-up; users cannot change it (their column grants
-- only allow full_name and avatar_url).
alter table public.users add column if not exists free_uploads_blocked boolean not null default false;

-- Same quota trigger as before, plus the blocked-free-account check.
create or replace function public.enforce_photo_quota()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_plan    text;
  v_used    bigint;
  v_blocked boolean;
  v_count   integer;
begin
  if auth.uid() is not null and new.user_id is distinct from auth.uid() then
    raise exception 'new row violates row-level security policy for table "photos"'
      using errcode = '42501';
  end if;

  select plan::text, storage_used, free_uploads_blocked into v_plan, v_used, v_blocked
    from public.users where id = new.user_id for update;
  if not found then
    raise exception 'User profile not found';
  end if;

  if lower(coalesce(v_plan, 'free')) = 'free' and v_blocked then
    raise exception 'Free uploads are limited to a few accounts per network. Upgrade to keep uploading.';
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

commit;
