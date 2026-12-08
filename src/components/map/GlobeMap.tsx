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
import { MAP_PIN_SIZES, type MapCardField, type MapPinSize } from '@/lib/settings-shared';
import { PhotoCard, cardPhoto } from '@/components/map/PhotoCard';
import { PhotoCarousel } from '@/components/map/PhotoCarousel';
import { CollectionFilter, YearFilter, photoYear, useHiddenCollections, useHiddenYears, yearOptions, type MapCollection } from '@/components/map/CollectionFilter';
import { ResetViewButton, SatelliteButton, useSavedMapView } from '@/components/map/MapViewToggle';

const WORLD_BOUNDS: BBox = [-180, -85, 180, 85];
/** Where the map starts when no photo has a location yet. */
const WORLD_VIEW = { longitude: 0, latitude: 22, zoom: 1.0 };
/** How far fitting the photos may zoom in, so one photo still shows its surroundings. */
const FIT_MAX_ZOOM = 5;
/** How far opening a group of photos may zoom in. */
const GROUP_MAX_ZOOM = 16;
/** Space around photos, as a share of the map's smaller side: when the map opens, and when a group opens. */
const FIT_SPACE = 0.15;
const GROUP_SPACE = 0.22;
/** Room the largest photo card needs (w-56 with every detail, w-44 on phones). */
const CARD = { width: 224, phoneWidth: 176, height: 310 };

const cardWidth = () => (window.innerWidth < 640 ? CARD.phoneWidth : CARD.width);

type PinProperties = { cluster: false; image: ImageData };

/**
 * The photo pointed at, tapped or focused, and where its card goes. `touch`:
 * shown by a tap, so tapping the card opens the photo.
 */
type Hover = { id: string; touch: boolean; below: boolean; shift: number };

/** Photos at (almost) one spot, shown one at a time from their group's number. */
type Stack = { clusterId: number; ids: string[]; at: number; below: boolean; shift: number };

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

