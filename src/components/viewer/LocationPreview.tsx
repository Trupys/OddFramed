"use client";

import { useEffect, useRef, useState } from "react";
import { MapPin } from "lucide-react";
import { previewSrc } from "@/lib/images";
import { cn } from "@/lib/utils";
import type { ImageData } from "@/types";

const WIDTH = 224;
const HEIGHT = 144;
/** Room the preview needs; it opens above the coordinates unless there's more room below. */
const ROOM = HEIGHT + 24;

/** A still map of the spot from Mapbox's Static Images API (no map library to load). */
function staticMapUrl({ lat, lng }: { lat: number; lng: number }, dark: boolean, token: string): string {
  const style = dark ? "dark-v11" : "light-v11";
  return `https://api.mapbox.com/styles/v1/mapbox/${style}/static/${lng.toFixed(5)},${lat.toFixed(5)},10,0/${WIDTH}x${HEIGHT}@2x?access_token=${encodeURIComponent(token)}`;
}

/**
 * The photo's coordinates. Hovering them (or focusing with the keyboard, or
 * tapping on a touch screen) shows a small map with only this photo on it.
 */
export function LocationPreview({ image, location }: { image: ImageData; location: { lat: number; lng: number } }) {
  const token = process.env.NEXT_PUBLIC_MAPBOX_TOKEN;
  const [open, setOpen] = useState(false);
  const [below, setBelow] = useState(false);
  const [dark, setDark] = useState(false);
  const wrapRef = useRef<HTMLSpanElement>(null);
  const pointerType = useRef("mouse");

  const show = () => {
    const wrap = wrapRef.current;
    const panel = wrap?.closest("[data-viewer-details]");
    if (wrap && panel) {
      const spot = wrap.getBoundingClientRect();
      const box = panel.getBoundingClientRect();
      const above = spot.top - box.top;
      setBelow(above < ROOM && box.bottom - spot.bottom > above);
    }
    setDark(document.documentElement.classList.contains("dark"));
    setOpen(true);
  };

  // A tap anywhere else closes it on touch screens.
  useEffect(() => {
    if (!open) return;
    const away = (event: PointerEvent) => {
      if (!wrapRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);

  const coordinates = `${location.lat.toFixed(4)}, ${location.lng.toFixed(4)}`;
  if (!token) return <span className="tabular-nums">{coordinates}</span>;

  return (
    <span
      ref={wrapRef}
      className="relative inline-block"
      onPointerEnter={(e) => e.pointerType === "mouse" && show()}
      onPointerLeave={(e) => e.pointerType === "mouse" && setOpen(false)}
    >
      <button
        type="button"
        aria-expanded={open}
        aria-label={`${coordinates}, show on a map`}
        onPointerDown={(e) => {
          pointerType.current = e.pointerType;
        }}
        onClick={() => {
          if (pointerType.current === "mouse") return;
          if (open) setOpen(false);
          else show();
        }}
        onFocus={(e) => e.currentTarget.matches(":focus-visible") && show()}
        onBlur={() => setOpen(false)}
        className="inline-flex items-center gap-1 text-[11px] font-semibold tabular-nums text-sky-700 dark:text-sky-300 underline decoration-dotted decoration-sky-700/40 dark:decoration-sky-300/40 underline-offset-4 cursor-help"
      >
        <MapPin size={11} aria-hidden /> {coordinates}
      </button>
      {open && (
        <span
          role="img"
          aria-label={`Map of where ${image.title || "this photo"} was taken`}
          className={cn(
            "absolute right-0 z-20 block overflow-hidden rounded-xl border border-border bg-muted shadow-2xl animate-in fade-in zoom-in-95 duration-150",
            below ? "top-full mt-2 origin-top-right" : "bottom-full mb-2 origin-bottom-right",
          )}
          style={{ width: WIDTH, height: HEIGHT }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- a Mapbox static image */}
          <img src={staticMapUrl(location, dark, token)} alt="" width={WIDTH} height={HEIGHT} className="block h-full w-full" />
          <span className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 h-10 w-10 overflow-hidden rounded-lg border-2 border-white bg-muted shadow-md">
            {/* eslint-disable-next-line @next/next/no-img-element -- resized by Cloudflare, see lib/images.ts */}
            <img src={previewSrc(image, 120, 120)} alt="" className="h-full w-full object-cover" />
          </span>
        </span>
      )}
    </span>
  );
}
