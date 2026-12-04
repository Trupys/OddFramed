"use client";

import { useCallback, useMemo, useState, useRef, useEffect, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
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
import { MAP_PIN_SIZES, type MapCardField, type MapPinSize } from '@/lib/settings-shared';
import { PhotoCard, cardPhoto } from '@/components/map/PhotoCard';
import { ResetViewButton, SatelliteButton, useSavedMapView } from '@/components/map/MapViewToggle';

const WORLD_BOUNDS: BBox = [-180, -85, 180, 85];
/** Where the map starts when no photo has a location yet. */
const WORLD_VIEW = { longitude: 0, latitude: 22, zoom: 1.0 };
/** How far fitting the photos may zoom in, so one photo still shows its surroundings. */
const FIT_MAX_ZOOM = 5;
/** The same on a collection's small map, where the photos are usually closer together. */
const COMPACT_FIT_MAX_ZOOM = 9;
/** How far opening a group of photos may zoom in. */
const GROUP_MAX_ZOOM = 16;
/** Space around photos, as a share of the map's smaller side: when the map opens, and when a group opens. */
const FIT_SPACE = 0.15;
const GROUP_SPACE = 0.22;
/** Room the largest photo card needs (w-56 with every detail, w-44 on phones). */
const CARD = { width: 224, phoneWidth: 176, height: 290 };

const cardWidth = () => (window.innerWidth < 640 ? CARD.phoneWidth : CARD.width);

type PinProperties = { cluster: false; image: ImageData };

/**
 * The photo pointed at, tapped or focused, and where its card goes. `touch`:
 * shown by a tap, so tapping the card opens the photo. `at`: on a small map,
 * the card's place on the screen (it may reach outside the map).
 */
type Hover = { id: string; touch: boolean; below: boolean; shift: number; at?: { left: number; y: number } };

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

/** Space left around photos when the map fits them: a little more land than they cover, and room for the photos themselves. */
function fitPadding(map: MapboxMap, share: number, least: number): number {
  const { clientWidth, clientHeight } = map.getContainer();
  return Math.round(Math.max(Math.min(clientWidth, clientHeight) * share, least));
}

type GlobeMapProps = {
  images: ImageData[];
  cardFields: MapCardField[];
  pinSize: MapPinSize;
  /** A small, flat map inside a page (one collection's photos). */
  compact?: boolean;
  /** What opening a photo does; by default its collection's page opens showing it. */
  onOpen?: (image: ImageData) => void;
};

export const GlobeMap = ({ images, cardFields, pinSize, compact = false, onOpen }: GlobeMapProps) => {
  const mapRef = useRef<MapRef>(null);
  const router = useRouter();
  const [viewState, setViewState] = useState(WORLD_VIEW);
  const [bounds, setBounds] = useState<BBox>(WORLD_BOUNDS);
  const [isMobile, setIsMobile] = useState(false);
  const [hover, setHover] = useState<Hover | null>(null);
  /** Where and with what ("mouse", "touch" or "pen") a photo was last pressed. */
  const press = useRef({ x: 0, y: 0, type: "mouse" });
  // Pins show once the map has loaded and been fitted, so a click on one is
  // never undone by the map jumping to its fitted view.
  const [ready, setReady] = useState(false);
  const [view, setView] = useSavedMapView();
  const isDark = useIsDark();
  // The map is created in the browser only, once the theme is known, so a dark
  // theme never starts with the light map and swaps.
  const isClient = useIsClient();
  // Phones get a globe that spins freely; desktops and small maps a flat map that stops at its edges.
  const globe = isMobile && !compact;

  useEffect(() => {
    const checkMobile = () => {
      setIsMobile(window.innerWidth < 768);
    };
    checkMobile();
    window.addEventListener('resize', checkMobile);
    return () => window.removeEventListener('resize', checkMobile);
  }, []);

  // A small map's card sits on the page: scrolling, or pressing anywhere but
  // a photo or the card, puts it away.
  useEffect(() => {
    if (!compact || !hover) return;
    const away = () => setHover(null);
    const pressAway = (event: PointerEvent) => {
      if (!(event.target as Element | null)?.closest?.(".mapboxgl-marker, [data-map-card]")) setHover(null);
    };
    window.addEventListener('scroll', away, { passive: true, capture: true });
    document.addEventListener('pointerdown', pressAway);
    return () => {
      window.removeEventListener('scroll', away, { capture: true });
      document.removeEventListener('pointerdown', pressAway);
    };
  }, [compact, hover]);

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

  // Photos grow as the map zooms in, times the size chosen in Settings.
  const sizeScale = MAP_PIN_SIZES.find((size) => size.id === pinSize)?.scale ?? 1;
  const pinSizeAt = (zoom: number) => sizeScale * Math.min(compact ? 56 : 84, Math.max(32, 30 + (zoom - 1) * 4.5));
  const pinDimension = Math.round(pinSizeAt(viewState.zoom));

  // Photos group only where they would overlap: closer together on screen
  // than one photo is wide. Groups are worked out per whole zoom level, so
  // the distance is scaled to the zoom in between (in quarter steps, so the
  // groups aren't redone on every frame of a zoom).
  const steppedZoom = Math.round(viewState.zoom * 4) / 4;
  const groupZoom = Math.floor(steppedZoom);
  const groupRadius = Math.round(pinSizeAt(steppedZoom) * 2 ** (groupZoom - steppedZoom));
  const { clusters, supercluster } = useSupercluster({
    points,
    bounds,
    zoom: groupZoom,
    options: { radius: groupRadius, maxZoom: 20 }
  });
  // Fitting keeps the photos clear of the edges: half the largest photo, and some space.
  const edge = Math.round((compact ? 28 : 42) * sizeScale) + 16;

  // The map opens fitted to every photo that has a location (never smaller
  // than the whole world). jumpTo, because an instant fitBounds doesn't stick
  // on a map whose view is kept in React state.
  const photosView = useCallback((map: MapboxMap) => {
    const world = { center: [WORLD_VIEW.longitude, WORLD_VIEW.latitude] as [number, number], zoom: WORLD_VIEW.zoom };
    if (points.length === 0) return world;
    const camera = map.cameraForBounds(boundsOf(points), { padding: fitPadding(map, FIT_SPACE, edge) });
    if (!camera?.center) return world;
    const maxZoom = compact ? COMPACT_FIT_MAX_ZOOM : FIT_MAX_ZOOM;
    return { center: camera.center, zoom: Math.max(1, Math.min(camera.zoom ?? 1, maxZoom)) };
  }, [points, compact, edge]);
  const fitToPhotos = useCallback((map: MapboxMap) => {
    if (points.length > 0) map.jumpTo(photosView(map));
  }, [points, photosView]);

  // Back to the view the map opened with (the phone's reset button), upright.
  const resetView = () => {
    const map = mapRef.current?.getMap();
    if (!map) return;
    setHover(null);
    map.flyTo({ ...photosView(map), bearing: 0, pitch: 0, essential: true });
  };

  // A group's bubble zooms to just around its photos, at least far enough to split it.
  const openGroup = (clusterId: number, lng: number, lat: number) => {
    const map = mapRef.current?.getMap();
    if (!map || !supercluster) return;
    setHover(null);
    const splits = Math.min(supercluster.getClusterExpansionZoom(clusterId), GROUP_MAX_ZOOM);
    const camera = map.cameraForBounds(boundsOf(supercluster.getLeaves(clusterId, Infinity)), { padding: fitPadding(map, GROUP_SPACE, edge) });
    const zoom = Math.min(Math.max(camera?.zoom ?? splits, splits), GROUP_MAX_ZOOM);
    map.flyTo({ center: camera?.center ?? [lng, lat], zoom });
  };

  const openPhoto = (img: ImageData) => {
    setHover(null);
    if (onOpen) onOpen(img);
    else router.push(`/collections/${encodeURIComponent(img.collectionSlug)}?photo=${encodeURIComponent(img.id)}`);
  };

  // Where a photo's card fits: above it unless there's more room below, and
  // moved sideways near the edges. The big map keeps it inside the map; a
  // small map's card may reach outside it, onto the page.
  const showCard = (id: string, pin: HTMLElement, touch: boolean) => {
    const spot = pin.getBoundingClientRect();
    const center = spot.left + spot.width / 2;
    const width = cardWidth();
    if (compact) {
      const below = spot.top < CARD.height + 16 && window.innerHeight - spot.bottom > spot.top;
      const left = Math.min(Math.max(center - width / 2, 8), window.innerWidth - width - 8);
      setHover({ id, touch, below, shift: 0, at: { left, y: below ? spot.bottom + 8 : window.innerHeight - spot.top + 8 } });
      return;
    }
    const frame = pin.closest(".mapboxgl-map")?.getBoundingClientRect();
    if (!frame) return;
    const above = spot.top - frame.top;
    const half = width / 2 + 8;
    setHover({
      id,
      touch,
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

  // The area in view once the fitted view is on the map (the map only takes
  // it from React state after this render), so the right photos show.
  useEffect(() => {
    const map = mapRef.current?.getMap();
    if (ready && map) updateBounds(map);
  }, [ready, updateBounds]);

  const pageCard = compact && hover?.at ? points.find((p) => p.properties.image.id === hover.id)?.properties.image : undefined;

  return (
    <div className={cn("relative w-full overflow-hidden", compact ? "h-full" : "h-(--stage-h) bg-background")}>
      {isClient && <Map
        {...viewState}
        styleDiffing={false}
        onMove={handleMove}
        onResize={(e) => updateBounds(e.target)}
        // A small map's card is on the page, not on the map: moving the map puts it away.
        onMoveStart={() => compact && setHover(null)}
        // Tapping the map itself (not a photo) puts the card away.
        onClick={(e) => {
          if (!(e.originalEvent.target as Element | null)?.closest?.(".mapboxgl-marker")) setHover(null);
        }}
        // A small map inside a page lets the page scroll past it: it moves
        // with two fingers on phones and zooms with Ctrl/⌘ + scroll.
        cooperativeGestures={compact}
        mapStyle={mapStyle(view, isDark)}
        mapboxAccessToken={process.env.NEXT_PUBLIC_MAPBOX_TOKEN}
        renderWorldCopies={false}
        maxBounds={globe ? undefined : [-180, -85, 180, 85]}
        style={{ width: '100%', height: '100%' }}
        projection={globe ? "globe" : "mercator"}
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
                    className="relative flex items-center justify-center transition-transform duration-300 ease-out z-10 group-hover:z-50 group-hover:scale-125 rounded-full bg-card border border-foreground shadow-md"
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
                onPointerDown={(e) => {
                  press.current = { x: e.clientX, y: e.clientY, type: e.pointerType };
                }}
                // On touch screens the first tap shows the card (as pointing at
                // the photo does with a mouse); the next one opens it. Done here,
                // not on click: a quick second tap is taken by the map's
                // double-tap zoom and never becomes a click.
                onPointerUp={(e) => {
                  if (e.pointerType === "mouse") return;
                  if (Math.hypot(e.clientX - press.current.x, e.clientY - press.current.y) > 10) return; // moved the map instead
                  if (hover?.id === img.id) return openPhoto(img);
                  showCard(img.id, e.currentTarget, true);
                  if (!onOpen) router.prefetch(href);
                }}
                // A mouse click or the keyboard (detail 0) opens the photo at once.
                onClick={(e) => {
                  if (e.detail === 0 || press.current.type === "mouse") openPhoto(img);
                }}
                onPointerEnter={(e) => {
                  if (e.pointerType !== "mouse") return;
                  showCard(img.id, e.currentTarget, false);
                  if (!onOpen) router.prefetch(href);
                }}
                onPointerLeave={(e) => {
                  if (e.pointerType === "mouse") hideCard(img.id);
                }}
                onFocus={(e) => {
                  if (e.currentTarget.matches(":focus-visible")) showCard(img.id, e.currentTarget, false);
                }}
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
                {card && !card.at && (
                  // Inside the photo's button: after a tap, tapping the card opens the photo.
                  <span
                    className={cn(
                      "absolute left-1/2 animate-pop-in",
                      !card.touch && "pointer-events-none",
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
      {/* Phones: zoomed far in, pinching back out takes a while. */}
      {isClient && globe && <ResetViewButton onClick={resetView} className="absolute top-3 right-14 z-10" />}
      {pageCard && hover?.at && createPortal(
        <button
          type="button"
          data-map-card
          tabIndex={-1}
          aria-label={`Open ${pageCard.title}`}
          onClick={() => openPhoto(pageCard)}
          className={cn(
            "fixed z-50 animate-pop-in text-left",
            !hover.touch && "pointer-events-none",
            hover.below ? "origin-top" : "origin-bottom",
          )}
          style={hover.below ? { left: hover.at.left, top: hover.at.y } : { left: hover.at.left, bottom: hover.at.y }}
        >
          <PhotoCard photo={cardPhoto(pageCard)} fields={cardFields} />
        </button>,
        document.body,
      )}
    </div>
  );
};
