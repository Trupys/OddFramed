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
}

/** Walks one JPEG stream starting at `s` (FF D8). Returns its size and end, or null if it isn't a valid image. */
function parseJpegAt(b: Uint8Array, s: number): EmbeddedJpeg | null {
  let p = s + 2;
  let width = 0;
  let height = 0;
  let sof = -1;
  while (p + 4 <= b.length) {
    if (b[p] !== 0xff) return null;
    let m = b[p + 1];
    while (m === 0xff && p + 2 < b.length) {
      p++;
      m = b[p + 1];
    }
    if (m === 0xd9) return sof >= 0 && width > 0 && height > 0 ? { start: s, end: p + 2, width, height } : null;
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
        // Lossless (SOF3) streams are raw sensor data, not pictures.
        if (jpeg.width >= 16 && jpeg.height >= 16 && !isLosslessJpeg(b, jpeg)) found.push(jpeg);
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
