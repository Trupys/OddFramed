// Low-level photo file parsing, used in the browser before upload.
// Plain functions on bytes with no dependencies, so they also run in Node tests.
//
// - sniffPhoto(): what a file really is, from its first bytes (not its name).
// - findEmbeddedJpegs(): the JPEG previews cameras store inside RAW files.
// - webpExif() / jxlExif(): the EXIF block of formats exifr can't read.
// - readTiffTags() / cr3Tags(): camera data from TIFF-style blocks (Canon CR3,
//   Olympus ORF, Panasonic RW2) when exifr can't read the file.
// - xmpTags(): location, date and camera stored as XMP text (some apps only
//   write it there).

export type PhotoKind =
  | "jpeg"
  | "png"
  | "gif"
  | "webp"
  | "avif"
  | "heic"
  | "tiff" // TIFF and every TIFF-based RAW (DNG, CR2, NEF, ARW, PEF, ORF, RW2…)
  | "cr3"
  | "raf"
  | "crw" // old Canon RAW (CIFF)
  | "jxl"
  | "bmp"
  | "x3f"
  | "unknown";

/** Formats every browser shows as they are. Everything else is converted to JPEG. */
export const WEB_READY: Partial<Record<PhotoKind, { mime: string; ext: string }>> = {
  jpeg: { mime: "image/jpeg", ext: "jpg" },
  png: { mime: "image/png", ext: "png" },
  gif: { mime: "image/gif", ext: "gif" },
  webp: { mime: "image/webp", ext: "webp" },
  avif: { mime: "image/avif", ext: "avif" },
};

/** Camera RAW file extensions (all brands we know of). */
export const RAW_EXTENSIONS = [
  "dng", "cr2", "cr3", "crw", "nef", "nrw", "arw", "srf", "sr2", "raf", "orf", "rw2", "rwl", "raw",
  "pef", "ptx", "srw", "x3f", "3fr", "fff", "iiq", "mos", "mef", "mrw", "erf", "kdc", "dcr", "k25",
  "dcs", "bay", "cap", "eip", "gpr", "ari",
];

/** Every extension the upload window accepts. */
export const PHOTO_EXTENSIONS = [
  "jpg", "jpeg", "jpe", "jfif", "png", "gif", "webp", "avif",
  "heic", "heif", "hif", "tif", "tiff", "jxl", "bmp",
  ...RAW_EXTENSIONS,
];

const ascii = (b: Uint8Array, start: number, length: number) =>
  String.fromCharCode(...b.subarray(start, Math.min(b.length, start + length)));

export function sniffPhoto(b: Uint8Array): PhotoKind {
  if (b.length < 12) return "unknown";
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpeg";
  if (b[0] === 0x89 && ascii(b, 1, 3) === "PNG") return "png";
  if (ascii(b, 0, 4) === "GIF8") return "gif";
  if (ascii(b, 0, 4) === "RIFF" && ascii(b, 8, 4) === "WEBP") return "webp";
  if (ascii(b, 4, 4) === "ftyp") {
    const size = Math.min(readU32(b, 0, false) || 0, 256, b.length);
    const brands = [ascii(b, 8, 4)];
    for (let o = 16; o + 4 <= size; o += 4) brands.push(ascii(b, o, 4));
    if (brands.includes("crx ")) return "cr3";
    if (brands.some((x) => x === "avif" || x === "avis")) return "avif";
    if (brands.some((x) => ["heic", "heix", "heim", "heis", "hevc", "hevx", "mif1", "msf1"].includes(x))) return "heic";
    return "unknown";
  }
  const head4 = ascii(b, 0, 4);
  if (head4 === "II*\0" || head4 === "MM\0*" || head4 === "IIRO" || head4 === "IIRS" || head4 === "MMOR" || head4 === "IIU\0") {
    return "tiff";
  }
  if (ascii(b, 0, 15) === "FUJIFILMCCD-RAW") return "raf";
  if (ascii(b, 0, 2) === "II" && ascii(b, 6, 8) === "HEAPCCDR") return "crw";
  if ((b[0] === 0xff && b[1] === 0x0a) || (readU32(b, 0, false) === 12 && ascii(b, 4, 4) === "JXL ")) return "jxl";
  if (ascii(b, 0, 2) === "BM") return "bmp";
  if (head4 === "FOVb") return "x3f";
  return "unknown";
}

function readU16(b: Uint8Array, o: number, little: boolean): number {
  return little ? b[o] | (b[o + 1] << 8) : (b[o] << 8) | b[o + 1];
}

