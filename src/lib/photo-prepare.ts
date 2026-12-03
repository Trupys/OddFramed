// Turns any photo file into something every browser can show, before upload.
//
// - JPEG, PNG, WebP, AVIF and GIF are uploaded as they are.
// - RAW files (DNG, CR2, CR3, NEF, ARW, RAF, ORF, RW2, PEF…): the camera's own
//   JPEG preview inside the file is used (usually full size), turned upright.
// - HEIC/HEIF (iPhone), TIFF, JPEG XL, BMP: decoded and saved as a high-quality
//   JPEG. Safari opens most of these itself; elsewhere HEIC uses a WebAssembly
//   decoder and TIFF a small JavaScript one, both loaded only when needed.
//
// Location, date and camera data are read separately (lib/exif.ts) and saved
// with the photo, so nothing is lost when a file is converted.

import { MAX_FILE_BYTES } from "@/lib/constants";
import { buildExifSegment, findEmbeddedJpegs, hasExif, sniffPhoto, WEB_READY, withExif, type CameraTags, type PhotoKind } from "@/lib/photo-format";

export interface PreparedPhoto {
  /** What gets uploaded. */
  file: File;
  width?: number;
  height?: number;
  /** True when the original was converted to JPEG. */
  converted: boolean;
  /** Shown to the person, e.g. when a RAW file only holds a small preview. */
  note?: string;
}

export interface PrepareOptions {
  /** EXIF orientation of the original (1–8). */
  orientation?: number;
  /** Camera data read from the original, written into converted JPEGs. */
  tags?: CameraTags;
  /** Keep GPS in converted files (Settings -> remove location is off). */
  keepLocation?: boolean;
}

/** Below this long edge, a RAW preview is called out as small. */
const SMALL_PREVIEW_EDGE = 1600;

export class PhotoNotSupportedError extends Error {}

const RAW_KINDS = new Set<PhotoKind>(["tiff", "cr3", "crw", "raf", "x3f", "unknown"]);

/** Originals larger than this aren't read (keeps the browser from running out of memory). */
export const MAX_ORIGINAL_BYTES = 400 * 1024 * 1024;
/** Converted photos above this many pixels are scaled down (~60 MP covers every current camera preview). */
const MAX_PIXELS = 60_000_000;
/** Fallback size for browsers with small canvas limits (iPhone/iPad Safari). */
const SAFE_PIXELS = 16_000_000;
/** A RAW preview smaller than this is too small to be "the photo". */
const MIN_PREVIEW_EDGE = 640;
const JPEG_QUALITY = 0.92;

function baseName(name: string): string {
  return name.replace(/\.[^.]+$/, "") || "photo";
}

/** Reads, checks and (if needed) converts one photo. */
export async function preparePhoto(file: File, bytes: Uint8Array, { orientation = 1, tags, keepLocation = false }: PrepareOptions = {}): Promise<PreparedPhoto> {
  const kind = sniffPhoto(bytes);
  const web = WEB_READY[kind];

  if (web && file.size <= MAX_FILE_BYTES) {
    const size = await measure(file);
    // Rename so the extension matches the real format (a ".jpg" that is really a PNG, say).
    return { file: new File([file], `${baseName(file.name)}.${web.ext}`, { type: web.mime }), ...size, converted: false };
  }

  const jpeg = await toJpeg(file, bytes, kind, orientation);
  let output: Blob = jpeg.blob;
  // Browser-made JPEGs carry no camera data: write it back in, so a
  // downloaded photo still says which camera, lens and settings made it.
  if (tags) {
    const data = new Uint8Array(await jpeg.blob.arrayBuffer());
    const segment = hasExif(data) ? null : buildExifSegment(tags, keepLocation);
    if (segment) output = new Blob([withExif(data, segment) as BlobPart], { type: "image/jpeg" });
  }
  const isRaw = RAW_KINDS.has(kind);
  const small = isRaw && Math.max(jpeg.width, jpeg.height) < SMALL_PREVIEW_EDGE;
  return {
    file: new File([output], `${baseName(file.name)}.jpg`, { type: "image/jpeg" }),
    width: jpeg.width,
    height: jpeg.height,
    converted: true,
    note: small ? `This RAW file only holds a ${jpeg.width} × ${jpeg.height} preview. For full quality, export it as JPEG first.` : undefined,
  };
}