/** How far apart (in screen px, the larger of width and height) some points are at a zoom. */
function spreadAt(points: { geometry: { coordinates: number[] } }[], zoom: number): number {
  const world = 512 * 2 ** zoom;
  const xs = points.map(({ geometry: { coordinates: [lng] } }) => ((lng + 180) / 360) * world);
  const ys = points.map(({ geometry: { coordinates: [, lat] } }) => {
    const sin = Math.sin((lat * Math.PI) / 180);
    return (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * world;
  });
  return Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
}

/** When the photo was taken (or uploaded), for putting photos in order. */
const photoTime = (image: ImageData) => Date.parse(image.takenAt || image.createdAt) || 0;

/** Space left around photos when the map fits them: a little more land than they cover, and room for the photos themselves. */
function fitPadding(map: MapboxMap, share: number, least: number): number {
  const { clientWidth, clientHeight } = map.getContainer();
  return Math.round(Math.max(Math.min(clientWidth, clientHeight) * share, least));
}

/**
 * Where a card fits next to something on the map: above it unless there's
 * more room below, and moved sideways near the edges to stay inside the map.
 */
function placeCard(anchor: HTMLElement): { below: boolean; shift: number } | null {
  const spot = anchor.getBoundingClientRect();
  const frame = anchor.closest(".mapboxgl-map")?.getBoundingClientRect();
  if (!frame) return null;
  const center = spot.left + spot.width / 2;
  const above = spot.top - frame.top;
  const half = cardWidth() / 2 + 8;
  return {
    below: above < CARD.height + 16 && frame.bottom - spot.bottom > above,
    shift: Math.max(frame.left + half - center, Math.min(frame.right - half - center, 0)),
  };
}

type GlobeMapProps = {
  images: ImageData[];
  /** The collections with photos on the map, for the menu that picks which ones show. */
  collections: MapCollection[];
  cardFields: MapCardField[];
  pinSize: MapPinSize;
};

export const GlobeMap = ({ images, collections, cardFields, pinSize }: GlobeMapProps) => {
  const mapRef = useRef<MapRef>(null);
  const router = useRouter();
  const [viewState, setViewState] = useState(WORLD_VIEW);
  const [bounds, setBounds] = useState<BBox>(WORLD_BOUNDS);
  const [isMobile, setIsMobile] = useState(false);
  const [hover, setHover] = useState<Hover | null>(null);
  const [stack, setStack] = useState<Stack | null>(null);
  /** Where and with what ("mouse", "touch" or "pen") a photo was last pressed. */
  const press = useRef({ x: 0, y: 0, type: "mouse" });
  // Pins show once the map has loaded and been fitted, so a click on one is
  // never undone by the map jumping to its fitted view.
  const [ready, setReady] = useState(false);
  const [view, setView] = useSavedMapView();
  const [savedHidden, setHidden] = useHiddenCollections();
  // Only collections with photos on the map, and only when there's a choice to make.
  const showFilter = collections.length > 1;
  // Collection names for the cards.
  const collectionTitle = useMemo(() => {
    const titles: Record<string, string> = Object.fromEntries(collections.map((c) => [c.slug, c.title]));
    return (slug: string): string | undefined => titles[slug];
  }, [collections]);
  // Without the menu (one collection left), nothing stays hidden.
  const hidden = useMemo(
    () => (showFilter ? savedHidden.filter((slug) => collections.some((c) => c.slug === slug)) : []),
    [showFilter, savedHidden, collections],
  );
  // The year menu: the years of the photos the collection menu shows, when
  // the map's photos span more than one year.
  const [savedHiddenYears, setHiddenYears] = useHiddenYears();
  const allYears = useMemo(() => yearOptions(images.filter((img) => img.location).map((img) => img.takenAt)), [images]);
  const showYearFilter = allYears.length > 1;
  const hiddenYears = useMemo(
    () => (showYearFilter ? savedHiddenYears.filter((year) => allYears.some((y) => y.key === year)) : []),
    [showYearFilter, savedHiddenYears, allYears],
  );
  const years = useMemo(
    () => yearOptions(images.filter((img) => img.location && !hidden.includes(img.collectionSlug)).map((img) => img.takenAt)),
    [images, hidden],
  );
  const isDark = useIsDark();
  // The map is created in the browser only, once the theme is known, so a dark
  // theme never starts with the light map and swaps.
  const isClient = useIsClient();
  // Phones get a globe that spins freely; desktops a flat map that stops at its edges.
  const globe = isMobile;

  useEffect(() => {
    const checkMobile = () => {
      setIsMobile(window.innerWidth < 768);
    };
    checkMobile();
    window.addEventListener('resize', checkMobile);
    return () => window.removeEventListener('resize', checkMobile);
  }, []);

  // Photos of the collections and years chosen in the menus (all of them unless some are switched off).
  const points = useMemo<PointFeature<PinProperties>[]>(() =>
    images.flatMap((img) =>
      img.location && !hidden.includes(img.collectionSlug) && !hiddenYears.includes(photoYear(img.takenAt))
        ? [{
            type: "Feature" as const,
            properties: { cluster: false as const, image: img },
            geometry: { type: "Point" as const, coordinates: [img.location.lng, img.location.lat] }
          }]
        : []
    ),
  [images, hidden, hiddenYears]);

  // Photos grow as the map zooms in, times the size chosen in Settings.
  const sizeScale = MAP_PIN_SIZES.find((size) => size.id === pinSize)?.scale ?? 1;
  const pinSizeAt = (zoom: number) => sizeScale * Math.min(84, Math.max(32, 30 + (zoom - 1) * 4.5));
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
  const edge = Math.round(42 * sizeScale) + 16;

  // The map opens fitted to every photo that has a location (never smaller
  // than the whole world). jumpTo, because an instant fitBounds doesn't stick
  // on a map whose view is kept in React state.
  const photosView = useCallback((map: MapboxMap) => {
    const world = { center: [WORLD_VIEW.longitude, WORLD_VIEW.latitude] as [number, number], zoom: WORLD_VIEW.zoom };
    if (points.length === 0) return world;
    const camera = map.cameraForBounds(boundsOf(points), { padding: fitPadding(map, FIT_SPACE, edge) });
    if (!camera?.center) return world;
    return { center: camera.center, zoom: Math.max(1, Math.min(camera.zoom ?? 1, FIT_MAX_ZOOM)) };
  }, [points, edge]);
  const fitToPhotos = useCallback((map: MapboxMap) => {
    if (points.length > 0) map.jumpTo(photosView(map));
  }, [points, photosView]);

  const putAway = () => {
    setHover(null);
    setStack(null);
  };

  // Back to the view the map opened with (the reset button), upright.
  const resetView = () => {
    const map = mapRef.current?.getMap();
    if (!map) return;
    putAway();
    map.flyTo({ ...photosView(map), bearing: 0, pitch: 0, essential: true });
  };

  // Choosing other collections or years in the menus flies to the photos now shown.
  const shownKey = `${hidden.join("|")}/${hiddenYears.join("|")}`;
  const lastShown = useRef(shownKey);
  useEffect(() => {
    if (lastShown.current === shownKey) return;
    lastShown.current = shownKey;
    const map = mapRef.current?.getMap();
    if (!map || !ready || points.length === 0) return;
    map.flyTo({ ...photosView(map), essential: true });
  }, [shownKey, ready, points, photosView]);

  // A group's number zooms to just around its photos, at least far enough to
  // split it. Photos that would still overlap when zoomed in that far (taken
  // at one spot) open one at a time instead.
  const openGroup = (clusterId: number, lng: number, lat: number, anchor: HTMLElement) => {
    const map = mapRef.current?.getMap();
    if (!map || !supercluster) return;
    setHover(null);
    if (stack?.clusterId === clusterId) return setStack(null);
    const leaves = supercluster.getLeaves(clusterId, Infinity) as PointFeature<PinProperties>[];
    const deepest = Math.max(GROUP_MAX_ZOOM, viewState.zoom);
    if (spreadAt(leaves, deepest) < pinSizeAt(deepest)) {
      const place = placeCard(anchor);
      if (!place) return;
      const ids = leaves.map((leaf) => leaf.properties.image).sort((a, b) => photoTime(a) - photoTime(b)).map((image) => image.id);
      setStack({ clusterId, ids, at: 0, ...place });
      return;
    }
    setStack(null);
    const splits = Math.min(supercluster.getClusterExpansionZoom(clusterId), GROUP_MAX_ZOOM);
    const camera = map.cameraForBounds(boundsOf(leaves), { padding: fitPadding(map, GROUP_SPACE, edge) });
    const zoom = Math.min(Math.max(camera?.zoom ?? splits, splits), GROUP_MAX_ZOOM);
    map.flyTo({ center: camera?.center ?? [lng, lat], zoom });
  };

  const openPhoto = (img: ImageData) => {
    putAway();
    router.push(`/collections/${encodeURIComponent(img.collectionSlug)}?photo=${encodeURIComponent(img.id)}`);
  };

  const showCard = (id: string, pin: HTMLElement, touch: boolean) => {
    const place = placeCard(pin);
    if (place) setHover({ id, touch, ...place });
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

  const byId = useMemo(() => new globalThis.Map(images.map((image) => [image.id, image])), [images]);
  const stackPhotos = stack ? stack.ids.flatMap((id) => byId.get(id) ?? []) : [];

  return (
    <div className="relative w-full overflow-hidden h-(--stage-h) bg-background">
      {isClient && <Map
        {...viewState}
        // Keeps the map when leaving the page and uses it again on return:
        // every new map is a billable Mapbox map load (see lib/map-style.ts).
        reuseMaps
        styleDiffing={false}
        onMove={handleMove}
        onResize={(e) => updateBounds(e.target)}
        // Zooming regroups the photos: a group's carousel would point at nothing.
        onZoomStart={() => setStack(null)}
        // Tapping the map itself (not a photo or a group) puts cards away.
        onClick={(e) => {
          if (!(e.originalEvent.target as Element | null)?.closest?.(".mapboxgl-marker")) putAway();
        }}
        mapStyle={mapStyle(view, isDark)}
        mapboxAccessToken={process.env.NEXT_PUBLIC_MAPBOX_TOKEN}
        renderWorldCopies={false}
        // North stays up with a mouse and keyboard; phones still turn it with two fingers.
        dragRotate={false}
        pitchWithRotate={false}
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
          e.target.keyboard.disableRotation();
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
            const open = stack?.clusterId === clusterId && stackPhotos.length > 0;
            return (
              <Marker key={`cluster-${clusterId}`} longitude={lng} latitude={lat} anchor="center" style={{ zIndex: open ? 10 : 1 }}>
                <div className="relative flex flex-col items-center">
                  <button
                    type="button"
                    aria-label={`${props.point_count} photos here`}
                    aria-expanded={open}
                    className="cursor-pointer group flex flex-col items-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
                    onClick={(e) => openGroup(clusterId, lng, lat, e.currentTarget)}
                  >
                    <div
                      style={{ width: '32px', height: '32px' }}
                      className={cn(
                        "relative flex items-center justify-center transition-transform duration-300 ease-out z-10 group-hover:z-50 group-hover:scale-125 rounded-full border border-foreground shadow-md",
                        open ? "bg-foreground text-background" : "bg-card text-foreground",
                      )}
                    >
                      <span className="text-xs font-black">{props.point_count}</span>
                    </div>
                  </button>
                  {open && stack && (
                    <PhotoCarousel
                      photos={stackPhotos}
                      at={stack.at}
                      onMove={(at) => setStack({ ...stack, at })}
                      onOpen={openPhoto}
                      onClose={() => setStack(null)}
                      fields={cardFields}
                      collectionTitle={collectionTitle}
                      below={stack.below}
                      shift={stack.shift}
                    />
                  )}
                </div>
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
                  setStack(null);
                  showCard(img.id, e.currentTarget, true);
                  router.prefetch(href);
                }}
                // A mouse click or the keyboard (detail 0) opens the photo at once.
                onClick={(e) => {
                  if (e.detail === 0 || press.current.type === "mouse") openPhoto(img);
                }}
                onPointerEnter={(e) => {
                  if (e.pointerType !== "mouse") return;
                  showCard(img.id, e.currentTarget, false);
                  router.prefetch(href);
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
                {card && (
                  // Inside the photo's button: after a tap, tapping the card opens the photo.
                  <span
                    className={cn(
                      "absolute left-1/2 animate-pop-in",
                      !card.touch && "pointer-events-none",
                      card.below ? "top-full mt-2 origin-top" : "bottom-full mb-2 origin-bottom",
                    )}
                    style={{ translate: `calc(-50% + ${card.shift}px) 0` }}
                  >
                    <PhotoCard photo={cardPhoto(img, collectionTitle(img.collectionSlug))} fields={cardFields} />
                  </span>
                )}
              </button>
            </Marker>
          );
        })}
      </Map>}
      {/* Side by side, or one under the other where there isn't room
          (clear of the buttons in the top-right corner). */}
      {isClient && (showFilter || showYearFilter) && (
        <div className="absolute top-3 left-3 right-24 z-20 flex flex-wrap items-start gap-2 pointer-events-none *:pointer-events-auto">
          {showFilter && (
            <CollectionFilter
              collections={collections}
              hidden={hidden}
              onChange={(next) => {
                putAway();
                setHidden(next);
              }}
            />
          )}
          {showYearFilter && (
            <YearFilter
              years={years}
              hidden={hiddenYears}
              onChange={(next) => {
                putAway();
                setHiddenYears(next);
              }}
            />
          )}
        </div>
      )}
      {isClient && <SatelliteButton view={view} onChange={setView} className="absolute top-3 right-3 z-10" />}
      {/* Zoomed far in, getting back out takes a while. */}
      {isClient && <ResetViewButton onClick={resetView} className="absolute top-3 right-14 z-10" />}
    </div>
  );
};
