"use client";

import { useCallback, useMemo, useState, useRef, useEffect, type CSSProperties } from 'react';
import Map, { Marker, type MapRef, type ViewStateChangeEvent } from 'react-map-gl/mapbox';
import type { Map as MapboxMap } from 'mapbox-gl';
import 'mapbox-gl/dist/mapbox-gl.css';
import type { BBox } from 'geojson';
import type { PointFeature } from 'supercluster';
import { ImageData } from '@/types';
import useSupercluster from 'use-supercluster';
import { useRouter } from 'next/navigation';
import { previewSrc } from '@/lib/images';
import { useIsDark } from '@/lib/use-theme';
import { useIsClient } from '@/lib/use-is-client';

const WORLD_BOUNDS: BBox = [-180, -85, 180, 85];
/** How far fitting the photos may zoom in, so one photo still shows its surroundings. */
const FIT_MAX_ZOOM = 5;

type PinProperties = { cluster: false; image: ImageData };

/** Hide labels, roads, POIs and regional borders; draw country borders in black (white when dark). */
function applyMapStyling(map: MapboxMap, dark: boolean): boolean {
  let layers;
  try {
    layers = map.getStyle()?.layers;
  } catch {
    return false; // style not parsed yet
  }
  if (!layers?.length) return false;

  layers.forEach((l) => {
    const isClutter = l.id.includes('label') || l.id.includes('road') || l.id.includes('poi');
    const isDistrict = l.id.includes('admin-1') || l.id.includes('admin-2') || l.id.includes('province');
    if (isClutter || isDistrict) map.setLayoutProperty(l.id, 'visibility', 'none');
    if (l.id.includes('admin-0') && l.type === 'line') {
      map.setPaintProperty(l.id, 'line-color', dark ? '#ffffff' : '#000000');
      map.setPaintProperty(l.id, 'line-opacity', dark ? 0.3 : 0.4);
      map.setPaintProperty(l.id, 'line-width', 0.6);
    }
  });
  return true;
}

export const GlobeMap = ({ images }: { images: ImageData[] }) => {
  const mapRef = useRef<MapRef>(null);
  const styledRef = useRef(false);
  const router = useRouter();
  const [viewState, setViewState] = useState({
    longitude: 0,
    latitude: 22,
    zoom: 1.0
  });
  const [bounds, setBounds] = useState<BBox>(WORLD_BOUNDS);
  const [isMobile, setIsMobile] = useState(false);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  // Pins show once the map has loaded and been fitted, so a click on one is
  // never undone by the map jumping to its fitted view.
  const [ready, setReady] = useState(false);
  const isDark = useIsDark();
  const darkRef = useRef(isDark);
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

  // Apply the custom look as soon as the style is parsed (before the first
  // frame is drawn), so the default labels never flash on screen.
  const styleOnce = useCallback((map: MapboxMap) => {
    if (styledRef.current) return;
    styledRef.current = applyMapStyling(map, darkRef.current);
  }, []);

  // A theme switch fully reloads the map style (styleDiffing off), and the
  // custom look is applied again as soon as the new style is parsed.
  useEffect(() => {
    darkRef.current = isDark;
    styledRef.current = false;
  }, [isDark]);

  // The map opens fitted to every photo that has a location.
  const fitToPhotos = useCallback((map: MapboxMap) => {
    if (points.length === 0) return;
    let [west, south, east, north] = [180, 90, -180, -90];
    for (const { geometry: { coordinates: [lng, lat] } } of points) {
      west = Math.min(west, lng);
      east = Math.max(east, lng);
      south = Math.min(south, lat);
      north = Math.max(north, lat);
    }
    const small = map.getContainer().clientWidth < 640;
    map.fitBounds([[west, south], [east, north]], {
      padding: small ? 48 : 96,
      maxZoom: FIT_MAX_ZOOM,
      duration: 0,
    });
  }, [points]);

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
        mapStyle={isDark ? "mapbox://styles/mapbox/dark-v11" : "mapbox://styles/mapbox/light-v11"}
        mapboxAccessToken={process.env.NEXT_PUBLIC_MAPBOX_TOKEN}
        renderWorldCopies={false}
        maxBounds={[-180, -85, 180, 85]}
        style={{ width: '100%', height: '100%' }}
        projection={isMobile ? "globe" : "mercator"}
        ref={mapRef}
        collectResourceTiming={false}
        onStyleData={() => {
          const map = mapRef.current?.getMap();
          if (map) styleOnce(map);
        }}
        onLoad={(e) => {
          styleOnce(e.target);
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
                  onClick={() => {
                    const zoom = Math.min(supercluster?.getClusterExpansionZoom(clusterId) ?? 20, 20);
                    mapRef.current?.flyTo({ center: [lng, lat], zoom });
                  }}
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
          const focused = hoveredId === img.id;
          return (
            <Marker key={img.id} longitude={lng} latitude={lat} anchor="center" style={{ zIndex: focused ? 10 : 1 }}>
              <button
                type="button"
                aria-label={`Open ${img.title}`}
                data-focused={focused || undefined}
                className="cursor-pointer group flex flex-col items-center rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
                onClick={() => router.push(`${href}?photo=${encodeURIComponent(img.id)}`)}
                onMouseEnter={() => {
                  setHoveredId(img.id);
                  router.prefetch(href);
                }}
                onMouseLeave={() => setHoveredId((id) => (id === img.id ? null : id))}
                onFocus={() => setHoveredId(img.id)}
                onBlur={() => setHoveredId((id) => (id === img.id ? null : id))}
              >
                {/* Grows by changing its real size (not a CSS zoom), so the
                    photo is redrawn sharp at every step instead of a blurry
                    enlargement that only sharpens when the animation ends. */}
                <div
                  style={{ "--pin": `${pinDimension}px` } as CSSProperties}
                  className="relative flex items-center justify-center w-(--pin) h-(--pin) group-hover:w-[calc(var(--pin)*2.4)] group-hover:h-[calc(var(--pin)*2.4)] group-data-focused:w-[calc(var(--pin)*2.4)] group-data-focused:h-[calc(var(--pin)*2.4)] transition-[width,height,box-shadow] duration-300 ease-out rounded-lg border-2 border-white shadow-md group-hover:shadow-2xl group-data-focused:shadow-2xl overflow-hidden bg-muted"
                >
                  <div className="relative w-full h-full">
                    {/* eslint-disable-next-line @next/next/no-img-element -- resized by Cloudflare, see lib/images.ts */}
                    <img
                      src={previewSrc(img, 400, 400)}
                      alt=""
                      draggable={false}
                      className="w-full h-full object-cover"
                      decoding="async"
                    />
                  </div>
                </div>
              </button>
            </Marker>
          );
        })}
      </Map>}
    </div>
  );
};
