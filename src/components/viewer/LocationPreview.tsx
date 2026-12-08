"use client";

import { useEffect, useRef, useState } from "react";
import Map, { Marker, type MapRef } from "react-map-gl/mapbox";
import "mapbox-gl/dist/mapbox-gl.css";
import { MapPin } from "lucide-react";
import { previewSrc } from "@/lib/images";
import { applyMapLook, mapStyle, type MapView } from "@/lib/map-style";
import { useIsDark } from "@/lib/use-theme";
import { cn } from "@/lib/utils";
import { MapViewSwitch } from "@/components/map/MapViewToggle";
import type { ImageData } from "@/types";

const WIDTH = 288;
const HEIGHT = 192;
/** Room the map needs; it opens above the coordinates unless there's more room below. */
const ROOM = HEIGHT + 24;
/** The photo's surroundings: its region, so the place is easy to recognise. */
const ZOOM = 5;

/**
 * Where the photo was taken: its place name, or its coordinates when it has
 * none (the editor always shows the coordinates). Pointing at it (or focusing them with the
 * keyboard, or tapping on a touch screen) opens a small map, like the one for
 * choosing a location, with only this photo on it. The map is made the first
 * time and then kept, so it opens instantly after that.
 */
export function LocationPreview({
  image,
  location,
  place,
}: {
  image: ImageData;
  location: { lat: number; lng: number };
  place?: string | null;
}) {
  const token = process.env.NEXT_PUBLIC_MAPBOX_TOKEN;
  const [open, setOpen] = useState(false);
  const [made, setMade] = useState(false);
  const [below, setBelow] = useState(false);
  const [view, setView] = useState<MapView>("map");
  const isDark = useIsDark();
  const wrapRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapRef>(null);
  const pointerType = useRef("mouse");
  const closeTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const show = () => {
    clearTimeout(closeTimer.current);
    const wrap = wrapRef.current;
    const panel = wrap?.closest("[data-viewer-details]");
    if (wrap && panel && !open) {
      const spot = wrap.getBoundingClientRect();
      const box = panel.getBoundingClientRect();
      const above = spot.top - box.top;
      setBelow(above < ROOM && box.bottom - spot.bottom > above);
    }
    setMade(true);
    setOpen(true);
  };
  // A short delay, so crossing the gap to the map doesn't close it.
  const hideSoon = () => {
    closeTimer.current = setTimeout(() => setOpen(false), 150);
  };
  useEffect(() => () => clearTimeout(closeTimer.current), []);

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
  const label = place?.trim() || coordinates;
  if (!token) return <span className={place ? "break-words" : "tabular-nums"}>{label}</span>;

  return (
    <div
      ref={wrapRef}
      className="relative inline-block"
      onPointerEnter={(e) => e.pointerType === "mouse" && show()}
      onPointerLeave={(e) => e.pointerType === "mouse" && hideSoon()}
      onBlur={(e) => {
        if (!wrapRef.current?.contains(e.relatedTarget as Node)) setOpen(false);
      }}
    >
      <button
        type="button"
        aria-expanded={open}
        aria-label={`${label}, show on a map`}
        onPointerDown={(e) => {
          pointerType.current = e.pointerType;
        }}
        onClick={() => {
          if (pointerType.current === "mouse") return;
          if (open) setOpen(false);
          else show();
        }}
        onFocus={(e) => e.currentTarget.matches(":focus-visible") && show()}
        className={cn(
          "inline-flex items-baseline gap-1 text-right font-medium text-foreground underline decoration-dotted decoration-foreground/40 underline-offset-4 cursor-help",
          place ? "break-words [overflow-wrap:anywhere]" : "tabular-nums",
        )}
      >
        <MapPin size={11} className="shrink-0 self-center" aria-hidden /> {label}
      </button>
      {made && (
        // The padding bridges the gap to the coordinates, so the pointer can move onto the map.
        <div
          role="group"
          aria-label={`Map of where ${image.title || "this photo"} was taken`}
          className={cn(
            "absolute right-0 z-20 transition-[opacity,translate,visibility] duration-300 ease-out motion-reduce:transition-none",
            below ? "top-full pt-2" : "bottom-full pb-2",
            open ? "opacity-100" : cn("invisible opacity-0", below ? "-translate-y-1" : "translate-y-1"),
          )}
        >
          <div className="relative overflow-hidden rounded-xl border border-border bg-muted shadow-2xl" style={{ width: WIDTH, height: HEIGHT }}>
            <Map
              ref={mapRef}
              initialViewState={{ longitude: location.lng, latitude: location.lat, zoom: ZOOM }}
              reuseMaps
              mapStyle={mapStyle(view, isDark)}
              styleDiffing={false}
              mapboxAccessToken={token}
              projection="mercator"
              renderWorldCopies={false}
              style={{ width: "100%", height: "100%" }}
              onStyleData={() => {
                const map = mapRef.current?.getMap();
                if (map) applyMapLook(map, isDark);
              }}
              onLoad={(e) => {
                // A reused map may come from the globe, which turns keyboard rotation off.
                e.target.keyboard.enableRotation();
                applyMapLook(e.target, isDark);
              }}
            >
              <Marker longitude={location.lng} latitude={location.lat} anchor="center">
                <span className="block size-10 overflow-hidden rounded-lg border-2 border-white bg-muted shadow-md">
                  {/* eslint-disable-next-line @next/next/no-img-element -- resized by Cloudflare, see lib/images.ts */}
                  <img src={previewSrc(image, 120, 120)} alt="" className="h-full w-full object-cover" />
                </span>
              </Marker>
            </Map>
            <MapViewSwitch view={view} onChange={setView} className="absolute top-2 right-2" />
          </div>
        </div>
      )}
    </div>
  );
}
