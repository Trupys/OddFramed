"use client";

import { useState } from "react";
import { MapPin } from "lucide-react";
import { cn } from "@/lib/utils";
import type { MapView } from "@/lib/map-style";
import type { MapCardField } from "@/lib/settings-shared";
import { PhotoCard, type CardPhoto } from "@/components/map/PhotoCard";
import { SatelliteButton } from "@/components/map/MapViewToggle";

/**
 * The owner's own photos (the Glenfinnan Viaduct in Scotland, a waterfall in
 * Italy and a winter road in Lithuania), with made-up camera details.
 * Positions are where those places fall on the preview map, in percent.
 */
export const PREVIEW_PHOTOS: { id: string; country: string; x: string; y: string; pin: string; card: CardPhoto }[] = [
  {
    id: "glenfinnan",
    country: "Scotland",
    x: "20.4%",
    y: "24.9%",
    pin: "/preview/glenfinnan-pin.webp",
    card: { src: "/preview/glenfinnan.webp", title: "Glenfinnan Viaduct", place: "Glenfinnan · Scotland", date: "14 Apr 2024", collection: "Scottish Highlands", description: "The steam train crossing the viaduct in the morning light.", exposure: ["ƒ/8", "1/1000s", "ISO 200"], camera: "Sony α7 IV · 24–70mm" },
  },
  {
    id: "waterfall",
    country: "Italy",
    x: "55.9%",
    y: "82.8%",
    pin: "/preview/waterfall-pin.webp",
    card: { src: "/preview/waterfall.webp", title: "Forest waterfall", place: "Italy", date: "9 Aug 2023", exposure: ["ƒ/11", "1/4s", "ISO 100"], camera: "Fujifilm X-T5 · XF 10–24mm" },
  },
  {
    id: "winter-road",
    country: "Lithuania",
    x: "82%",
    y: "33%",
    pin: "/preview/winter-road-pin.webp",
    card: { src: "/preview/winter-road.webp", title: "Winter road", place: "Lithuania", date: "21 Jan 2024", exposure: ["ƒ/5.6", "1/320s", "ISO 400"], camera: "Nikon Z6 II · 24–120mm" },
  },
];

/** What the small card on phones shows. */
const PHONE_CARD: MapCardField[] = ["title"];
/** The larger card shows what can be read from a photo, so visitors see it (more than the map's default). */
const SHOWCASE_CARD: MapCardField[] = ["title", "exposure", "camera"];

/** Made-up groups of photos (Paris, Amsterdam, Copenhagen, Prague), drawn like the map's own bubbles. */
const CLUSTERS = [
  { x: "36.4%", y: "61.3%", count: 23 },
  { x: "41.6%", y: "46.1%", count: 6 },
  { x: "57.3%", y: "30.7%", count: 4 },
  { x: "61.1%", y: "56.1%", count: 11 },
];

/**
 * The right side of the sign-in screen: the site in action, built from a map
 * picture (the site's own map style, or satellite, rendered once) and live
 * elements, so it stays sharp and follows the theme. Pointing at a photo, or
 * tapping it, shows its card.
 */
export function AppPreview() {
  const [active, setActive] = useState(PREVIEW_PHOTOS[0].id);
  const [view, setView] = useState<MapView>("map");
  const shown = PREVIEW_PHOTOS.find((photo) => photo.id === active) ?? PREVIEW_PHOTOS[0];
  const satellite = view === "satellite";

  return (
    <figure className="relative w-full max-w-2xl mx-auto" aria-label="A preview of OddFramed: your photos pinned on a map">
      <div className="rounded-2xl border border-border bg-card shadow-2xl overflow-hidden">
        <div className="flex items-center gap-1.5 px-3.5 h-8 border-b border-border/70 bg-muted/40" aria-hidden>
          <span className="h-2.5 w-2.5 rounded-full bg-foreground/15" />
          <span className="h-2.5 w-2.5 rounded-full bg-foreground/15" />
          <span className="h-2.5 w-2.5 rounded-full bg-foreground/15" />
          <span className="ml-3 text-[10px] text-muted-foreground tracking-widest uppercase">oddframed.com</span>
        </div>
        <div className="relative aspect-[4/3] overflow-hidden">
          {/* eslint-disable-next-line @next/next/no-img-element -- static map picture */}
          <img
            src={satellite ? "/preview/map-satellite.webp" : "/preview/map.webp"}
            alt=""
            width={1232}
            height={924}
            className={cn("absolute inset-0 w-full h-full object-cover", !satellite && "dark:invert dark:hue-rotate-180 dark:brightness-[0.85]")}
          />
          {CLUSTERS.map(({ x, y, count }) => (
            <span
              key={count}
              aria-hidden
              className="absolute -translate-x-1/2 -translate-y-1/2 size-7 sm:size-8 rounded-full bg-card border border-foreground shadow-md flex items-center justify-center text-[11px] sm:text-xs font-black text-foreground"
              style={{ left: x, top: y }}
            >
              {count}
            </span>
          ))}
          {PREVIEW_PHOTOS.map((photo) => {
            const on = photo.id === active;
            return (
              <button
                key={photo.id}
                type="button"
                aria-label={`Show the photo from ${photo.country}`}
                aria-pressed={on}
                onPointerEnter={() => setActive(photo.id)}
                onFocus={() => setActive(photo.id)}
                onClick={() => setActive(photo.id)}
                className={cn(
                  "absolute -translate-x-1/2 -translate-y-1/2 aspect-square border-2 border-white overflow-hidden transition-[height,box-shadow] duration-300 ease-out focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground",
                  on ? "h-[16%] rounded-lg shadow-2xl ring-1 ring-black/10 z-10" : "h-[7.5%] rounded-md shadow-md hover:shadow-xl",
                )}
                style={{ left: photo.x, top: photo.y }}
              >
                {/* eslint-disable-next-line @next/next/no-img-element -- small static preview image */}
                <img src={photo.pin} alt="" className="w-full h-full object-cover" />
              </button>
            );
          })}
          <SatelliteButton view={view} onChange={setView} className="absolute top-2 right-2 z-20 size-8" />
          <span className={cn("absolute bottom-1 right-2 text-[8px] sm:text-[9px]", satellite ? "text-white/70" : "text-black/55 dark:text-white/55")}>
            © Mapbox © OpenStreetMap{satellite && " © Maxar"}
          </span>
        </div>
      </div>

      {/* The chosen photo's card, as the map shows it, over the map's corner.
          Phones get a smaller one (name and place), clear of the other photos. */}
      <div className="absolute z-20 -bottom-6 -left-2 w-[40%] sm:w-auto sm:-left-8 animate-[float-gentle_7s_ease-in-out_infinite] motion-reduce:animate-none [@media(max-height:560px)]:hidden">
        <PhotoCard key={`${shown.id}-small`} photo={shown.card} fields={PHONE_CARD} small className="w-full sm:hidden animate-pop-in origin-bottom-left" />
        <PhotoCard key={shown.id} photo={shown.card} fields={SHOWCASE_CARD} className="hidden sm:block animate-pop-in origin-bottom-left" />
      </div>

      <div className="absolute -top-4 -right-2 sm:-right-5 rounded-full border border-border bg-card shadow-lg px-3 py-1.5 text-[10px] sm:text-[11px] font-semibold flex items-center gap-1.5 animate-[float-gentle_8s_ease-in-out_infinite_1s] motion-reduce:animate-none">
        <MapPin size={12} className="text-destructive" aria-hidden /> Location read from the photo
      </div>
    </figure>
  );
}
