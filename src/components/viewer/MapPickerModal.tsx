"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import { X, MapPin, Check } from "lucide-react";
import Map from 'react-map-gl/mapbox';
import 'mapbox-gl/dist/mapbox-gl.css';
import { useIsClient } from "@/lib/use-is-client";
import { useIsDark } from '@/lib/use-theme';

const hasValue = (n?: number): n is number => typeof n === "number" && Number.isFinite(n);

type MapPickerModalProps = {
  isOpen: boolean;
  initialLat?: number;
  initialLng?: number;
  onClose: () => void;
  onSelectLocation: (lat: number, lng: number) => void;
};

export function MapPickerModal({
  isOpen,
  initialLat,
  initialLng,
  onClose,
  onSelectLocation,
}: MapPickerModalProps) {
  const mounted = useIsClient();
  const [mapStyle, setMapStyle] = useState('mapbox://styles/mapbox/light-v11');
  const isDark = useIsDark();
  const hasInitial = hasValue(initialLat) && hasValue(initialLng);
  const [viewState, setViewState] = useState({
    longitude: hasInitial ? initialLng! : 0,
    latitude: hasInitial ? initialLat! : 20,
    zoom: hasInitial ? 12 : 2,
  });

  // Re-center when the picker is opened for different coordinates.
  const [centeredFor, setCenteredFor] = useState<string | null>(null);
  const initialKey = isOpen && hasInitial ? `${initialLat},${initialLng}` : null;
  if (!isOpen && centeredFor !== null) {
    setCenteredFor(null);
  }
  if (initialKey && initialKey !== centeredFor) {
    setCenteredFor(initialKey);
    setViewState({ latitude: initialLat!, longitude: initialLng!, zoom: 12 });
  }

  if (!isOpen || !mounted) return null;

  return createPortal(
    <div 
      className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/70 backdrop-blur-md animate-in fade-in"
      onClick={(e) => {
        e.stopPropagation();
        onClose();
      }}
    >
      <div 
        className="relative w-full max-w-3xl h-[70vh] bg-card border border-border rounded-2xl overflow-hidden shadow-2xl flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="p-4 border-b border-border flex items-center justify-between bg-muted/20">
          <div className="flex items-center gap-2">
            <MapPin size={18} className="text-foreground" />
            <h3 className="font-bold text-sm uppercase tracking-wider">Pick Photo Location</h3>
          </div>
          <button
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
          {/* Map / Satellite toggle */}
          <div className="absolute top-3 right-3 z-30 flex bg-background/90 backdrop-blur-md rounded-md p-1 border border-border shadow-md">
            <button
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setMapStyle('mapbox://styles/mapbox/light-v11');
              }}
              className={`px-2.5 py-1 text-[10px] font-extrabold rounded transition-colors ${mapStyle.includes('light') ? 'bg-foreground text-background' : 'text-muted-foreground hover:text-foreground'}`}
            >
              MAP
            </button>
            <button
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setMapStyle('mapbox://styles/mapbox/satellite-v9');
              }}
              className={`px-2.5 py-1 text-[10px] font-extrabold rounded transition-colors ${mapStyle.includes('satellite') ? 'bg-foreground text-background' : 'text-muted-foreground hover:text-foreground'}`}
            >
              SATELLITE
            </button>
          </div>

          <Map
            {...viewState}
            onMove={evt => setViewState(evt.viewState)}
            mapStyle={isDark && mapStyle.includes('light') ? 'mapbox://styles/mapbox/dark-v11' : mapStyle}
            mapboxAccessToken={process.env.NEXT_PUBLIC_MAPBOX_TOKEN}
            renderWorldCopies={false}
            projection="mercator"
            onLoad={(e) => {
              const map = e.target;
              map.getStyle()?.layers.forEach((l) => {
                const isClutter = l.id.includes('label') || l.id.includes('road') || l.id.includes('poi');
                if (isClutter) map.setLayoutProperty(l.id, 'visibility', 'none');
              });
            }}
          />

          {/* Center Target Marker Pin */}
          <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-[100%] pointer-events-none z-20 pb-0.5 text-destructive drop-shadow-lg">
            <MapPin size={34} fill="currentColor" stroke="white" strokeWidth={1.5} />
          </div>

          {/* Coordinates Overlay */}
          <div className="absolute bottom-3 left-3 z-20 bg-background/90 backdrop-blur-md px-3 py-1.5 rounded-lg border border-border text-xs font-mono font-semibold shadow-md">
            Lat: {viewState.latitude.toFixed(4)}, Lng: {viewState.longitude.toFixed(4)}
          </div>
        </div>

        {/* Footer Actions */}
        <div className="p-4 border-t border-border flex justify-end gap-2 bg-muted/10">
          <button
            onClick={(e) => {
              e.stopPropagation();
              onClose();
            }}
            className="px-4 py-2 text-xs font-semibold border border-border rounded-lg text-foreground/75 hover:text-foreground hover:border-foreground/50 transition-colors"
          >
            Cancel
          </button>
          <button
            onClick={(e) => {
              e.stopPropagation();
              onSelectLocation(viewState.latitude, viewState.longitude);
              onClose();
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
