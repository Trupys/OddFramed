"use client";

import React, { useMemo, useState, useRef, useEffect } from 'react';
import Map, { Marker } from 'react-map-gl/mapbox';
import 'mapbox-gl/dist/mapbox-gl.css';
import { ImageData } from '@/types';
import useSupercluster from 'use-supercluster';
import { useRouter } from 'next/navigation';

export const GlobeMap = ({ images }: { images: ImageData[] }) => {
  const mapRef = useRef<any>(null);
  const router = useRouter();
  const [viewState, setViewState] = useState({
    longitude: 0,
    latitude: 22,
    zoom: 1.0
  });
  const [isMobile, setIsMobile] = useState(false);

  useEffect(() => {
    const checkMobile = () => {
      setIsMobile(window.innerWidth < 768);
    };
    checkMobile();
    window.addEventListener('resize', checkMobile);
    return () => window.removeEventListener('resize', checkMobile);
  }, []);

  const points = useMemo(() => 
    images
      .filter(img => img.location?.lng)
      .map(img => ({
        type: "Feature",
        properties: { cluster: false, image: img },
        geometry: { type: "Point", coordinates: [img.location!.lng, img.location!.lat] }
      })), 
  [images]);

  const { clusters, supercluster } = useSupercluster({
    points: points as any,
    bounds: mapRef.current?.getMap().getBounds().toArray().flat() || [-180, -85, 180, 85],
    zoom: Math.round(viewState.zoom),
    options: { radius: 75, maxZoom: 20 }
  });

  return (
    <div className="w-full h-[84dvh] bg-background overflow-hidden">
      <Map
        {...viewState}
        onMove={evt => setViewState(evt.viewState)}
        mapStyle="mapbox://styles/mapbox/light-v11"
        mapboxAccessToken={process.env.NEXT_PUBLIC_MAPBOX_TOKEN}
        renderWorldCopies={false}
        maxBounds={[-180, -85, 180, 85]}
        style={{ width: '100%', height: '100%' }}
        projection={isMobile ? "globe" as any : "mercator"}
        ref={mapRef}
        collectResourceTiming={false}
        onLoad={(e) => {
          const map = e.target;
          map.getStyle().layers.forEach((l: any) => {
            const isClutter = l.id.includes('label') || l.id.includes('road') || l.id.includes('poi');
            const isDistrict = l.id.includes('admin-1') || l.id.includes('admin-2') || l.id.includes('province');
            if (isClutter || isDistrict) map.setLayoutProperty(l.id, 'visibility', 'none');
            if (l.id.includes('admin-0') && l.type === 'line') {
              map.setPaintProperty(l.id, 'line-color', '#000000');
              map.setPaintProperty(l.id, 'line-opacity', 0.4);
              map.setPaintProperty(l.id, 'line-width', 0.6);
            }
          });
        }}
      >
        {clusters.map((cluster: any) => {
          const [lng, lat] = cluster.geometry.coordinates;
          const { cluster: isCluster, point_count } = cluster.properties;
          const img = isCluster ? supercluster?.getLeaves(cluster.id, 1)[0].properties.image : cluster.properties.image;

          return (
            <Marker key={isCluster ? `cluster-${cluster.id}` : img.id} longitude={lng} latitude={lat} anchor="bottom">
              <div 
                className="cursor-pointer group flex flex-col items-center"
                onClick={() => {
                  if (isCluster) {
                    const zoom = Math.min(supercluster!.getClusterExpansionZoom(cluster.id), 20);
                    mapRef.current?.flyTo({ center: [lng, lat], zoom });
                  } else {
                    router.push(`/collections/${img.collectionSlug}#${img.id}`);
                  }
                }}
                onMouseEnter={() => {
                  if (!isCluster) {
                    router.prefetch(`/collections/${img.collectionSlug}`);
                  }
                }}
              >
                <div className={`
                  relative flex items-center justify-center shadow-xl transition-all duration-300 group-hover:scale-125 
                  ${isCluster ? 'w-10 h-10 rounded-full bg-white border border-black' : 'h-20 aspect-square rounded-md overflow-hidden'}
                `}>
                  {isCluster ? (
                    <span className="text-xs font-black text-black">{point_count}</span>
                  ) : (
                    <div className="relative w-full h-full bg-gray-100">
                      <img src={img.src} alt="Pin" className="w-full h-full object-cover" />
                    </div>
                  )}
                </div>
                {!isCluster && <div className="w-[1px] h-6 bg-black/20 origin-top transition-transform duration-300 group-hover:scale-125 -z-20" />}
                {!isCluster && <div className="w-1.5 h-1.5 bg-black rounded-full shadow-sm transition-transform duration-300 group-hover:scale-125" />}
              </div>
            </Marker>
          );
        })}
      </Map>
    </div>
  );
};
