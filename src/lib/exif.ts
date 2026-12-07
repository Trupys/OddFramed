// Reads a photo's embedded metadata in the browser before upload.
// exifr is loaded on demand so it only downloads when someone uploads.
//
// Order: exifr (JPEG, HEIC, AVIF, PNG, TIFF and TIFF-based RAW), then our own
// readers for what exifr can't open (WebP, JPEG XL, Canon CR3, Olympus ORF,
// Panasonic RW2), then XMP text for anything still missing (some apps write
// the location only there).

import { lensName } from "@/lib/lens-name";
import {
  cr3Tags,
  crwTags,
  findXmp,
  jxlExif,
  readTiffTags,
  sniffPhoto,
  webpExif,
  xmpTags,
  type CameraTags,
  type PhotoKind,
} from "@/lib/photo-format";

export interface PhotoMetadata {
  lat?: number;
  lng?: number;
  /** ISO timestamp of when the photo was taken. */
  takenAt?: string;
  camera?: string;
  lens?: string;
  aperture?: string;
  shutterSpeed?: string;
  iso?: string;
  width?: number;
  height?: number;
  /** "16.9 mm" */
  focalLength?: string;
  /** "+0.7 EV" (only when not zero) */
  exposureBias?: string;
  /** EXIF orientation (1–8); used when converting RAW previews. Not uploaded. */
  orientation?: number;
  /** The raw values, to write back into converted JPEGs. Not uploaded. */
  tags?: CameraTags;
}

const EXIFR_OPTIONS = {
  tiff: true,
  exif: true,
  gps: true,
  ifd1: false,
  xmp: false,
  icc: false,
  iptc: false,
  jfif: false,
  ihdr: false,
  // Keep Orientation as a number (1–8) instead of a description.
  translateValues: false,
};

async function exifrTags(data: Uint8Array): Promise<CameraTags | null> {
  try {
    const exifr = (await import("exifr")).default;
    return ((await exifr.parse(data, EXIFR_OPTIONS)) as CameraTags | undefined) ?? null;
  } catch {
    return null;
  }
}

async function cameraTags(data: Uint8Array, kind: PhotoKind): Promise<CameraTags | null> {
  if (kind === "webp") {
    const tiff = webpExif(data);
    return tiff ? exifrTags(tiff) : null;
  }
  if (kind === "jxl") {
    const tiff = jxlExif(data);
    return tiff ? exifrTags(tiff) : null;
  }
  if (kind === "cr3") return cr3Tags(data);
  if (kind === "crw") return crwTags(data);
  const tags = await exifrTags(data);
  if (tags) return tags;
  // RAW variants exifr doesn't recognise (ORF, RW2) are still TIFF inside.
  return kind === "tiff" ? readTiffTags(data) : null;
}

/** Fills only the fields `base` is missing. */
function merge(base: CameraTags | null, extra: CameraTags): CameraTags {
  const out: CameraTags = { ...(base ?? {}) };
  for (const [key, value] of Object.entries(extra) as [keyof CameraTags, CameraTags[keyof CameraTags]][]) {
    if (out[key] === undefined && value !== undefined) (out as Record<string, unknown>)[key] = value;
  }
  // Coordinates only count as a pair.
  if (base?.latitude === undefined || base?.longitude === undefined) {
    out.latitude = extra.latitude ?? base?.latitude;
    out.longitude = extra.longitude ?? base?.longitude;
  }
  return out;
}

/**
 * The photo's location, date, camera settings and size.
 * Pass the file's bytes if they're already read, to avoid reading twice.
 */
