import { MAP_PIN_SIZES, type MapCardField, type MapPinSize } from "@/lib/settings-shared";
import { PhotoCard } from "@/components/map/PhotoCard";
import { PREVIEW_PHOTOS } from "@/components/auth/AppPreview";

/** Photos on the preview map at the medium size, in px (about the map's own size at this zoom). */
const PIN = 36;

/** Made-up groups of photos, drawn like the map's own bubbles. */
const GROUPS = [
  { x: "41.6%", y: "46.1%", count: 6 },
  { x: "61.1%", y: "56.1%", count: 11 },
];

/**
 * Settings -> Map: a piece of the map with photos at the chosen size, and the
 * card of one of them with the chosen details. The map is the same picture as
 * the sign-in screen's (the site's own map style, rendered once).
 */
export function MapCardPreview({ fields, pinSize }: { fields: readonly MapCardField[]; pinSize: MapPinSize }) {
  const scale = MAP_PIN_SIZES.find((size) => size.id === pinSize)?.scale ?? 1;
  const pin = Math.round(PIN * scale);
  const [shown, ...others] = PREVIEW_PHOTOS;

  return (
    <figure className="w-full max-w-xl">
      <div className="relative w-full aspect-square sm:aspect-[4/3] overflow-hidden rounded-xl border border-border bg-muted shadow-sm">
        {/* The map picture keeps its shape (cut at the sides on phones), so the photos stay on their places. */}
        <div className="absolute inset-y-0 left-1/2 -translate-x-1/2 aspect-[4/3]" aria-hidden>
          {/* eslint-disable-next-line @next/next/no-img-element -- static map picture */}
          <img
            src="/preview/map.webp"
            alt=""
            width={1232}
            height={924}
            className="absolute inset-0 h-full w-full dark:invert dark:hue-rotate-180 dark:brightness-[0.85]"
          />
          {GROUPS.map(({ x, y, count }) => (
            <span
              key={count}
              className="absolute -translate-x-1/2 -translate-y-1/2 size-8 rounded-full bg-card border border-foreground shadow-md flex items-center justify-center text-xs font-black text-foreground"
              style={{ left: x, top: y }}
            >
              {count}
            </span>
          ))}
          {[shown, ...others].map((photo) => (
            // eslint-disable-next-line @next/next/no-img-element -- small static preview image
            <img
              key={photo.id}
              src={photo.pin}
              alt=""
              data-preview-pin={photo.id === shown.id || undefined}
              className="absolute -translate-x-1/2 -translate-y-1/2 rounded-md border-2 border-white object-cover shadow-md transition-[width,height] duration-300 ease-out"
              style={{ left: photo.x, top: photo.y, width: pin, height: pin }}
            />
          ))}
          {/* The card of the first photo, beside it, as pointing at it on the map shows it. */}
          <span
            className="absolute z-10 transition-[margin] duration-300 ease-out"
            style={{ left: shown.x, top: shown.y, marginLeft: pin / 2 + 10, marginTop: -pin / 2 }}
          >
            <PhotoCard photo={shown.card} fields={fields} small className="w-40 sm:hidden" />
            <PhotoCard photo={shown.card} fields={fields} className="hidden sm:block" />
          </span>
        </div>
        <span className="absolute bottom-1 right-2 text-[9px] text-black/55 dark:text-white/55">© Mapbox © OpenStreetMap</span>
      </div>
      <figcaption className="mt-2 text-center text-[10px] text-muted-foreground">Preview</figcaption>
    </figure>
  );
}
