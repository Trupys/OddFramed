"use client";

import { useCallback, useMemo, useState, useRef, useEffect, type CSSProperties } from 'react';
import Map, { Marker, type MapRef, type ViewStateChangeEvent } from 'react-map-gl/mapbox';
import type { LngLatBoundsLike, Map as MapboxMap } from 'mapbox-gl';
import 'mapbox-gl/dist/mapbox-gl.css';
import type { BBox } from 'geojson';
import type { PointFeature } from 'supercluster';
import { ImageData } from '@/types';
import useSupercluster from 'use-supercluster';
import { useRouter } from 'next/navigation';
import { previewSrc } from '@/lib/images';
import { useIsDark } from '@/lib/use-theme';
import { useIsClient } from '@/lib/use-is-client';
import { applyMapLook, mapStyle } from '@/lib/map-style';
import { cn } from '@/lib/utils';
import type { MapCardField } from '@/lib/settings-shared';
import { PhotoCard, cardPhoto } from '@/components/map/PhotoCard';
import { SatelliteButton, useSavedMapView } from '@/components/map/MapViewToggle';

const WORLD_BOUNDS: BBox = [-180, -85, 180, 85];
/** How far fitting the photos may zoom in, so one photo still shows its surroundings. */
const FIT_MAX_ZOOM = 5;
/** How far opening a group of photos may zoom in. */
const GROUP_MAX_ZOOM = 16;
/** Room the largest photo card needs (w-56 with every detail), to keep it inside the map. */
const CARD = { width: 224, height: 290 };

type PinProperties = { cluster: false; image: ImageData };

/** The smallest box around some [lng, lat] points. */
function boundsOf(points: { geometry: { coordinates: number[] } }[]): LngLatBoundsLike {
  let [west, south, east, north] = [180, 90, -180, -90];
  for (const { geometry: { coordinates: [lng, lat] } } of points) {
    west = Math.min(west, lng);
    east = Math.max(east, lng);
    south = Math.min(south, lat);
    north = Math.max(north, lat);
  }
  return [[west, south], [east, north]];
}

/** Space left around photos when the map fits them: a little more land than they cover. */
function fitPadding(map: MapboxMap): number {
  const { clientWidth, clientHeight } = map.getContainer();
  return Math.round(Math.min(clientWidth, clientHeight) * 0.15);
}

