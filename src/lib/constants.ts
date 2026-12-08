// Plan limits. Storage is what costs money (Cloudflare R2), so it sets the
// size of each plan; photo counts are generous on top (about 10 MB per photo
// on Free, 5 MB on Pro, which phone photos stay well under). Ultra has no
// photo limit, only storage. The database enforces them too: keep them in
// sync with supabase/migrations/20261213000000_storage_based_plans.sql.
export const STORAGE_LIMITS: Record<string, number> = {
  free: 1024 * 1024 * 1024, // 1 GB
  pro: 50 * 1024 * 1024 * 1024, // 50 GB
  ultra: 250 * 1024 * 1024 * 1024, // 250 GB
};

/** Infinity: no photo limit (the plan's storage still applies). */
export const PHOTO_LIMITS: Record<string, number> = {
  free: 100,
  pro: 10000,
  ultra: Infinity,
};

/** "10,000", or "∞" for a plan without a photo limit. */
export function formatPhotoLimit(limit: number): string {
  return Number.isFinite(limit) ? limit.toLocaleString("en-US") : "∞";
}

/**
 * Collections per plan, besides Unsorted (always there). The database
 * enforces them too (plan_collection_limit in
 * supabase/migrations/20261211000000_server_only_photo_rows_and_collection_limits.sql).
 * Accounts already above the limit keep their collections; they just can't
 * make new ones.
 */
export const COLLECTION_LIMITS: Record<string, number> = {
  free: 3,
  pro: 100,
  ultra: 500,
};

/** Largest single file accepted, on any plan. */
export const MAX_FILE_BYTES = 50 * 1024 * 1024;
/** Largest photo the backup upload route (through the site's own server) takes. Set when the site ran on Vercel (~4.5 MB request limit); Cloudflare allows more. */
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

export function getCollectionLimit(plan: string = 'free'): number {
  const normalizedPlan = (plan || 'free').toLowerCase();
  return COLLECTION_LIMITS[normalizedPlan] || COLLECTION_LIMITS.free;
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
