import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { formatBytes, getPhotoLimit, getStorageLimit } from "@/lib/constants";
import { DEFAULT_COLLECTION_SLUG, isDefaultCollection, slugify, titleFromSlug } from "@/lib/slug";
import { validateCollectionTitle } from "@/lib/validations/collection";
import type { PhotoInput } from "@/lib/validations/photo";

export type QuotaResult = { ok: true } | { ok: false; status: number; error: string; details?: string };

/**
 * Checks the user's plan limits before accepting `incomingBytes` more.
 * The database enforces the same limits (supabase/migrations), so this is the
 * friendly early check, not the only one.
 */
export async function checkQuota(supabase: SupabaseClient, userId: string, incomingBytes: number): Promise<QuotaResult> {
  const [profileRes, countRes] = await Promise.all([
    // "*" so this keeps working before the signup-limits migration adds
    // free_uploads_blocked.
    supabase.from("users").select("*").eq("id", userId).maybeSingle(),
    supabase.from("photos").select("id", { count: "exact", head: true }).eq("user_id", userId),
  ]);

  if (profileRes.error || countRes.error) {
    return { ok: false, status: 500, error: "Could not check your storage limits. Please try again." };
  }
  if (!profileRes.data) {
    return { ok: false, status: 404, error: "User profile not found" };
  }

  const plan = profileRes.data.plan || "free";
  const storageUsed = Number(profileRes.data.storage_used) || 0;
  const storageLimit = getStorageLimit(plan);
  const photoLimit = getPhotoLimit(plan);
  const photoCount = countRes.count ?? 0;

  if (plan === "free" && profileRes.data.free_uploads_blocked === true) {
    return {
      ok: false,
      status: 403,
      error: "Free uploads are limited",
      details: "Free uploads are limited to a few accounts per network. Upgrade to Pro or Ultra to keep uploading.",
    };
  }

  if (photoCount >= photoLimit) {
    return {
      ok: false,
      status: 403,
      error: "Photo limit reached",
      details: `Your ${plan.toUpperCase()} plan limit is ${photoLimit} photos. You have reached the limit (${photoCount}/${photoLimit}). Upgrade to Pro or Ultra for more storage.`,
    };
  }
  if (storageUsed + incomingBytes > storageLimit) {
    return {
      ok: false,
      status: 403,
      error: "Storage quota exceeded",
      details: `Your ${plan.toUpperCase()} plan limit is ${formatBytes(storageLimit)}. Currently used: ${formatBytes(storageUsed)}. Uploading ${formatBytes(incomingBytes)} exceeds your limit.`,
    };
  }
  return { ok: true };
}

/**
 * Makes sure a collection row exists for this slug, so a collection named at
 * upload time keeps its exact title (accents, capitals). Best effort.
 */
export async function ensureCollection(supabase: SupabaseClient, userId: string, title: string, slug: string) {
  if (isDefaultCollection(slug)) return;
  const { data } = await supabase.from("collections").select("id").eq("user_id", userId).eq("slug", slug).maybeSingle();
  if (data) return;
  const { error } = await supabase
    .from("collections")
    .insert({ user_id: userId, title: title.trim() || slug, slug, description: `Collection: ${title.trim() || slug}` });
  if (error && error.code !== "23505") console.warn("Could not create collection row:", error.message);
}

export interface NewPhoto {
  userId: string;
  key: string;
  publicUrl: string;
  fileName: string;
  fileSize: number;
  width?: number | null;
  height?: number | null;
  /** Small preview in R2 (photos/<user>/..._thumb.jpg), if one was uploaded. */
  thumbKey?: string | null;
  input: PhotoInput;
}

/** Columns added by later migrations: left out and retried if they don't exist yet. */
const OPTIONAL_COLUMNS = ["width", "height", "focal_length", "exposure_bias", "place", "thumb_key"];

/** Drops columns that don't exist yet (PGRST204) and runs `write` again. */
export async function withOptionalColumns<T extends { error: { code?: string; message?: string } | null }>(
  row: Record<string, unknown>,
  write: (row: Record<string, unknown>) => PromiseLike<T>,
): Promise<T> {
  let result = await write(row);
  if (result.error?.code === "PGRST204") {
    const trimmed = Object.fromEntries(Object.entries(row).filter(([key]) => !OPTIONAL_COLUMNS.includes(key)));
    if (Object.keys(trimmed).length !== Object.keys(row).length) result = await write(trimmed);
  }
  return result;
}

/**
 * Inserts the photo row. If the optional width/height columns don't exist yet
 * (migration not run), retries without them.
 */
export async function insertPhoto(supabase: SupabaseClient, photo: NewPhoto) {
  const collectionTitle = photo.input.collectionSlug || DEFAULT_COLLECTION_SLUG;
  const collectionSlug = slugify(collectionTitle);
  const row: Record<string, unknown> = {
    user_id: photo.userId,
    title: photo.input.title,
    file_name: photo.fileName.slice(0, 255),
    file_size: photo.fileSize,
    r2_key: photo.key,
    public_url: photo.publicUrl,
    collection_slug: collectionSlug,
    latitude: photo.input.latitude ?? null,
    longitude: photo.input.longitude ?? null,
    taken_at: photo.input.takenAt || null,
    camera: photo.input.camera || null,
    lens: photo.input.lens || null,
    aperture: photo.input.aperture || null,
    shutter_speed: photo.input.shutterSpeed || null,
    iso: photo.input.iso || null,
    description: photo.input.description || null,
    focal_length: photo.input.focalLength || null,
    exposure_bias: photo.input.exposureBias || null,
    place: photo.input.place || null,
    thumb_key: photo.thumbKey || null,
  };
  if (positive(photo.width) && positive(photo.height)) {
    row.width = photo.width;
    row.height = photo.height;
  }

  const result = await withOptionalColumns(row, (r) => supabase.from("photos").insert(r).select().single());
  if (!result.error) {
    // Keep the typed name as the title only if it passes the same rules as
    // creating a collection; otherwise derive a clean title from the slug.
    const typed = validateCollectionTitle(collectionTitle);
    await ensureCollection(supabase, photo.userId, typed.success && typed.data ? typed.data : titleFromSlug(collectionSlug), collectionSlug);
  }
  return result;
}

function positive(n: number | null | undefined): n is number {
  return typeof n === "number" && Number.isInteger(n) && n > 0 && n < 100_000;
}

/** Turns database errors into user-facing messages (quota trigger, etc.). */
export function describeInsertError(error: { code?: string; message?: string }): { status: number; error: string } {
  if (error.code === "P0001" && error.message?.toLowerCase().includes("limit")) {
    return { status: 403, error: error.message };
  }
  if (error.code === "23505") return { status: 409, error: "This photo was already saved." };
  return { status: 500, error: "Could not save the photo. Please try again." };
}