export const GlobeMap = ({ images, cardFields }: { images: ImageData[]; cardFields: MapCardField[] }) => {
  const mapRef = useRef<MapRef>(null);
  const router = useRouter();
  const [viewState, setViewState] = useState({
    longitude: 0,
    latitude: 22,
    zoom: 1.0
  });
  const [bounds, setBounds] = useState<BBox>(WORLD_BOUNDS);
  const [isMobile, setIsMobile] = useState(false);
  /** The pin pointed at (or focused), with where its card fits. */
  const [hover, setHover] = useState<{ id: string; below: boolean; shift: number } | null>(null);
  // Pins show once the map has loaded and been fitted, so a click on one is
  // never undone by the map jumping to its fitted view.
  const [ready, setReady] = useState(false);
  const [view, setView] = useSavedMapView();
  const isDark = useIsDark();
  // The map is created in the browser only, once the theme is known, so a dark
  // theme never starts with the light map and swaps.
  const isClient = useIsClient();

  useEffect(() => {
    const checkMobile = () => {
      setIsMobile(window.innerWidth < 768);
    };
    checkMobile();
    window.addEventListener('resize', checkMobile);
    return () => window.removeEventListener('resize', checkMobile);
  }, []);

  const points = useMemo<PointFeature<PinProperties>[]>(() =>
    images.flatMap((img) =>
      img.location
        ? [{
            type: "Feature" as const,
            properties: { cluster: false as const, image: img },
            geometry: { type: "Point" as const, coordinates: [img.location.lng, img.location.lat] }
          }]
        : []
    ),
  [images]);

  const { clusters, supercluster } = useSupercluster({
    points,
    bounds,
    zoom: Math.round(viewState.zoom),
    options: { radius: 75, maxZoom: 20 }
  });

  // Calculate dynamic pin size: grows larger as zoom level increases so you can see details when zooming in
  const pinDimension = Math.min(84, Math.max(32, Math.round(30 + (viewState.zoom - 1) * 4.5)));

  // The map opens fitted to every photo that has a location.
  const fitToPhotos = useCallback((map: MapboxMap) => {
    if (points.length === 0) return;
    map.fitBounds(boundsOf(points), { padding: fitPadding(map), maxZoom: FIT_MAX_ZOOM, duration: 0 });
  }, [points]);

  // A group's bubble zooms to just around its photos, at least far enough to split it.
  const openGroup = (clusterId: number, lng: number, lat: number) => {
    const map = mapRef.current?.getMap();
    if (!map || !supercluster) return;
    const splits = Math.min(supercluster.getClusterExpansionZoom(clusterId), GROUP_MAX_ZOOM);
    const camera = map.cameraForBounds(boundsOf(supercluster.getLeaves(clusterId, Infinity)), { padding: fitPadding(map) });
    const zoom = Math.min(Math.max(camera?.zoom ?? splits, splits), GROUP_MAX_ZOOM);
    map.flyTo({ center: camera?.center ?? [lng, lat], zoom });
  };

  // Where a pin's card fits: above it unless there's more room below, and
  // moved sideways near the map's edges.
  const showCard = (id: string, pin: HTMLElement) => {
    const spot = pin.getBoundingClientRect();
    const frame = pin.closest(".mapboxgl-map")?.getBoundingClientRect();
    if (!frame) return;
    const above = spot.top - frame.top;
    const center = spot.left + spot.width / 2;
    const half = CARD.width / 2 + 8;
    setHover({
      id,
      below: above < CARD.height + 16 && frame.bottom - spot.bottom > above,
      shift: Math.max(frame.left + half - center, Math.min(frame.right - half - center, 0)),
    });
  };
  const hideCard = (id: string) => setHover((h) => (h?.id === id ? null : h));

  const updateBounds = useCallback((map: MapboxMap) => {
    const b = map.getBounds();
    if (b) setBounds([b.getWest(), b.getSouth(), b.getEast(), b.getNorth()]);
  }, []);

  const handleMove = useCallback((evt: ViewStateChangeEvent) => {
    setViewState(evt.viewState);
    updateBounds(evt.target);
  }, [updateBounds]);

  return (
    <div className="relative w-full h-(--stage-h) bg-background overflow-hidden">
      {isClient && <Map
        {...viewState}
        styleDiffing={false}
        onMove={handleMove}
        mapStyle={mapStyle(view, isDark)}
        mapboxAccessToken={process.env.NEXT_PUBLIC_MAPBOX_TOKEN}
        renderWorldCopies={false}
        // The flat map stops at its edges; the globe spins freely.
        maxBounds={isMobile ? undefined : [-180, -85, 180, 85]}
        style={{ width: '100%', height: '100%' }}
        projection={isMobile ? "globe" : "mercator"}
        ref={mapRef}
        collectResourceTiming={false}
        // As soon as a style is parsed (before its first frame), so the
        // default labels never flash on screen.
        onStyleData={() => {
          const map = mapRef.current?.getMap();
          if (map) applyMapLook(map, isDark);
        }}
        onLoad={(e) => {
          applyMapLook(e.target, isDark);
          fitToPhotos(e.target);
          updateBounds(e.target);
          setReady(true);
        }}
      >
        {ready && clusters.map((cluster) => {
          const [lng, lat] = cluster.geometry.coordinates;
          const props = cluster.properties;

          if (props.cluster) {
            const clusterId = props.cluster_id;
            return (
              <Marker key={`cluster-${clusterId}`} longitude={lng} latitude={lat} anchor="center">
                <button
                  type="button"
                  aria-label={`${props.point_count} photos here, zoom in`}
                  className="cursor-pointer group flex flex-col items-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
                  onClick={() => openGroup(clusterId, lng, lat)}
                >
                  <div
                    style={{ width: '32px', height: '32px' }}
                    className="relative flex items-center justify-center transition-all duration-300 ease-out z-10 group-hover:z-50 group-hover:scale-125 rounded-full bg-card border border-foreground shadow-md"
                  >
                    <span className="text-xs font-black text-foreground">{props.point_count}</span>
                  </div>
                </button>
              </Marker>
            );
          }

          const img = props.image;
          const href = `/collections/${encodeURIComponent(img.collectionSlug)}`;
          const card = hover?.id === img.id ? hover : null;
          return (
            <Marker key={img.id} longitude={lng} latitude={lat} anchor="center" style={{ zIndex: card ? 10 : 1 }}>
              <button
                type="button"
                aria-label={`Open ${img.title}`}
                className="relative cursor-pointer group flex flex-col items-center rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
                onClick={() => router.push(`${href}?photo=${encodeURIComponent(img.id)}`)}
                onMouseEnter={(e) => {
                  showCard(img.id, e.currentTarget);
                  router.prefetch(href);
                }}
                onMouseLeave={() => hideCard(img.id)}
                onFocus={(e) => showCard(img.id, e.currentTarget)}
                onBlur={() => hideCard(img.id)}
              >
                <span
                  style={{ "--pin": `${pinDimension}px` } as CSSProperties}
                  className="block w-(--pin) h-(--pin) rounded-lg border-2 border-white shadow-md group-hover:shadow-xl transition-shadow overflow-hidden bg-muted"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element -- resized by Cloudflare, see lib/images.ts */}
                  <img
                    src={previewSrc(img, 400, 400)}
                    alt=""
                    draggable={false}
                    className="w-full h-full object-cover"
                    decoding="async"
                  />
                </span>
                {card && (
                  <span
                    className={cn(
                      "absolute left-1/2 pointer-events-none animate-in fade-in zoom-in-95 duration-150",
                      card.below ? "top-full mt-2 origin-top" : "bottom-full mb-2 origin-bottom",
                    )}
                    style={{ translate: `calc(-50% + ${card.shift}px) 0` }}
                  >
                    <PhotoCard photo={cardPhoto(img)} fields={cardFields} />
                  </span>
                )}
              </button>
            </Marker>
          );
        })}
      </Map>}
      {isClient && <SatelliteButton view={view} onChange={setView} className="absolute top-3 right-3 z-10" />}
    </div>
  );
};
