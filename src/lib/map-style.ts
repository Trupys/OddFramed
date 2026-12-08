import type { ExpressionSpecification, Map as MapboxMap, StyleSpecification } from "mapbox-gl";

/** A map shows the site's own map, or satellite photos. */
export type MapView = "map" | "satellite";

/**
 * Keeping Mapbox costs down: every map created (`new Map`) is a billable map
 * load; switching its style (map/satellite, light/dark) and the tiles it draws
 * from mapbox:// sources are included in that load. So the maps reuse one
 * another (`reuseMaps` on every <Map>), and satellite photos come from the
 * mapbox.satellite tileset inside the map, never from a separately billed
 * tile API.
 */
const NAME: ExpressionSpecification = ["coalesce", ["get", "name_en"], ["get", "name"]];
/** White names with a soft dark edge, readable on any photo. */
const ON_PHOTO = { "text-color": "#ffffff", "text-halo-color": "rgba(0, 0, 0, 0.65)", "text-halo-width": 1.2, "text-halo-blur": 0.5 };

const SATELLITE: StyleSpecification = {
  version: 8,
  glyphs: "mapbox://fonts/mapbox/{fontstack}/{range}.pbf",
  sources: {
    satellite: {
      type: "raster",
      url: "mapbox://mapbox.satellite",
      // As in Mapbox's own satellite style.
      tileSize: 256,
      attribution:
        '© <a href="https://www.mapbox.com/about/maps/" target="_blank">Mapbox</a> © <a href="https://www.openstreetmap.org/copyright/" target="_blank">OpenStreetMap</a> © Maxar',
    },
    // Place names over the photos (the same vector tiles as the map view).
    names: { type: "vector", url: "mapbox://mapbox.mapbox-streets-v8" },
  },
  layers: [
    { id: "satellite", type: "raster", source: "satellite" },
    {
      id: "satellite-landmark-label",
      type: "symbol",
      source: "names",
      "source-layer": "poi_label",
      minzoom: 13,
      filter: ["all", ["<=", ["get", "filterrank"], 1], ["match", ["get", "class"], ["landmark", "historic", "arts_and_entertainment", "park_like"], true, false]],
      layout: { "text-field": NAME, "text-font": ["DIN Pro Italic", "Arial Unicode MS Regular"], "text-size": 12, "text-max-width": 8 },
      paint: ON_PHOTO,
    },
    {
      id: "satellite-city-label",
      type: "symbol",
      source: "names",
      "source-layer": "place_label",
      minzoom: 3,
      maxzoom: 15,
      // More and smaller places as the map zooms in.
      filter: [
        "all",
        ["<=", ["get", "filterrank"], 2],
        ["match", ["get", "class"], ["settlement"], true, false],
        ["<=", ["get", "symbolrank"], ["step", ["zoom"], 6, 5, 8, 7, 10, 9, 12, 11, 15]],
      ],
      layout: {
        "text-field": NAME,
        "text-font": ["DIN Pro Medium", "Arial Unicode MS Regular"],
        "text-size": ["interpolate", ["linear"], ["zoom"], 3, 11, 10, 15],
        "text-max-width": 8,
      },
      paint: ON_PHOTO,
    },
    {
      id: "satellite-country-label",
      type: "symbol",
      source: "names",
      "source-layer": "place_label",
      maxzoom: 7,
      filter: ["match", ["get", "class"], ["country"], true, false],
      layout: {
        "text-field": NAME,
        "text-font": ["DIN Pro Medium", "Arial Unicode MS Regular"],
        "text-size": ["interpolate", ["linear"], ["zoom"], 1, 10, 6, 15],
        "text-transform": "uppercase",
        "text-letter-spacing": 0.08,
        "text-max-width": 7,
      },
      paint: { ...ON_PHOTO, "text-color": "rgba(255, 255, 255, 0.85)" },
    },
  ],
};

export function mapStyle(view: MapView, dark: boolean): string | StyleSpecification {
  if (view === "satellite") return SATELLITE;
  return dark ? "mapbox://styles/mapbox/dark-v11" : "mapbox://styles/mapbox/light-v11";
}

/** Names the map shows: countries, seas, cities and towns, famous places and (close up) streets. */
const SHOWN_LABELS = new Set([
  "country-label",
  "water-point-label",
  "settlement-major-label",
  "settlement-minor-label",
  "poi-label",
  "road-label-simple",
]);
/** Paths, steps and trails: too fine for this map. */
const HIDDEN_LINES = /path|steps|pedestrian|cycleway|piste|rail/;

/**
 * The site's map look: minimal, but enough to tell where a photo was taken.
 * Country, sea and city names; famous places (landmarks, historic sites,
 * museums, parks) when zoomed in; roads from city level and street names up
 * close. No regional borders, airports, neighbourhoods or small paths; thin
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
  if (!layers?.some((l) => l.id === "country-label")) return; // satellite: its own names
  layers.forEach((l) => {
    const label = l.type === "symbol";
    const hidden =
      (label && !SHOWN_LABELS.has(l.id)) ||
      /admin-1|admin-2|province/.test(l.id) ||
      (/road|bridge|tunnel/.test(l.id) && HIDDEN_LINES.test(l.id));
    if (hidden) map.setLayoutProperty(l.id, "visibility", "none");
    if (l.id.includes("admin-0") && l.type === "line") {
      map.setPaintProperty(l.id, "line-color", dark ? "#ffffff" : "#000000");
      map.setPaintProperty(l.id, "line-opacity", dark ? 0.3 : 0.4);
      map.setPaintProperty(l.id, "line-width", 0.6);
    }
  });
  // Roads once a city fills the screen; street names only up close.
  if (map.getLayer("road-simple")) map.setLayerZoomRange("road-simple", 9, 24);
  if (map.getLayer("road-label-simple")) map.setLayerZoomRange("road-label-simple", 15, 24);
  // Towns from region level, not on the whole-world view.
  if (map.getLayer("settlement-minor-label")) map.setLayerZoomRange("settlement-minor-label", 6, 13);
  // Only famous places: landmarks, historic sites, museums and parks.
  if (map.getLayer("poi-label")) {
    map.setFilter("poi-label", [
      "all",
      ["<=", ["get", "filterrank"], 1],
      ["match", ["get", "class"], ["landmark", "historic", "arts_and_entertainment", "park_like"], true, false],
    ]);
    map.setLayerZoomRange("poi-label", 13, 24);
  }
}
