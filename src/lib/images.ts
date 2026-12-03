/**
 * Smaller image variants via Cloudflare Image Transformations.
 *
 * Photos live in Cloudflare R2 behind a Cloudflare-proxied domain. Once
 * "Transformations" is enabled for that zone in the Cloudflare dashboard, any
 * photo can be fetched resized by prefixing its path with /cdn-cgi/image/<options>.
 *
 * Set NEXT_PUBLIC_IMAGE_RESIZE_HOST (e.g. "photos.oddframed.com") to turn this on.
 * When it is unset, every helper returns the original URL, so nothing breaks
 * before transformations are enabled.
 */
const RESIZE_HOST = (process.env.NEXT_PUBLIC_IMAGE_RESIZE_HOST ?? "").trim().toLowerCase();

export interface ResizeOptions {
  width: number;
  height?: number;
  /** "scale-down" keeps the aspect ratio and never enlarges; "cover" crops to fill width x height. */
  fit?: "scale-down" | "cover";
  quality?: number;
}

function resizableUrl(src: string): URL | null {
  if (!RESIZE_HOST) return null;
  try {
    const url = new URL(src);
    return url.hostname.toLowerCase() === RESIZE_HOST ? url : null;
  } catch {
    return null;
  }
}

/** URL of a resized variant, or the original URL when resizing is off. */
export function imageUrl(src: string, { width, height, fit = "scale-down", quality = 82 }: ResizeOptions): string {
  const url = resizableUrl(src);
  if (!url) return src;
  const options = [`width=${width}`, height ? `height=${height}` : null, `fit=${fit}`, `quality=${quality}`, "format=auto"]
    .filter(Boolean)
    .join(",");
  return `${url.origin}/cdn-cgi/image/${options}${url.pathname}`;
}

/** A srcset with one resized variant per width, or undefined when resizing is off. */
export function imageSrcSet(src: string, widths: readonly number[]): string | undefined {
  if (!resizableUrl(src)) return undefined;
  return widths.map((width) => `${imageUrl(src, { width })} ${width}w`).join(", ");
}

/**
 * The picture to show in grids, cards and map pins: a resized variant when
 * Cloudflare resizing is on, otherwise the small preview saved at upload
 * (older photos without one fall back to the original).
 */
export function previewSrc(image: { src: string; thumb?: string }, width: number, height?: number): string {
  if (resizableUrl(image.src)) return imageUrl(image.src, { width, height, fit: height ? "cover" : "scale-down" });
  return image.thumb ?? image.src;
}
