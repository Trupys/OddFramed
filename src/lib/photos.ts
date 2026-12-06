import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { formatBytes, getCollectionLimit, getPhotoLimit, getStorageLimit } from "@/lib/constants";
import { DEFAULT_COLLECTION_SLUG, LEGACY_DEFAULT_SLUG, isDefaultCollection, slugify, titleFromSlug } from "@/lib/slug";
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

/** The message shown when a plan has no room for another collection (it mentions the "limit", so upload errors offer Upgrade). */
export function collectionLimitMessage(plan: string, limit: number): string {
  return `Collection limit reached: the ${plan.toUpperCase()} plan has room for ${limit} ${limit === 1 ? "collection" : "collections"} besides Unsorted. Choose one of your collections, or upgrade to Pro or Ultra for more.`;
}

/**
 * Checks there is room for the collection a photo goes to (by its typed name
 * or slug): Unsorted and existing collections always have room; a new one
 * needs the plan's collection limit not yet reached. The database enforces
 * the same limit (supabase/migrations), so this is the friendly early check.
 */
export async function checkCollectionRoom(supabase: SupabaseClient, userId: string, name: string | null | undefined): Promise<QuotaResult> {
  const slug = slugify(name?.trim() || DEFAULT_COLLECTION_SLUG);
  if (isDefaultCollection(slug)) return { ok: true };
  const [existing, onPhotos, collections, profile] = await Promise.all([
    supabase.from("collections").select("id").eq("user_id", userId).eq("slug", slug).maybeSingle(),
    supabase.from("photos").select("id", { count: "exact", head: true }).eq("user_id", userId).eq("collection_slug", slug),
    supabase
      .from("collections")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .not("slug", "in", `(${DEFAULT_COLLECTION_SLUG},${LEGACY_DEFAULT_SLUG})`),
    supabase.from("users").select("plan").eq("id", userId).maybeSingle(),
  ]);
  if (existing.error || onPhotos.error || collections.error || profile.error) {
    return { ok: false, status: 500, error: "Could not check your collections. Please try again." };
  }
  if (existing.data || (onPhotos.count ?? 0) > 0) return { ok: true };
  const plan = profile.data?.plan || "free";
  const limit = getCollectionLimit(plan);
  if ((collections.count ?? 0) >= limit) {
    const message = collectionLimitMessage(plan, limit);
    return { ok: false, status: 403, error: message, details: message };
  }
  return { ok: true };
}

/**
 * Makes sure a collection row exists for this slug, so a collection named at
 * upload time keeps its exact title (accents, capitals). Returns the
 * database's refusal when the plan's collection limit is reached; other
 * problems are only logged (the database creates a missing row itself when
 * the photo is saved).
 */
export async function ensureCollection(
  supabase: SupabaseClient,
  userId: string,
  title: string,
  slug: string,
): Promise<{ status: number; error: string } | null> {
  if (isDefaultCollection(slug)) return null;
  const { data } = await supabase.from("collections").select("id").eq("user_id", userId).eq("slug", slug).maybeSingle();
  if (data) return null;
  const { error } = await supabase
    .from("collections")
    .insert({ user_id: userId, title: title.trim() || slug, slug, description: `Collection: ${title.trim() || slug}` });
  if (!error || error.code === "23505") return null;
  if (isLimitError(error)) return { status: 403, error: error.message ?? "Collection limit reached" };
  console.warn("Could not create collection row:", error.message);
  return null;
}

/** A plan limit raised by the database (photo, storage or collection limit). */
export function isLimitError(error: { code?: string; message?: string }): boolean {
  return error.code === "P0001" && Boolean(error.message?.toLowerCase().includes("limit"));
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
 *
 * `admin` must be the server's own client (createAdminClient()): users can't
 * add photo rows themselves, so a row always has a checked file behind it.
 * It skips Row Level Security, so the row's user_id is set here from the
 * signed-in user, never from the request.
 */
export async function insertPhoto(admin: SupabaseClient, photo: NewPhoto) {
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

  // The collection first, so a new one keeps the typed name (accents,
  // capitals) and a full plan stops here. Keep the typed name only if it
  // passes the same rules as creating a collection; otherwise derive a clean
  // title from the slug.
  const typed = validateCollectionTitle(collectionTitle);
  const refused = await ensureCollection(admin, photo.userId, typed.success && typed.data ? typed.data : titleFromSlug(collectionSlug), collectionSlug);
  if (refused) return { data: null, error: { code: "P0001", message: refused.error } };

  return withOptionalColumns(row, (r) => admin.from("photos").insert(r).select().single());
}

function positive(n: number | null | undefined): n is number {
  return typeof n === "number" && Number.isInteger(n) && n > 0 && n < 100_000;
}

/** Turns database errors into user-facing messages (quota trigger, etc.). */
export function describeInsertError(error: { code?: string; message?: string }): { status: number; error: string } {
  if (isLimitError(error)) return { status: 403, error: friendlyLimit(error.message ?? "") };
  if (error.code === "23505") return { status: 409, error: "This photo was already saved." };
  return { status: 500, error: "Could not save the photo. Please try again." };
}

/**
 * The database's own limit messages ("Collection limit reached for the free
 * plan. ...") as the site words them elsewhere.
 */
export function friendlyLimit(message: string): string {
  const collection = /^Collection limit reached for the (\w+) plan/i.exec(message);
  if (collection) return collectionLimitMessage(collection[1], getCollectionLimit(collection[1]));
  return message;
}