function readU32(b: Uint8Array, o: number, little: boolean): number {
  return little
    ? (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0
    : ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
}

// ---------------------------------------------------------------------------
// Embedded JPEG previews (RAW files)
// ---------------------------------------------------------------------------

export interface EmbeddedJpeg {
  start: number;
  end: number;
  width: number;
  height: number;
  /** Colour channels (3 for a normal picture). */
  components: number;
}

/** Walks one JPEG stream starting at `s` (FF D8). Returns its size and end, or null if it isn't a valid image. */
function parseJpegAt(b: Uint8Array, s: number): EmbeddedJpeg | null {
  let p = s + 2;
  let width = 0;
  let height = 0;
  let components = 0;
  let sof = -1;
  while (p + 4 <= b.length) {
    if (b[p] !== 0xff) return null;
    let m = b[p + 1];
    while (m === 0xff && p + 2 < b.length) {
      p++;
      m = b[p + 1];
    }
    if (m === 0xd9) return sof >= 0 && width > 0 && height > 0 ? { start: s, end: p + 2, width, height, components } : null;
    if (m === 0xd8 || m === 0x00) return null;
    if (m === 0x01 || (m >= 0xd0 && m <= 0xd7)) {
      p += 2;
      continue;
    }
    const len = readU16(b, p + 2, false);
    if (len < 2) return null;
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
      sof = m;
      height = readU16(b, p + 5, false);
      width = readU16(b, p + 7, false);
      components = b[p + 9];
    }
    if (m === 0xda) {
      if (sof < 0) return null;
      // Compressed data runs until the next real marker (FF 00 is an escaped
      // FF byte, FF D0–D7 are restart markers inside the data).
      let q = p + 2 + len;
      for (;;) {
        q = b.indexOf(0xff, q);
        if (q < 0 || q + 1 >= b.length) return null;
        const n = b[q + 1];
        if (n === 0x00 || (n >= 0xd0 && n <= 0xd7)) q += 2;
        else if (n === 0xff) q += 1;
        else break;
      }
      p = q;
      continue;
    }
    p += 2 + len;
  }
  return null;
}

/**
 * Every viewable JPEG inside a file (largest first). RAW files from all
 * camera brands keep one or more ready-made JPEG previews, often full size.
 * Lossless JPEG (the raw sensor data in DNG/CR2) is skipped.
 */
export function findEmbeddedJpegs(b: Uint8Array): EmbeddedJpeg[] {
  const found: EmbeddedJpeg[] = [];
  let i = 0;
  while (i < b.length - 3) {
    i = b.indexOf(0xff, i);
    if (i < 0 || i > b.length - 3) break;
    if (b[i + 1] === 0xd8 && b[i + 2] === 0xff) {
      const jpeg = parseJpegAt(b, i);
      if (jpeg) {
        // Lossless (SOF3) or single-channel streams are raw sensor data, not pictures.
        if (jpeg.width >= 16 && jpeg.height >= 16 && jpeg.components === 3 && !isLosslessJpeg(b, jpeg)) found.push(jpeg);
        i = jpeg.end;
        continue;
      }
    }
    i += 1;
  }
  return found.sort((a, z) => z.width * z.height - a.width * a.height);
}

function isLosslessJpeg(b: Uint8Array, jpeg: EmbeddedJpeg): boolean {
  // Find the SOF marker again and check for the lossless types (C3, C7, CB, CF).
  let p = jpeg.start + 2;
  while (p + 4 <= jpeg.end) {
    let m = b[p + 1];
    while (m === 0xff) {
      p++;
      m = b[p + 1];
    }
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return m === 0xc3 || m === 0xc7 || m === 0xcb || m === 0xcf;
    if (m === 0xda || m === 0xd9) return false;
    p += 2 + readU16(b, p + 2, false);
  }
  return false;
}

// ---------------------------------------------------------------------------
// EXIF blocks of formats exifr can't open
// ---------------------------------------------------------------------------

/** A TIFF block, dropping the optional "Exif\0\0" prefix some writers add. */
function tiffStart(block: Uint8Array): Uint8Array | null {
  let start = 0;
  if (ascii(block, 0, 6) === "Exif\0\0") start = 6;
  const head = ascii(block, start, 4);
  return head === "II*\0" || head === "MM\0*" ? block.subarray(start) : null;
}

/** The EXIF block (as a TIFF) of a WebP file, if it has one. */
export function webpExif(b: Uint8Array): Uint8Array | null {
  let o = 12;
  while (o + 8 <= b.length) {
    const id = ascii(b, o, 4);
    const size = readU32(b, o + 4, true);
    const data = b.subarray(o + 8, o + 8 + size);
    if (id === "EXIF") return tiffStart(data);
    o += 8 + size + (size % 2);
  }
  return null;
}

/** The EXIF block (as a TIFF) of a JPEG XL container, if it has one. */
export function jxlExif(b: Uint8Array): Uint8Array | null {
  for (const box of boxes(b, 0, b.length)) {
    if (box.type === "Exif") return tiffStart(b.subarray(box.start + 4, box.end));
  }
  return null;
}

interface Box {
  type: string;
  start: number; // payload start
  end: number;
}

