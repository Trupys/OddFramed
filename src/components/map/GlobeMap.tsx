"use client";

import { useCallback, useMemo, useState, useRef, useEffect } from 'react';
import Map, { Marker, type MapRef, type ViewStateChangeEvent } from 'react-map-gl/mapbox';
import type { Map as MapboxMap } from 'mapbox-gl';
import 'mapbox-gl/dist/mapbox-gl.css';
import type { BBox } from 'geojson';
import type { PointFeature } from 'supercluster';
import { ImageData } from '@/types';
import useSupercluster from 'use-supercluster';
import { useRouter } from 'next/navigation';
import { imageUrl } from '@/lib/images';

const WORLD_BOUNDS: BBox = [-180, -85, 180, 85];

type PinProperties = { cluster: false; image: ImageData };

/** Hide labels, roads, POIs and regional borders; draw country borders in black. */
function applyMapStyling(map: MapboxMap): boolean {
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
      map.setPaintProperty(l.id, 'line-color', '#000000');
      map.setPaintProperty(l.id, 'line-opacity', 0.4);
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
    styledRef.current = applyMapStyling(map);
  }, []);

  const updateBounds = useCallback((map: MapboxMap) => {
    const b = map.getBounds();
    if (b) setBounds([b.getWest(), b.getSouth(), b.getEast(), b.getNorth()]);
  }, []);

  const handleMove = useCallback((evt: ViewStateChangeEvent) => {
    setViewState(evt.viewState);
    updateBounds(evt.target);
  }, [updateBounds]);

  return (
    <div className="w-full h-(--stage-h) bg-background overflow-hidden">
      <Map
        {...viewState}
        onMove={handleMove}
        mapStyle="mapbox://styles/mapbox/light-v11"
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
          updateBounds(e.target);
        }}
      >
        {clusters.map((cluster) => {
          const [lng, lat] = cluster.geometry.coordinates;
          const props = cluster.properties;

          if (props.cluster) {
            const clusterId = props.cluster_id;
            return (
              <Marker key={`cluster-${clusterId}`} longitude={lng} latitude={lat} anchor="center">
                <div
                  className="cursor-pointer group flex flex-col items-center"
                  onClick={() => {
                    const zoom = Math.min(supercluster?.getClusterExpansionZoom(clusterId) ?? 20, 20);
                    mapRef.current?.flyTo({ center: [lng, lat], zoom });
                  }}
                >
                  <div
                    style={{ width: '32px', height: '32px' }}
                    className="relative flex items-center justify-center transition-all duration-300 ease-out z-10 group-hover:z-50 group-hover:scale-125 rounded-full bg-white border border-black shadow-md"
                  >
                    <span className="text-xs font-black text-black">{props.point_count}</span>
                  </div>
                </div>
              </Marker>
            );
          }

          const img = props.image;
          const href = `/collections/${encodeURIComponent(img.collectionSlug)}`;
          return (
            <Marker key={img.id} longitude={lng} latitude={lat} anchor="center">
              <div
                className="cursor-pointer group flex flex-col items-center"
                onClick={() => router.push(`${href}#${encodeURIComponent(img.id)}`)}
                onMouseEnter={() => router.prefetch(href)}
              >
                <div
                  style={{ width: `${pinDimension}px`, height: `${pinDimension}px` }}
                  className="relative flex items-center justify-center transition-all duration-300 ease-out z-10 group-hover:z-50 group-hover:scale-[2.4] rounded-lg border-2 border-white shadow-md group-hover:shadow-2xl overflow-hidden bg-gray-100"
                >
                  <div className="relative w-full h-full">
                    {/* eslint-disable-next-line @next/next/no-img-element -- resized by Cloudflare, see lib/images.ts */}
                    <img
                      src={imageUrl(img.src, { width: 400, height: 400, fit: "cover" })}
                      alt={img.title}
                      className="w-full h-full object-cover"
                      decoding="async"
                    />
                  </div>
                </div>
              </div>
            </Marker>
          );
        })}
      </Map>
    </div>
  );
};