async function measure(blob: Blob): Promise<{ width?: number; height?: number }> {
  const bitmap = await decode(blob);
  if (!bitmap) return {};
  const size = { width: bitmap.width, height: bitmap.height };
  bitmap.close();
  return size;
}

async function decode(blob: Blob): Promise<ImageBitmap | null> {
  try {
    return await createImageBitmap(blob, { imageOrientation: "from-image" });
  } catch {
    // Older Safari rejects the options object; upright is its default anyway.
    try {
      return await createImageBitmap(blob);
    } catch {
      return null;
    }
  }
}

interface Jpeg {
  blob: Blob;
  width: number;
  height: number;
}

async function toJpeg(file: File, bytes: Uint8Array, kind: PhotoKind, orientation: number): Promise<Jpeg> {
  const isRaw = RAW_KINDS.has(kind);

  // 1. RAW: the camera's own preview, when it's a decent size.
  const previews = isRaw ? findEmbeddedJpegs(bytes) : [];
  const large = previews.filter((p) => Math.max(p.width, p.height) >= 1600);
  for (const preview of large) {
    const result = await fromEmbedded(bytes, preview, orientation);
    if (result) return result;
  }

  // 2. Whatever this browser can open itself (Safari: HEIC, TIFF, JPEG XL, many RAW).
  const native = await decode(file);
  if (native) return encode(native, 1);

  // 3. HEIC/HEIF in Chrome, Firefox and Edge.
  if (kind === "heic") {
    const bitmap = await decodeHeic(file);
    if (bitmap) return encode(bitmap, 1);
  }

  // 4. TIFF (scans, exports) in browsers without TIFF support.
  if (kind === "tiff") {
    const bitmap = await decodeTiff(bytes);
    if (bitmap) return encode(bitmap, orientation);
  }

  // 5. A smaller RAW preview is still better than nothing.
  for (const preview of previews.filter((p) => Math.max(p.width, p.height) >= MIN_PREVIEW_EDGE)) {
    const result = await fromEmbedded(bytes, preview, orientation);
    if (result) return result;
  }

  // 6. Big PNG/WebP/AVIF over the size limit: a JPEG of it.
  if (WEB_READY[kind]) {
    const bitmap = await decode(file);
    if (bitmap) return encode(bitmap, 1);
  }

  throw new PhotoNotSupportedError(
    kind === "jxl"
      ? "This browser can't open JPEG XL files. Try Safari, or export the photo as JPEG."
      : "This file couldn't be opened. Try exporting the photo as JPEG or HEIC.",
  );
}

/** Uses a JPEG preview found inside a RAW file. */
async function fromEmbedded(bytes: Uint8Array, preview: { start: number; end: number }, orientation: number): Promise<Jpeg | null> {
  const blob = new Blob([bytes.slice(preview.start, preview.end)], { type: "image/jpeg" });
  const bitmap = await decode(blob);
  if (!bitmap) return null;
  // Some cameras (Fujifilm) put their own orientation in the preview, which
  // the browser has already applied. Otherwise the RAW file's applies.
  const ownOrientation = await jpegOrientation(blob);
  const rotate = ownOrientation ? 1 : orientation;
  if (rotate === 1 && blob.size <= MAX_FILE_BYTES) {
    // Already upright: upload the camera's JPEG untouched (no quality loss).
    const size = { width: bitmap.width, height: bitmap.height };
    bitmap.close();
    return { blob, ...size };
  }
  return encode(bitmap, rotate);
}

async function jpegOrientation(blob: Blob): Promise<number | undefined> {
  try {
    const exifr = (await import("exifr")).default;
    const value = await exifr.orientation(blob);
    return typeof value === "number" && value > 1 ? value : undefined;
  } catch {
    return undefined;
  }
}