/** ISO-BMFF boxes (HEIC, AVIF, CR3, JXL) between two offsets. */
function* boxes(b: Uint8Array, from: number, to: number): Generator<Box> {
  let o = from;
  while (o + 8 <= to) {
    let size = readU32(b, o, false);
    const type = ascii(b, o + 4, 4);
    let header = 8;
    if (size === 1) {
      const high = readU32(b, o + 8, false);
      const low = readU32(b, o + 12, false);
      size = high * 2 ** 32 + low;
      header = 16;
    } else if (size === 0) {
      size = to - o;
    }
    if (size < header || o + size > to) return;
    yield { type, start: o + header, end: o + size };
    o += size;
  }
}

// ---------------------------------------------------------------------------
// TIFF tag reading (for CR3 and for RAW files exifr rejects)
// ---------------------------------------------------------------------------

type TagValue = number | number[] | string;
type Ifd = Map<number, TagValue>;

const TYPE_SIZES: Record<number, number> = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8 };

function readIfd(b: Uint8Array, base: number, offset: number, little: boolean): { tags: Ifd; next: number } {
  const tags: Ifd = new Map();
  const at = base + offset;
  if (offset <= 0 || at + 2 > b.length) return { tags, next: 0 };
  const count = readU16(b, at, little);
  for (let i = 0; i < count && i < 1000; i++) {
    const e = at + 2 + i * 12;
    if (e + 12 > b.length) break;
    const tag = readU16(b, e, little);
    const type = readU16(b, e + 2, little);
    const n = readU32(b, e + 4, little);
    const unit = TYPE_SIZES[type];
    if (!unit || n > 100000) continue;
    const total = unit * n;
    const vo = total <= 4 ? e + 8 : base + readU32(b, e + 8, little);
    if (vo + total > b.length) continue;
    if (type === 2) {
      tags.set(tag, ascii(b, vo, Math.min(n, 1024)).replace(/\0[\s\S]*$/, "").trim());
    } else if (type === 5 || type === 10) {
      const values: number[] = [];
      for (let k = 0; k < n; k++) {
        let num = readU32(b, vo + k * 8, little);
        let den = readU32(b, vo + k * 8 + 4, little);
        if (type === 10) {
          num = num | 0;
          den = den | 0;
        }
        values.push(den ? num / den : 0);
      }
      tags.set(tag, n === 1 ? values[0] : values);
    } else if (type === 3 || type === 8) {
      const values = Array.from({ length: n }, (_, k) => readU16(b, vo + k * 2, little));
      tags.set(tag, n === 1 ? values[0] : values);
    } else if (type === 4 || type === 9) {
      const values = Array.from({ length: n }, (_, k) => readU32(b, vo + k * 4, little));
      tags.set(tag, n === 1 ? values[0] : values);
    } else if (type === 1 || type === 7) {
      tags.set(tag, n === 1 ? b[vo] : Array.from(b.subarray(vo, vo + Math.min(n, 64))));
    }
  }
  const nextAt = at + 2 + count * 12;
  return { tags, next: nextAt + 4 <= b.length ? readU32(b, nextAt, little) : 0 };
}

function tiffHeader(b: Uint8Array): { little: boolean; first: number } | null {
  const order = ascii(b, 0, 2);
  if (order !== "II" && order !== "MM") return null;
  const little = order === "II";
  return { little, first: readU32(b, 4, little) };
}

/** Photo data in the shape exifr returns, so both readers are used the same way. */
export interface CameraTags {
  latitude?: number;
  longitude?: number;
  DateTimeOriginal?: Date;
  CreateDate?: Date;
  Make?: string;
  Model?: string;
  LensModel?: string;
  FNumber?: number;
  ExposureTime?: number;
  ISO?: number;
  Orientation?: number;
  FocalLength?: number;
  ExposureCompensation?: number;
}

/** "2024:07:14 18:30:05" (camera local time) -> Date. */
function exifDate(value: TagValue | undefined): Date | undefined {
  if (typeof value !== "string") return undefined;
  const m = value.match(/^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/);
  if (!m) return undefined;
  const d = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]);
  return isNaN(d.getTime()) ? undefined : d;
}

function gpsCoordinate(value: TagValue | undefined, ref: TagValue | undefined): number | undefined {
  if (!Array.isArray(value) || value.length < 2) return undefined;
  const [deg, min = 0, sec = 0] = value;
  const decimal = deg + min / 60 + sec / 3600;
  return ref === "S" || ref === "W" ? -decimal : decimal;
}

function num(value: TagValue | undefined): number | undefined {
  const v = Array.isArray(value) ? value[0] : value;
  return typeof v === "number" && Number.isFinite(v) ? v : undefined;
}

function str(value: TagValue | undefined): string | undefined {
  return typeof value === "string" && value ? value : undefined;
}

