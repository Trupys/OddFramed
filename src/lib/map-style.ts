import type { Map as MapboxMap, StyleSpecification } from "mapbox-gl";

/** A map shows the site's own map, or satellite photos. */
export type MapView = "map" | "satellite";

const TOKEN = process.env.NEXT_PUBLIC_MAPBOX_TOKEN ?? "";

/**
 * Satellite photos as image tiles from Mapbox's Static Tiles API. The usual
 * mapbox://mapbox.satellite source uses the Raster Tiles API, which this
 * Mapbox account can't use (every tile is refused with "Too Many Requests").
 */
const SATELLITE: StyleSpecification = {
  version: 8,
  sources: {
    satellite: {
      type: "raster",
      tiles: [`https://api.mapbox.com/styles/v1/mapbox/satellite-v9/tiles/512/{z}/{x}/{y}@2x?access_token=${TOKEN}`],
      tileSize: 512,
      maxzoom: 22,
      attribution:
        '© <a href="https://www.mapbox.com/about/maps/" target="_blank">Mapbox</a> © <a href="https://www.openstreetmap.org/copyright/" target="_blank">OpenStreetMap</a> © Maxar',
    },
  },
  layers: [{ id: "satellite", type: "raster", source: "satellite" }],
};

export function mapStyle(view: MapView, dark: boolean): string | StyleSpecification {
  if (view === "satellite") return SATELLITE;
  return dark ? "mapbox://styles/mapbox/dark-v11" : "mapbox://styles/mapbox/light-v11";
}

/**
 * The site's map look: no labels, roads, POIs or regional borders, and thin
 * country borders (black, or white when dark). Call it whenever the style
 * changes; it does nothing to layers that already look right.
 */
export function applyMapLook(map: MapboxMap, dark: boolean): void {
  let layers;
  try {
    layers = map.getStyle()?.layers;
  } catch {
    return; // the style isn't parsed yet
  }
  layers?.forEach((l) => {
    const clutter = /label|road|poi|admin-1|admin-2|province/.test(l.id);
    if (clutter) map.setLayoutProperty(l.id, "visibility", "none");
    if (l.id.includes("admin-0") && l.type === "line") {
      map.setPaintProperty(l.id, "line-color", dark ? "#ffffff" : "#000000");
      map.setPaintProperty(l.id, "line-opacity", dark ? 0.3 : 0.4);
      map.setPaintProperty(l.id, "line-width", 0.6);
    }
  });
}
