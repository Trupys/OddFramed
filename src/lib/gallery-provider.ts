import "server-only";
import { cache } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Collection, CollectionOption, ImageData } from "@/types";
import { createClient } from "@/lib/supabase/server";
import { DEFAULT_COLLECTION_SLUG, LEGACY_DEFAULT_SLUG, titleFromSlug } from "@/lib/slug";
import { publicUrlFor } from "@/lib/r2";
import { lensName } from "@/lib/lens-name";

/** A row of the `photos` table, as far as the site uses it. */
interface PhotoRow {
  id: string | number;
  title: string | null;
  file_name: string | null;
  file_size: number | string | null;
  description: string | null;
  public_url: string | null;
  /** Added by supabase/migrations/20261201000000_photo_dimensions.sql */
  width?: number | null;
  height?: number | null;
  latitude: number | string | null;
  longitude: number | string | null;
  collection_slug: string | null;
  camera: string | null;
  lens: string | null;
  aperture: string | number | null;
  shutter_speed: string | number | null;
  iso: string | number | null;
  taken_at: string | null;
  created_at: string;
  /** Added by supabase/migrations/20261205000000_photo_details.sql */
  focal_length?: string | null;
  exposure_bias?: string | null;
  place?: string | null;
  thumb_key?: string | null;
}

/** A row of the `collections` table. */
interface CollectionRow {
  id: string;
  slug: string;
  title: string | null;
  description: string | null;
  created_at: string;
}

const PAGE_SIZE = 1000;

/**
 * Loads all of one user's photos, newest first, following Supabase's
 * pagination (at most 1000 rows per request). Throws on failure instead of
 * returning an empty list, so a database hiccup never looks like "no photos".
 */
async function fetchAllPhotos(supabase: SupabaseClient, userId: string): Promise<PhotoRow[]> {
  const rows: PhotoRow[] = [];

  for (;;) {
    const { data, error, count } = await supabase
      .from("photos")
      .select("*", { count: "exact" })
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .range(rows.length, rows.length + PAGE_SIZE - 1);

    if (error) throw new Error(`Could not load photos: ${error.message}`);

    const page = (data ?? []) as PhotoRow[];
    rows.push(...page);

    const done = count != null ? rows.length >= count : page.length < PAGE_SIZE;
    if (page.length === 0 || done) return rows;
  }
}

async function fetchCollections(supabase: SupabaseClient, userId: string): Promise<CollectionRow[]> {
  const { data, error } = await supabase
    .from("collections")
    .select("id, slug, title, description, created_at")
    .eq("user_id", userId)
    .order("created_at", { ascending: false });
  if (error) throw new Error(`Could not load collections: ${error.message}`);
  return (data ?? []) as CollectionRow[];
}

/**
 * Everything one user's pages need: their photos (newest first) and their
 * collections. Collections come from the `collections` table plus any slug
 * that photos use without a matching row. Cached per request, so the layout
 * and the page share one database round trip.
 */
export const getGalleryData = cache(
  async (userId: string): Promise<{ images: ImageData[]; collections: Collection[] }> => {
    const supabase = await createClient();
    const [photoRows, collectionRows] = await Promise.all([
      fetchAllPhotos(supabase, userId),
      fetchCollections(supabase, userId),
    ]);

    const images = photoRows.map(toImage).filter((image): image is ImageData => image !== null);

    // Before the photo-details migration, photos without a collection used
    // the old "new-collection" name: show them in Unsorted too (unless the
    // user really made a collection called "New Collection").
    if (!collectionRows.some((row) => row.slug.trim() === LEGACY_DEFAULT_SLUG)) {
      for (const image of images) if (image.collectionSlug === LEGACY_DEFAULT_SLUG) image.collectionSlug = DEFAULT_COLLECTION_SLUG;
    }

    const collections = new Map<string, Collection>();
    for (const row of collectionRows) {
      const slug = row.slug.trim();
      collections.set(slug, {
        id: String(row.id),
        title: row.title?.trim() || titleFromSlug(slug),
        slug,
        description: row.description?.trim() || `Collection: ${row.title?.trim() || titleFromSlug(slug)}`,
        images: [],
        totalBytes: 0,
        photoCount: 0,
        createdAt: row.created_at,
        updatedAt: row.created_at,
      });
    }

    for (const image of images) {
      let collection = collections.get(image.collectionSlug);
      if (!collection) {
        const title = titleFromSlug(image.collectionSlug);
        collection = {
          id: `col-${image.collectionSlug}`,
          title,
          slug: image.collectionSlug,
          description: `Collection: ${title}`,
          images: [],
          totalBytes: 0,
          photoCount: 0,
          createdAt: image.createdAt,
          updatedAt: image.createdAt,
        };
        collections.set(image.collectionSlug, collection);
      }
      collection.images.push(image);
      collection.totalBytes += image.fileSize;
      collection.photoCount += 1;
      if (image.createdAt < collection.createdAt) collection.createdAt = image.createdAt;
      if (image.createdAt > collection.updatedAt) collection.updatedAt = image.createdAt;
    }

    return { images, collections: Array.from(collections.values()) };
  },
);

export function toCollectionOptions(collections: Collection[]): CollectionOption[] {
  return collections.map(({ slug, title }) => ({ slug, title }));
}

function toImage(row: PhotoRow): ImageData | null {
  const src = text(row.public_url);
  if (!src) return null;

  const lat = toNumber(row.latitude);
  const lng = toNumber(row.longitude);
  const location =
    lat !== null && lng !== null && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : undefined;

  return {
    id: String(row.id),
    title: text(row.title) || text(row.file_name) || "Untitled",
    description: text(row.description),
    src,
    width: positiveInt(row.width),
    height: positiveInt(row.height),
    fileSize: toNumber(row.file_size) ?? 0,
    metadata: {
      camera: text(row.camera),
      lens: lensName(text(row.lens)),
      aperture: formatAperture(row.aperture),
      shutterSpeed: formatShutterSpeed(row.shutter_speed),
      iso: text(row.iso).replace(/^iso\s*/i, ""),
      focalLength: text(row.focal_length),
      exposureBias: text(row.exposure_bias),
    },
    thumb: thumbUrl(row.thumb_key),
    place: text(row.place) || undefined,
    location,
    collectionSlug: text(row.collection_slug) || DEFAULT_COLLECTION_SLUG,
    takenAt: text(row.taken_at) || undefined,
    createdAt: row.created_at,
  };
}

/** Public URL of the small preview, if the photo has one. */
function thumbUrl(key: unknown): string | undefined {
  const k = text(key);
  if (!k) return undefined;
  try {
    return publicUrlFor(k);
  } catch {
    return undefined; // storage not configured
  }
}

function text(value: unknown): string {
  return value == null ? "" : String(value).trim();
}

function toNumber(value: unknown): number | null {
  if (value == null || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function positiveInt(value: unknown): number | undefined {
  const n = toNumber(value);
  return n !== null && n > 0 ? Math.round(n) : undefined;
}

/** "f/2.8", "F2.8", "ƒ/2.8" and "2.8" all become "2.8". */
function formatAperture(value: unknown): string {
  return text(value).replace(/^[fƒ]\s*\/?\s*/i, "");
}

/** "1/500s", "1/500 sec" and "1/500" all become "1/500". */
function formatShutterSpeed(value: unknown): string {
  return text(value).replace(/\s*(s|sec|secs|seconds)\.?$/i, "");
}