function tagsFrom(ifd0: Ifd, exif: Ifd, gps: Ifd): CameraTags {
  return {
    Make: str(ifd0.get(0x010f)),
    Model: str(ifd0.get(0x0110)),
    Orientation: num(ifd0.get(0x0112)),
    DateTimeOriginal: exifDate(exif.get(0x9003)),
    CreateDate: exifDate(exif.get(0x9004)) ?? exifDate(ifd0.get(0x0132)),
    FNumber: num(exif.get(0x829d)),
    ExposureTime: num(exif.get(0x829a)),
    ISO: num(exif.get(0x8827)),
    LensModel: str(exif.get(0xa434)),
    FocalLength: num(exif.get(0x920a)),
    ExposureCompensation: num(exif.get(0x9204)),
    latitude: gpsCoordinate(gps.get(2), gps.get(1)),
    longitude: gpsCoordinate(gps.get(4), gps.get(3)),
  };
}

/** Camera data from a TIFF-structured file or block (IFD0 -> EXIF and GPS). */
export function readTiffTags(b: Uint8Array): CameraTags | null {
  const head = tiffHeader(b);
  if (!head) return null;
  const ifd0 = readIfd(b, 0, head.first, head.little).tags;
  const exifAt = num(ifd0.get(0x8769));
  const gpsAt = num(ifd0.get(0x8825));
  const exif = exifAt ? readIfd(b, 0, exifAt, head.little).tags : new Map();
  const gps = gpsAt ? readIfd(b, 0, gpsAt, head.little).tags : new Map();
  return tagsFrom(ifd0, exif, gps);
}

/** The first IFD of a standalone TIFF block (CR3 keeps EXIF and GPS this way). */
function firstIfd(block: Uint8Array): Ifd {
  const head = tiffHeader(block);
  return head ? readIfd(block, 0, head.first, head.little).tags : new Map();
}

const CANON_UUID = "85c0b687820f11e08111f4ce462b6a48";

