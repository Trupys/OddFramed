export const DEFAULT_COLLECTION_SLUG = "new-collection";

/**
 * URL-safe collection slug: "Kelionė į Paryžių" -> "kelione-i-paryziu".
 * Accents are dropped, anything else that isn't a-z or 0-9 becomes "-".
 * Titles with no Latin letters or digits at all (e.g. "東京") fall back to a
 * short stable id, so every title gets a usable slug.
 */
export function slugify(input: string): string {
  const slug = input
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
    .replace(/-+$/, "");
  return slug || `collection-${hash(input)}`;
}

/** Title for a collection that only exists as a slug on its photos. */
export function titleFromSlug(slug: string): string {
  if (slug === DEFAULT_COLLECTION_SLUG) return "New Collection";
  return slug
    .split("-")
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

function hash(value: string): string {
  let h = 0;
  for (const char of value) h = (Math.imul(31, h) + char.codePointAt(0)!) | 0;
  return (h >>> 0).toString(36).slice(0, 6);
}
