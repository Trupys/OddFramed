-- ==========================================
-- Supabase Database Schema for OddFramed SaaS
-- ==========================================

-- 1. Subscription Plan Enum
CREATE TYPE public.subscription_plan AS ENUM ('free', 'pro', 'ultra');

-- 2. Public Users Table (Synced with auth.users)
CREATE TABLE IF NOT EXISTS public.users (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  full_name TEXT,
  avatar_url TEXT,
  plan public.subscription_plan DEFAULT 'free'::public.subscription_plan NOT NULL,
  storage_used BIGINT DEFAULT 0 NOT NULL, -- Storage used in bytes
  stripe_customer_id TEXT,
  stripe_subscription_id TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL,
  updated_at TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

-- 3. Public Collections Table
CREATE TABLE IF NOT EXISTS public.collections (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  description TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

-- 4. Public Photos Table
CREATE TABLE IF NOT EXISTS public.photos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  file_name TEXT NOT NULL,
  file_size BIGINT NOT NULL, -- File size in bytes
  r2_key TEXT NOT NULL UNIQUE,
  public_url TEXT NOT NULL,
  collection_slug TEXT DEFAULT 'new-collection',
  latitude NUMERIC(10, 6),
  longitude NUMERIC(10, 6),
  taken_at TIMESTAMPTZ,
  camera TEXT,
  lens TEXT,
  aperture TEXT,
  shutter_speed TEXT,
  iso TEXT,
  description TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

-- Indexes for fast user photos & collections queries
CREATE INDEX IF NOT EXISTS photos_user_id_idx ON public.photos(user_id);
CREATE INDEX IF NOT EXISTS photos_collection_slug_idx ON public.photos(collection_slug);
CREATE INDEX IF NOT EXISTS collections_user_id_idx ON public.collections(user_id);

-- 5. Atomic Storage Counter Function
CREATE OR REPLACE FUNCTION public.increment_user_storage(p_user_id UUID, p_bytes BIGINT)
RETURNS VOID AS $$
BEGIN
  UPDATE public.users
  SET storage_used = GREATEST(0, storage_used + p_bytes),
      updated_at = NOW()
  WHERE id = p_user_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- 6. Trigger to Automatically Create Sync User Profile on Google OAuth Login
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER AS $$
BEGIN
  INSERT INTO public.users (id, email, full_name, avatar_url, plan, storage_used)
  VALUES (
    NEW.id,
    NEW.email,
    NEW.raw_user_meta_data->>'full_name',
    NEW.raw_user_meta_data->>'avatar_url',
    'free',
    0
  )
  ON CONFLICT (id) DO UPDATE SET
    email = EXCLUDED.email,
    full_name = COALESCE(EXCLUDED.full_name, public.users.full_name),
    avatar_url = COALESCE(EXCLUDED.avatar_url, public.users.avatar_url),
    updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Drop trigger if exists to avoid duplication errors
DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;

CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- 7. Enable Row Level Security (RLS)
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.collections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.photos ENABLE ROW LEVEL SECURITY;

-- Users RLS Policies
CREATE POLICY "Users can view their own profile" 
  ON public.users FOR SELECT 
  USING (auth.uid() = id);

CREATE POLICY "Users can update their own profile" 
  ON public.users FOR UPDATE 
  USING (auth.uid() = id);

-- Collections RLS Policies
DROP POLICY IF EXISTS "Anyone can view collections" ON public.collections;
DROP POLICY IF EXISTS "Users can insert their own collections" ON public.collections;
DROP POLICY IF EXISTS "Users can update their own collections" ON public.collections;
DROP POLICY IF EXISTS "Users can delete their own collections" ON public.collections;

CREATE POLICY "Anyone can view collections" 
  ON public.collections FOR SELECT 
  USING (true);

CREATE POLICY "Anyone can insert collections" 
  ON public.collections FOR INSERT 
  WITH CHECK (true);

CREATE POLICY "Anyone can update collections" 
  ON public.collections FOR UPDATE 
  USING (true);

CREATE POLICY "Anyone can delete collections" 
  ON public.collections FOR DELETE 
  USING (true);

-- Photos RLS Policies
DROP POLICY IF EXISTS "Users can view their own photos" ON public.photos;
DROP POLICY IF EXISTS "Anyone can view photos" ON public.photos;

CREATE POLICY "Anyone can view photos" 
  ON public.photos FOR SELECT 
  USING (true);

CREATE POLICY "Users can insert their own photos" 
  ON public.photos FOR INSERT 
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update their own photos" 
  ON public.photos FOR UPDATE 
  USING (auth.uid() = user_id);

CREATE POLICY "Users can delete their own photos" 
  ON public.photos FOR DELETE 
  USING (auth.uid() = user_id);