/** Camera data from a Canon CR3 file (its CMT1/CMT2/CMT4 blocks). */
export function cr3Tags(b: Uint8Array): CameraTags | null {
  for (const top of boxes(b, 0, b.length)) {
    if (top.type !== "moov") continue;
    for (const box of boxes(b, top.start, top.end)) {
      if (box.type !== "uuid") continue;
      const id = Array.from(b.subarray(box.start, box.start + 16), (x) => x.toString(16).padStart(2, "0")).join("");
      if (id !== CANON_UUID) continue;
      const blocks: Record<string, Uint8Array> = {};
      for (const inner of boxes(b, box.start + 16, box.end)) blocks[inner.type] = b.subarray(inner.start, inner.end);
      if (!blocks.CMT1) return null;
      return tagsFrom(firstIfd(blocks.CMT1), blocks.CMT2 ? firstIfd(blocks.CMT2) : new Map(), blocks.CMT4 ? firstIfd(blocks.CMT4) : new Map());
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// XMP (text metadata some apps use instead of EXIF)
// ---------------------------------------------------------------------------

function indexOfText(b: Uint8Array, text: string, from = 0): number {
  const first = text.charCodeAt(0);
  for (let i = b.indexOf(first, from); i >= 0 && i <= b.length - text.length; i = b.indexOf(first, i + 1)) {
    let ok = true;
    for (let k = 1; k < text.length; k++) {
      if (b[i + k] !== text.charCodeAt(k)) {
        ok = false;
        break;
      }
    }
    if (ok) return i;
  }
  return -1;
}

/** The XMP packet of any file (JPEG, PNG, WebP, HEIC, TIFF, RAW…), if there is one. */
export function findXmp(b: Uint8Array): string | null {
  const start = indexOfText(b, "<x:xmpmeta");
  if (start < 0) return null;
  const end = indexOfText(b, "</x:xmpmeta>", start);
  if (end < 0 || end - start > 4_000_000) return null;
  return new TextDecoder().decode(b.subarray(start, end + 12));
}

/** An XMP property, written either as an attribute or as an element. */
function xmpValue(xmp: string, names: string[]): string | undefined {
  for (const name of names) {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const m =
      xmp.match(new RegExp(`${escaped}\\s*=\\s*"([^"]*)"`)) ??
      xmp.match(new RegExp(`<${escaped}>\\s*(?:<rdf:Alt>\\s*<rdf:li[^>]*>)?([^<]+)<`));
    if (m && m[1].trim()) return m[1].trim();
  }
  return undefined;
}

/** "54,41.1234N", "54,41,7.4N", "54.6823" or "-3.7" -> decimal degrees. */
export function parseXmpCoordinate(value: string | undefined): number | undefined {
  if (!value) return undefined;
  const m = value.trim().match(/^([+-]?\d+(?:\.\d+)?)(?:,(\d+(?:\.\d+)?))?(?:,(\d+(?:\.\d+)?))?\s*([NSEW])?$/i);
  if (!m) return undefined;
  const deg = parseFloat(m[1]);
  const decimal = Math.abs(deg) + (m[2] ? parseFloat(m[2]) / 60 : 0) + (m[3] ? parseFloat(m[3]) / 3600 : 0);
  const negative = deg < 0 || /[SW]/i.test(m[4] ?? "");
  return negative ? -decimal : decimal;
}

function xmpDate(value: string | undefined): Date | undefined {
  if (!value) return undefined;
  const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T12:00:00` : value);
  return isNaN(d.getTime()) ? undefined : d;
}

/** Location, date and camera from XMP text. */
export function xmpTags(xmp: string): CameraTags {
  const lat = parseXmpCoordinate(xmpValue(xmp, ["exif:GPSLatitude", "exifEX:GPSLatitude", "drone-dji:GpsLatitude", "drone-dji:GPSLatitude"]));
  const lng = parseXmpCoordinate(xmpValue(xmp, ["exif:GPSLongitude", "exifEX:GPSLongitude", "drone-dji:GpsLongitude", "drone-dji:GPSLongitude", "drone-dji:GpsLongtitude"]));
  return {
    latitude: lat,
    longitude: lng,
    DateTimeOriginal: xmpDate(xmpValue(xmp, ["exif:DateTimeOriginal", "photoshop:DateCreated", "xmp:CreateDate"])),
    Make: xmpValue(xmp, ["tiff:Make"]),
    Model: xmpValue(xmp, ["tiff:Model"]),
    LensModel: xmpValue(xmp, ["exifEX:LensModel", "aux:Lens"]),
  };
}

// ---------------------------------------------------------------------------
// Removing the location from a file (Settings -> "Remove location from files")
// ---------------------------------------------------------------------------

/** Empties the GPS block of the TIFF/EXIF structure starting at `base`. Returns true if there was one. */
function clearGpsIfd(b: Uint8Array, base: number): boolean {
  const head = ascii(b, base, 4);
  if (head !== "II*\0" && head !== "MM\0*") return false;
  const little = head === "II*\0";
  const ifd0 = base + readU32(b, base + 4, little);
  if (ifd0 + 2 > b.length) return false;
  const count = readU16(b, ifd0, little);
  for (let i = 0; i < count; i++) {
    const e = ifd0 + 2 + i * 12;
    if (e + 12 > b.length) return false;
    if (readU16(b, e, little) !== 0x8825) continue;
    const gps = base + readU32(b, e + 8, little);
    if (gps + 2 > b.length) return false;
    const n = readU16(b, gps, little);
    if (n === 0) return false;
    for (let k = 0; k < n; k++) {
      const g = gps + 2 + k * 12;
      if (g + 12 > b.length) break;
      const size = (TYPE_SIZES[readU16(b, g + 2, little)] ?? 1) * readU32(b, g + 4, little);
      if (size > 4) {
        const at = base + readU32(b, g + 8, little);
        if (at + size <= b.length && size < 4096) b.fill(0, at, at + size); // the coordinate values themselves
      }
      b.fill(0, g, g + 12);
    }
    b.fill(0, gps, gps + 2); // no entries left (the following "next IFD" link is now 0 too)
    return true;
  }
  return false;
}

/** Overwrites XMP location values (exif:GPS…, drone GPS) with spaces, keeping the file's layout. */
function blankXmpGps(b: Uint8Array): boolean {
  let changed = false;
  for (let start = indexOfText(b, "<x:xmpmeta"); start >= 0; start = indexOfText(b, "<x:xmpmeta", start + 10)) {
    const end = indexOfText(b, "</x:xmpmeta>", start);
    if (end < 0) break;
    // latin1 keeps one character per byte, so match positions are byte offsets.
    let text = "";
    for (let i = start; i < end; i += 8192) text += String.fromCharCode(...b.subarray(i, Math.min(end, i + 8192)));
    const patterns = [
      /(?:exif|exifEX|drone-dji):G[Pp][Ss][A-Za-z]*\s*=\s*"([^"]*)"/g,
      /<(?:exif|exifEX|drone-dji):G[Pp][Ss][A-Za-z]*>([^<]*)</g,
    ];
    for (const pattern of patterns) {
      for (const m of text.matchAll(pattern)) {
        if (!m[1]) continue;
        const at = start + (m.index ?? 0) + m[0].length - m[1].length - 1;
        b.fill(0x20, at, at + m[1].length);
        changed = true;
      }
    }
  }
  return changed;
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(b: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < b.length; i++) c = CRC_TABLE[(c ^ b[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function* pngChunks(b: Uint8Array) {
  let o = 8;
  while (o + 12 <= b.length) {
    const length = readU32(b, o, false);
    if (o + 12 + length > b.length) return;
    yield { type: ascii(b, o + 4, 4), at: o, data: o + 8, length };
    o += 12 + length;
  }
}

/**
 * A copy of the file with its GPS location removed (EXIF GPS block and XMP
 * location values), or the same bytes if it had none. Nothing else changes:
 * camera data, date and orientation stay, and the image isn't re-encoded.
 */
export function removeLocation(input: Uint8Array): Uint8Array {
  const b = input.slice();
  const kind = sniffPhoto(b);
  let changed = false;

  // EXIF blocks marked "Exif\0\0" (JPEG, HEIC/AVIF, some WebP).
  for (let i = indexOfText(b, "Exif\0\0"); i >= 0; i = indexOfText(b, "Exif\0\0", i + 6)) {
    if (clearGpsIfd(b, i + 6)) changed = true;
  }
  // Bare TIFF blocks: PNG "eXIf" chunk, WebP "EXIF" chunk.
  if (kind === "png") {
    for (const chunk of pngChunks(b)) if (chunk.type === "eXIf" && clearGpsIfd(b, chunk.data)) changed = true;
  }
  if (kind === "webp") {
    let o = 12;
    while (o + 8 <= b.length) {
      const size = readU32(b, o + 4, true);
      if (ascii(b, o, 4) === "EXIF" && clearGpsIfd(b, o + 8)) changed = true;
      o += 8 + size + (size % 2);
    }
  }
  if (blankXmpGps(b)) changed = true;

  // PNG chunks carry checksums: recompute the ones that changed.
  if (changed && kind === "png") {
    for (const chunk of pngChunks(b)) {
      const crc = crc32(b.subarray(chunk.at + 4, chunk.data + chunk.length));
      const at = chunk.data + chunk.length;
      b[at] = crc >>> 24;
      b[at + 1] = (crc >>> 16) & 0xff;
      b[at + 2] = (crc >>> 8) & 0xff;
      b[at + 3] = crc & 0xff;
    }
  }
  return changed ? b : input;
}

// ---------------------------------------------------------------------------
// Canon CRW (CIFF): older Canon RAW files keep their camera data in a "heap"
// of tagged records instead of EXIF.
// ---------------------------------------------------------------------------

function ciffRecords(b: Uint8Array, start: number, end: number, depth: number, out: Map<number, Uint8Array>) {
  if (depth > 4 || end - start < 4 || end > b.length) return;
  const tableAt = start + readU32(b, end - 4, true);
  if (tableAt < start || tableAt + 2 > end) return;
  const count = readU16(b, tableAt, true);
  for (let i = 0; i < count && i < 512; i++) {
    const e = tableAt + 2 + i * 10;
    if (e + 10 > end) break;
    const tag = readU16(b, e, true);
    const location = tag & 0xc000;
    const type = tag & 0x3800;
    const id = tag & 0x3fff;
    let data: Uint8Array;
    if (location === 0x4000) {
      data = b.subarray(e + 2, e + 10); // small values are stored in the record itself
    } else {
      const size = readU32(b, e + 2, true);
      const at = start + readU32(b, e + 6, true);
      if (at < start || at + size > end) continue;
      data = b.subarray(at, at + size);
      if (type === 0x2800 || type === 0x3000) {
        ciffRecords(b, at, at + size, depth + 1, out); // a nested heap
        continue;
      }
    }
    if (!out.has(id)) out.set(id, data);
  }
}

function readF32(b: Uint8Array, o: number): number {
  return new DataView(b.buffer, b.byteOffset + o, 4).getFloat32(0, true);
}

/** Canon's EV encoding: 1/32 steps, with 12 and 20 meaning 1/3 and 2/3. */
function canonEv(value: number): number {
  const sign = value < 0 ? -1 : 1;
  let v = Math.abs(value);
  let frac = v & 0x1f;
  v -= frac;
  if (frac === 0x0c) frac = 0x20 / 3;
  else if (frac === 0x14) frac = 0x40 / 3;
  return (sign * (v + frac)) / 0x20;
}

/** Camera data from a Canon CRW file. */
export function crwTags(b: Uint8Array): CameraTags | null {
  if (ascii(b, 0, 2) !== "II" || ascii(b, 6, 8) !== "HEAPCCDR") return null;
  const records = new Map<number, Uint8Array>();
  ciffRecords(b, readU32(b, 2, true), b.length, 0, records);
  const tags: CameraTags = {};
  const makeModel = records.get(0x080a);
  if (makeModel) {
    const [make, model] = ascii(makeModel, 0, Math.min(makeModel.length, 128)).split("\0");
    tags.Make = make?.trim() || undefined;
    tags.Model = model?.trim() || undefined;
  }
  const time = records.get(0x180e); // seconds since 1970, camera local time
  if (time && time.length >= 4) {
    const seconds = readU32(time, 0, true);
    if (seconds > 0) {
      const utc = new Date(seconds * 1000);
      // Camera clocks have no time zone: show the same wall-clock time.
      tags.DateTimeOriginal = new Date(utc.getUTCFullYear(), utc.getUTCMonth(), utc.getUTCDate(), utc.getUTCHours(), utc.getUTCMinutes(), utc.getUTCSeconds());
    }
  }
  const exposure = records.get(0x1818); // [exposure compensation, shutter (Tv), aperture (Av)] in EV
  if (exposure && exposure.length >= 12) {
    const ev = readF32(exposure, 0);
    const tv = readF32(exposure, 4);
    const av = readF32(exposure, 8);
    if (Number.isFinite(tv) && Math.abs(tv) < 20) tags.ExposureTime = Math.pow(2, -tv);
    if (Number.isFinite(av) && av > 0 && av < 20) tags.FNumber = Math.round(Math.pow(2, av / 2) * 10) / 10;
    if (Number.isFinite(ev) && Math.abs(ev) < 10) tags.ExposureCompensation = Math.round(ev * 3) / 3;
  }
  // Camera settings [25] = units of the focal length record below.
  const settings = records.get(0x102d);
  const focalUnits = settings && settings.length >= 52 ? readU16(settings, 50, true) || 1 : 1;
  const focal = records.get(0x1029) ?? records.get(0x5029); // [type, focal length, ...]
  if (focal && focal.length >= 4) {
    const mm = readU16(focal, 2, true) / focalUnits;
    if (mm > 0 && mm < 5000) tags.FocalLength = Math.round(mm * 10) / 10;
  }
  // Canon shot info (signed 16-bit, Canon's EV encoding): [2] base ISO,
  // [4] aperture, [5] shutter, [6] exposure compensation.
  const shot = records.get(0x102a);
  if (shot && shot.length >= 14) {
    const at = (i: number) => new DataView(shot.buffer, shot.byteOffset + i * 2, 2).getInt16(0, true);
    const iso = Math.round(Math.exp((at(2) / 32) * Math.LN2) * (100 / 32));
    if (iso >= 25 && iso <= 409600) tags.ISO = iso;
    if (tags.FNumber === undefined && at(4) > 0) tags.FNumber = Math.round(Math.pow(2, canonEv(at(4)) / 2) * 10) / 10;
    if (tags.ExposureTime === undefined && at(5) !== 0) tags.ExposureTime = Math.pow(2, -canonEv(at(5)));
    if (tags.ExposureCompensation === undefined) tags.ExposureCompensation = Math.round(canonEv(at(6)) * 3) / 3;
  }
  const info = records.get(0x1810); // image info: width, height, aspect, rotation (degrees)
  if (info && info.length >= 16) {
    const rotation = new DataView(info.buffer, info.byteOffset + 12, 4).getInt32(0, true);
    tags.Orientation = rotation === 90 ? 6 : rotation === 180 ? 3 : rotation === 270 || rotation === -90 ? 8 : 1;
  }
  return tags;
}

// ---------------------------------------------------------------------------
// Writing camera data into a converted JPEG (canvas output has none)
// ---------------------------------------------------------------------------

type Entry = { tag: number; type: number; count: number; data: Uint8Array };

function u16le(v: number) { return new Uint8Array([v & 0xff, (v >> 8) & 0xff]); }
function u32le(v: number) { return new Uint8Array([v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff]); }
function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}
const asciiEntry = (tag: number, text: string): Entry => {
  const bytes = new TextEncoder().encode(text.replace(/[^\x20-\x7e]/g, "?").slice(0, 120) + "\0");
  return { tag, type: 2, count: bytes.length, data: bytes };
};
function rationalEntry(tag: number, values: number[], signed = false): Entry {
  const parts = values.flatMap((v) => {
    const den = Number.isInteger(v) ? 1 : v < 1 && v > 0 ? 1_000_000 : 10_000;
    const num = Math.round(v * den);
    return [u32le(signed ? num >>> 0 : Math.max(0, num)), u32le(den)];
  });
  return { tag, type: signed ? 10 : 5, count: values.length, data: concat(parts) };
}
/** Exposure times like 1/630 as an exact fraction. */
function exposureEntry(seconds: number): Entry {
  if (seconds > 0 && seconds < 1) {
    return { tag: 0x829a, type: 5, count: 1, data: concat([u32le(1), u32le(Math.round(1 / seconds))]) };
  }
  return rationalEntry(0x829a, [seconds]);
}

/** One IFD (sorted entries, values after it). Returns bytes laid out at `offset`. */
function ifdBytes(entries: Entry[], offset: number): Uint8Array {
  entries.sort((a, b) => a.tag - b.tag);
  const tableSize = 2 + entries.length * 12 + 4;
  let dataAt = offset + tableSize;
  const table: Uint8Array[] = [u16le(entries.length)];
  const data: Uint8Array[] = [];
  for (const e of entries) {
    table.push(u16le(e.tag), u16le(e.type), u32le(e.count));
    if (e.data.length <= 4) {
      const padded = new Uint8Array(4);
      padded.set(e.data);
      table.push(padded);
    } else {
      table.push(u32le(dataAt));
      const padded = e.data.length % 2 ? concat([e.data, new Uint8Array(1)]) : e.data;
      data.push(padded);
      dataAt += padded.length;
    }
  }
  table.push(u32le(0));
  return concat([...table, ...data]);
}

function exifDateText(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}:${p(d.getMonth() + 1)}:${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

function dms(value: number): number[] {
  const v = Math.abs(value);
  const d = Math.floor(v);
  const m = Math.floor((v - d) * 60);
  const s = Math.round(((v - d) * 60 - m) * 60 * 100) / 100;
  return [d, m, s];
}

/**
 * An EXIF block (APP1 segment) with the photo's camera data, for a JPEG made
 * in the browser. Orientation is always 1: converted photos are drawn upright.
 */
export function buildExifSegment(tags: CameraTags, includeLocation: boolean): Uint8Array | null {
  const ifd0: Entry[] = [{ tag: 0x0112, type: 3, count: 1, data: u16le(1) }];
  if (tags.Make) ifd0.push(asciiEntry(0x010f, tags.Make));
  if (tags.Model) ifd0.push(asciiEntry(0x0110, tags.Model));
  const exif: Entry[] = [];
  if (tags.ExposureTime && tags.ExposureTime > 0) exif.push(exposureEntry(tags.ExposureTime));
  if (tags.FNumber && tags.FNumber > 0) exif.push(rationalEntry(0x829d, [tags.FNumber]));
  if (tags.ISO && tags.ISO > 0) exif.push({ tag: 0x8827, type: 3, count: 1, data: u16le(Math.min(65535, Math.round(tags.ISO))) });
  const taken = tags.DateTimeOriginal ?? tags.CreateDate;
  if (taken instanceof Date && !isNaN(taken.getTime())) exif.push(asciiEntry(0x9003, exifDateText(taken)));
  if (typeof tags.ExposureCompensation === "number") exif.push(rationalEntry(0x9204, [tags.ExposureCompensation], true));
  if (tags.FocalLength && tags.FocalLength > 0) exif.push(rationalEntry(0x920a, [tags.FocalLength]));
  if (tags.LensModel) exif.push(asciiEntry(0xa434, tags.LensModel));
  const gps: Entry[] = [];
  if (includeLocation && typeof tags.latitude === "number" && typeof tags.longitude === "number") {
    gps.push({ tag: 0, type: 1, count: 4, data: new Uint8Array([2, 3, 0, 0]) });
    gps.push(asciiEntry(1, tags.latitude >= 0 ? "N" : "S"), rationalEntry(2, dms(tags.latitude)));
    gps.push(asciiEntry(3, tags.longitude >= 0 ? "E" : "W"), rationalEntry(4, dms(tags.longitude)));
  }
  if (ifd0.length === 1 && exif.length === 0 && gps.length === 0) return null;

  // Lay out: header(8) | IFD0 | Exif IFD | GPS IFD, pointers filled in two passes.
  if (exif.length) ifd0.push({ tag: 0x8769, type: 4, count: 1, data: u32le(0) });
  if (gps.length) ifd0.push({ tag: 0x8825, type: 4, count: 1, data: u32le(0) });
  const first = ifdBytes([...ifd0], 8);
  const exifAt = 8 + first.length;
  const exifBlock = exif.length ? ifdBytes(exif, exifAt) : new Uint8Array(0);
  const gpsAt = exifAt + exifBlock.length;
  const gpsBlock = gps.length ? ifdBytes(gps, gpsAt) : new Uint8Array(0);
  for (const e of ifd0) {
    if (e.tag === 0x8769) e.data = u32le(exifAt);
    if (e.tag === 0x8825) e.data = u32le(gpsAt);
  }
  const tiff = concat([new Uint8Array([0x49, 0x49, 0x2a, 0x00]), u32le(8), ifdBytes(ifd0, 8), exifBlock, gpsBlock]);
  const payload = concat([new TextEncoder().encode("Exif\0\0"), tiff]);
  if (payload.length + 2 > 0xffff) return null;
  return concat([new Uint8Array([0xff, 0xe1]), new Uint8Array([(payload.length + 2) >> 8, (payload.length + 2) & 0xff]), payload]);
}

/** True if a JPEG already carries an EXIF block. */
export function hasExif(jpeg: Uint8Array): boolean {
  let p = 2;
  while (p + 4 <= jpeg.length && jpeg[p] === 0xff) {
    const m = jpeg[p + 1];
    if (m === 0xda || m === 0xd9) return false;
    const len = readU16(jpeg, p + 2, false);
    if (m === 0xe1 && ascii(jpeg, p + 4, 6) === "Exif\0\0") return true;
    p += 2 + len;
  }
  return false;
}

/** The JPEG with an EXIF block added right after its start marker. */
export function withExif(jpeg: Uint8Array, segment: Uint8Array): Uint8Array {
  return concat([jpeg.subarray(0, 2), segment, jpeg.subarray(2)]);
}
