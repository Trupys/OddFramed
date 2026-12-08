"use client";

import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X, MapPin, Check } from "lucide-react";
import Map, { type MapRef } from 'react-map-gl/mapbox';
import 'mapbox-gl/dist/mapbox-gl.css';
import { useIsClient } from "@/lib/use-is-client";
import { useIsDark } from '@/lib/use-theme';
import { applyMapLook, mapStyle, type MapView } from "@/lib/map-style";
import { MapViewSwitch } from "@/components/map/MapViewToggle";

const hasValue = (n?: number): n is number => typeof n === "number" && Number.isFinite(n);

type MapPickerModalProps = {
  isOpen: boolean;
  initialLat?: number;
  initialLng?: number;
  /** The photo being placed, shown at the top so it's clear which one it is. */
  photo: { src: string; title: string };
  /** When placing several photos one after another: which one this is, and skipping it. */
  step?: { index: number; total: number; onSkip: () => void };
  onClose: () => void;
  onSelectLocation: (lat: number, lng: number) => void;
};

export function MapPickerModal({
  isOpen,
  initialLat,
  initialLng,
  photo,
  step,
  onClose,
  onSelectLocation,
}: MapPickerModalProps) {
  const mounted = useIsClient();
  const mapRef = useRef<MapRef>(null);
  const [view, setView] = useState<MapView>('map');
  const isDark = useIsDark();
  const hasInitial = hasValue(initialLat) && hasValue(initialLng);
  const [viewState, setViewState] = useState({
    longitude: hasInitial ? initialLng! : 0,
    latitude: hasInitial ? initialLat! : 20,
    zoom: hasInitial ? 12 : 2,
  });

  // Re-center when the picker opens or gets new coordinates; between photos of
  // a series it keeps the zoom the person chose. centeredFor is null while
  // closed, otherwise the coordinates it last centered on ("" for none).
  const [centeredFor, setCenteredFor] = useState<string | null>(null);
  const initialKey = hasInitial ? `${initialLat},${initialLng}` : "";
  if (!isOpen && centeredFor !== null) {
    setCenteredFor(null);
  }
  if (isOpen && initialKey !== centeredFor) {
    const opening = centeredFor === null;
    setCenteredFor(initialKey);
    if (hasInitial) {
      setViewState((current) => ({ latitude: initialLat!, longitude: initialLng!, zoom: opening ? 12 : current.zoom }));
    }
  }

  if (!isOpen || !mounted) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/70 backdrop-blur-md animate-fade-in"
      onClick={(e) => {
        e.stopPropagation();
        onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Location of ${photo.title || "this photo"}`}
        className="relative w-full max-w-3xl h-[70vh] animate-pop-in bg-card border border-border rounded-2xl overflow-hidden shadow-2xl flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Which photo this is */}
        <div className="p-3 sm:p-4 border-b border-border flex items-center justify-between gap-3 bg-muted/20">
          <div className="flex items-center gap-3 min-w-0">
            {/* eslint-disable-next-line @next/next/no-img-element -- the photo's own small preview */}
            <img src={photo.src} alt="" className="size-10 shrink-0 rounded-md object-cover border border-border bg-muted" />
            <div className="min-w-0">
              <h3 className="font-bold text-sm uppercase tracking-wider">Where was this taken?</h3>
              <p className="text-xs text-muted-foreground truncate">
                {photo.title || "Untitled photo"}
                {step && step.total > 1 && ` · Photo ${step.index + 1} of ${step.total}`}
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close"
            onClick={(e) => {
              e.stopPropagation();
              onClose();
            }}
            className="p-1 rounded-full text-muted-foreground hover:text-foreground transition-colors"
          >
            <X size={20} />
          </button>
        </div>

        {/* Map Viewport */}
        <div className="relative flex-1 w-full bg-muted/20" onClick={(e) => e.stopPropagation()}>
          <MapViewSwitch view={view} onChange={setView} className="absolute top-3 right-3 z-30" />

          <Map
            ref={mapRef}
            {...viewState}
            onMove={evt => setViewState(evt.viewState)}
            reuseMaps
            mapStyle={mapStyle(view, isDark)}
            styleDiffing={false}
            mapboxAccessToken={process.env.NEXT_PUBLIC_MAPBOX_TOKEN}
            renderWorldCopies={false}
            projection="mercator"
            onStyleData={() => {
              const map = mapRef.current?.getMap();
              if (map) applyMapLook(map, isDark);
            }}
            onLoad={(e) => {
              // A reused map may come from the globe, which turns keyboard rotation off.
              e.target.keyboard.enableRotation();
              applyMapLook(e.target, isDark);
            }}
          />

          {/* Center Target Marker Pin */}
          <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-[100%] pointer-events-none z-20 pb-0.5 text-destructive drop-shadow-lg">
            <MapPin size={34} fill="currentColor" stroke="white" strokeWidth={1.5} />
          </div>

          {/* Coordinates Overlay */}
          <div className="absolute top-3 left-3 z-20 bg-background/90 backdrop-blur-md px-3 py-1.5 rounded-lg border border-border text-xs font-mono font-semibold shadow-md">
            Lat: {viewState.latitude.toFixed(4)}, Lng: {viewState.longitude.toFixed(4)}
          </div>
        </div>

        {/* Footer Actions */}
        <div className="p-3 sm:p-4 border-t border-border flex items-center justify-end gap-2 bg-muted/10">
          <p className="mr-auto text-[11px] text-muted-foreground hidden sm:block">Move the map until the pin is on the spot.</p>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              if (step) step.onSkip();
              else onClose();
            }}
            className="px-4 py-2 text-xs font-semibold border border-border rounded-lg text-foreground/75 hover:text-foreground hover:border-foreground/50 transition-colors"
          >
            {step ? "Skip" : "Cancel"}
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onSelectLocation(viewState.latitude, viewState.longitude);
              if (!step) onClose();
            }}
            className="px-5 py-2 text-xs font-semibold bg-foreground text-background rounded-lg hover:opacity-90 transition-opacity flex items-center gap-1.5 shadow-sm"
          >
            <Check size={14} /> Apply Location
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