async function decodeHeic(file: File): Promise<ImageBitmap | null> {
  try {
    const { heicTo } = await import("heic-to/next");
    return await heicTo({ blob: file, type: "bitmap" });
  } catch (error) {
    console.warn("HEIC decoding failed:", error);
    return null;
  }
}

async function decodeTiff(bytes: Uint8Array): Promise<ImageBitmap | null> {
  try {
    const UTIF = (await import("utif")).default;
    const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    const ifds = UTIF.decode(buffer);
    // The largest image in the file (the first is sometimes a thumbnail).
    const page = ifds
      .filter((ifd) => ifd.t256 && ifd.t257)
      .sort((a, b) => Number(b.t256) * Number(b.t257) - Number(a.t256) * Number(a.t257))[0];
    if (!page) return null;
    UTIF.decodeImage(buffer, page, ifds);
    const rgba = UTIF.toRGBA8(page);
    const width = page.width ?? 0;
    const height = page.height ?? 0;
    if (!width || !height || rgba.length !== width * height * 4) return null;
    const pixels = new Uint8ClampedArray(rgba.length);
    pixels.set(rgba);
    return await createImageBitmap(new ImageData(pixels, width, height));
  } catch (error) {
    console.warn("TIFF decoding failed:", error);
    return null;
  }
}

/** Draws a decoded image upright (EXIF orientation 1–8) and saves it as JPEG. */
async function encode(bitmap: ImageBitmap, orientation: number): Promise<Jpeg> {
  try {
    for (const limit of [MAX_PIXELS, SAFE_PIXELS]) {
      const jpeg = await draw(bitmap, orientation, limit, JPEG_QUALITY);
      if (jpeg && jpeg.blob.size <= MAX_FILE_BYTES) return jpeg;
      if (jpeg) {
        const smaller = await draw(bitmap, orientation, limit, 0.82);
        if (smaller && smaller.blob.size <= MAX_FILE_BYTES) return smaller;
      }
    }
    throw new PhotoNotSupportedError("This photo is too large to convert in the browser.");
  } finally {
    bitmap.close();
  }
}

async function draw(bitmap: ImageBitmap, orientation: number, maxPixels: number, quality: number): Promise<Jpeg | null> {
  const scale = Math.min(1, Math.sqrt(maxPixels / (bitmap.width * bitmap.height)));
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  const sideways = orientation >= 5 && orientation <= 8;
  const canvas = document.createElement("canvas");
  canvas.width = sideways ? h : w;
  canvas.height = sideways ? w : h;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  // Standard EXIF orientation transforms.
  switch (orientation) {
    case 2: ctx.transform(-1, 0, 0, 1, w, 0); break;
    case 3: ctx.transform(-1, 0, 0, -1, w, h); break;
    case 4: ctx.transform(1, 0, 0, -1, 0, h); break;
    case 5: ctx.transform(0, 1, 1, 0, 0, 0); break;
    case 6: ctx.transform(0, 1, -1, 0, h, 0); break;
    case 7: ctx.transform(0, -1, -1, 0, h, w); break;
    case 8: ctx.transform(0, -1, 1, 0, 0, w); break;
  }
  ctx.fillStyle = "#fff"; // transparent areas (PNG, TIFF) become white, not black
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(bitmap, 0, 0, w, h);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
  const result = blob && blob.size > 0 ? { blob, width: canvas.width, height: canvas.height } : null;
  canvas.width = canvas.height = 0; // free the memory right away (matters on phones)
  return result;
}

/** Long edge of the small preview used by galleries and the map. */
const THUMB_EDGE = 800;

/**
 * A small JPEG preview of a prepared photo (about 800 px), so galleries and
 * the map don't download full-size files. Null if the browser can't make one.
 */
export async function makeThumbnail(photo: File): Promise<File | null> {
  const bitmap = await decode(photo);
  if (!bitmap) return null;
  try {
    const scale = Math.min(1, THUMB_EDGE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.82));
    canvas.width = canvas.height = 0;
    return blob ? new File([blob], "thumb.jpg", { type: "image/jpeg" }) : null;
  } finally {
    bitmap.close();
  }
}
