// Keep these limits in sync with public.plan_storage_limit / plan_photo_limit
// in supabase/migrations/20261202000000_security_and_quotas.sql — the database
// enforces them too.
export const STORAGE_LIMITS: Record<string, number> = {
  free: 200 * 1024 * 1024,          // 200 MB in bytes (Free tier)
  pro: 50 * 1024 * 1024 * 1024,      // 50 GB in bytes
  ultra: 1024 * 1024 * 1024 * 1024,  // 1 TB in bytes
};

export const PHOTO_LIMITS: Record<string, number> = {
  free: 20,     // 20 photos max for Free tier
  pro: 1000,    // 1,000 photos for Pro tier
  ultra: 25000, // 25,000 photos for Ultra tier
};

/** Largest single file accepted, on any plan. */
export const MAX_FILE_BYTES = 50 * 1024 * 1024;
/** Largest photo the backup upload route (through Vercel, ~4.5 MB body limit) can take. */
export const SERVER_UPLOAD_LIMIT = 4 * 1024 * 1024;

/**
 * Image types the site accepts. Only formats every browser can display:
 * HEIC, TIFF and RAW files would upload but show as broken images, and SVG
 * can carry scripts.
 */
export const ALLOWED_IMAGE_TYPES: Record<string, string[]> = {
  "image/jpeg": ["jpg", "jpeg"],
  "image/png": ["png"],
  "image/webp": ["webp"],
  "image/avif": ["avif"],
  "image/gif": ["gif"],
};

export function getStorageLimit(plan: string = 'free'): number {
  const normalizedPlan = (plan || 'free').toLowerCase();
  return STORAGE_LIMITS[normalizedPlan] || STORAGE_LIMITS.free;
}

export function getPhotoLimit(plan: string = 'free'): number {
  const normalizedPlan = (plan || 'free').toLowerCase();
  return PHOTO_LIMITS[normalizedPlan] || PHOTO_LIMITS.free;
}

export function formatBytes(bytes: number, decimals = 2): string {
  if (!bytes || bytes === 0) return '0 Bytes';

  const k = 1024;
  const dm = decimals < 0 ? 0 : decimals;
  const sizes = ['Bytes', 'KB', 'MB', 'GB', 'TB'];

  const i = Math.min(sizes.length - 1, Math.floor(Math.log(bytes) / Math.log(k)));

  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(dm))} ${sizes[i]}`;
}
