"use client";

import { useState } from "react";
import { Map as MapIcon, RotateCcw, Satellite } from "lucide-react";
import { cn } from "@/lib/utils";
import type { MapView } from "@/lib/map-style";

const VIEWS: MapView[] = ["map", "satellite"];

/** MAP | SATELLITE, on the small maps for a photo's location. */
export function MapViewSwitch({ view, onChange, className }: { view: MapView; onChange: (view: MapView) => void; className?: string }) {
  return (
    <div role="group" aria-label="Map type" className={cn("z-10 flex rounded-md border border-border bg-background/90 p-0.5 shadow-sm backdrop-blur-md", className)}>
      {VIEWS.map((v) => (
        <button
          key={v}
          type="button"
          aria-pressed={view === v}
          onClick={(e) => {
            e.stopPropagation();
            onChange(v);
          }}
          className={cn(
            "rounded px-2 py-1 text-[10px] font-bold uppercase transition-colors",
            view === v ? "bg-foreground text-background" : "text-muted-foreground hover:text-foreground",
          )}
        >
          {v}
        </button>
      ))}
    </div>
  );
}

/** The look of the controls on a map's corners. */
export const MAP_CONTROL =
  "inline-flex items-center rounded-full border border-border bg-card/90 text-foreground/75 shadow-md backdrop-blur-md transition-colors hover:text-foreground hover:border-foreground/50";
/** The round buttons on a map's corner. */
const ROUND_BUTTON = `${MAP_CONTROL} size-9 justify-center`;

/** A round button that switches a map between the map and satellite photos. */
export function SatelliteButton({ view, onChange, className }: { view: MapView; onChange: (view: MapView) => void; className?: string }) {
  const satellite = view === "satellite";
  return (
    <button
      type="button"
      aria-pressed={satellite}
      aria-label="Satellite view"
      title={satellite ? "Show the map" : "Show satellite photos"}
      onClick={() => onChange(satellite ? "map" : "satellite")}
      className={cn(ROUND_BUTTON, className)}
    >
      {satellite ? <MapIcon size={16} aria-hidden /> : <Satellite size={16} aria-hidden />}
    </button>
  );
}

/** A round button, like the satellite one, that takes the map back to where it started. */
export function ResetViewButton({ onClick, className }: { onClick: () => void; className?: string }) {
  return (
    <button type="button" aria-label="Reset the map" title="Back to all your photos" onClick={onClick} className={cn(ROUND_BUTTON, className)}>
      <RotateCcw size={16} aria-hidden />
    </button>
  );
}

const SAVED_VIEW = "oddframed-map-view";

function savedView(): MapView {
  try {
    return localStorage.getItem(SAVED_VIEW) === "satellite" ? "satellite" : "map";
  } catch {
    return "map"; // on the server, or storage switched off
  }
}

/**
 * The main map's view, remembered on this device. Whatever shows the view
 * must render only in the browser, as the server can't know it.
 */
export function useSavedMapView(): [MapView, (view: MapView) => void] {
  const [view, setView] = useState<MapView>(savedView);
  const choose = (next: MapView) => {
    setView(next);
    try {
      localStorage.setItem(SAVED_VIEW, next);
    } catch {
      // private browsing: just don't remember it
    }
  };
  return [view, choose];
}