export async function readPhotoMetadata(file: File, bytes?: Uint8Array): Promise<PhotoMetadata> {
  const result: PhotoMetadata = {};

  try {
    const data = bytes ?? new Uint8Array(await file.arrayBuffer());
    const kind = sniffPhoto(data);
    let tags = await cameraTags(data, kind);

    const hasLocation = isFiniteNumber(tags?.latitude) && isFiniteNumber(tags?.longitude);
    const hasDate = tags?.DateTimeOriginal instanceof Date || tags?.CreateDate instanceof Date;
    if (!hasLocation || !hasDate || !tags?.Model) {
      const xmp = findXmp(data);
      if (xmp) tags = merge(tags, xmpTags(xmp));
    }

    if (tags) {
      const { latitude, longitude } = tags;
      if (isFiniteNumber(latitude) && isFiniteNumber(longitude) && Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180 && !(latitude === 0 && longitude === 0)) {
        result.lat = latitude;
        result.lng = longitude;
      }

      const taken = tags.DateTimeOriginal ?? tags.CreateDate;
      if (taken instanceof Date && !isNaN(taken.getTime())) result.takenAt = taken.toISOString();

      const make = typeof tags.Make === "string" ? tags.Make.trim() : "";
      const model = typeof tags.Model === "string" ? tags.Model.trim() : "";
      const camera = model.toLowerCase().startsWith(make.toLowerCase()) ? model : `${make} ${model}`.trim();
      if (camera) result.camera = camera;
      if (typeof tags.LensModel === "string" && tags.LensModel.trim()) result.lens = lensName(tags.LensModel.trim());
      if (isFiniteNumber(tags.FNumber) && tags.FNumber > 0) result.aperture = String(Math.round(tags.FNumber * 10) / 10);
      if (isFiniteNumber(tags.ExposureTime) && tags.ExposureTime > 0) result.shutterSpeed = formatExposure(tags.ExposureTime);
      const iso = Array.isArray(tags.ISO) ? tags.ISO[0] : tags.ISO;
      if (isFiniteNumber(iso) && iso > 0) result.iso = String(iso);
      if (isFiniteNumber(tags.Orientation) && tags.Orientation >= 1 && tags.Orientation <= 8) result.orientation = tags.Orientation;
      if (isFiniteNumber(tags.FocalLength) && tags.FocalLength > 0) result.focalLength = `${Math.round(tags.FocalLength * 10) / 10} mm`;
      if (isFiniteNumber(tags.ExposureCompensation) && Math.abs(tags.ExposureCompensation) >= 0.05) {
        const ev = Math.round(tags.ExposureCompensation * 10) / 10;
        result.exposureBias = `${ev > 0 ? "+" : ""}${ev} EV`;
      }
      result.tags = cameraTagsOnly(tags);
    }
  } catch (error) {
    console.warn("Could not read photo metadata:", error);
  }

  return result;
}

const CAMERA_TAG_KEYS = [
  "latitude", "longitude", "DateTimeOriginal", "CreateDate", "Make", "Model", "LensModel",
  "FNumber", "ExposureTime", "ISO", "Orientation", "FocalLength", "ExposureCompensation",
] as const satisfies readonly (keyof CameraTags)[];

/**
 * Only the plain values kept with a staged photo. exifr returns some tags
 * (MakerNote, GPSAltitudeRef, ComponentsConfiguration…) as small views onto
 * the whole file: keeping them kept every original file in memory, and phones
 * ran out of memory after 20–30 photos.
 */
function cameraTagsOnly(tags: CameraTags): CameraTags {
  const out: Record<string, unknown> = {};
  for (const key of CAMERA_TAG_KEYS) {
    const raw: unknown = tags[key];
    // Some cameras store ISO as a list: its first value is the ISO.
    const value = Array.isArray(raw) ? raw[0] : raw;
    if (typeof value === "string" || typeof value === "number" || value instanceof Date) out[key] = value;
  }
  return out as CameraTags;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

/** 0.002 -> "1/500", 0.5 -> "1/2", 2 -> "2" (seconds). */
function formatExposure(seconds: number): string {
  if (seconds >= 1) return String(Math.round(seconds * 10) / 10);
  return `1/${Math.round(1 / seconds)}`;
}
