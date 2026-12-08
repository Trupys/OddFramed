// Place names for coordinates ("Glenfinnan, United Kingdom"), from Mapbox's
// reverse geocoding with the site's public map token. Best effort: no name
// is better than a slow upload, so it gives up after a few seconds.

const cache = new Map<string, Promise<string | undefined>>();

export function placeName(lat: number, lng: number): Promise<string | undefined> {
  const token = process.env.NEXT_PUBLIC_MAPBOX_TOKEN;
  if (!token || !Number.isFinite(lat) || !Number.isFinite(lng)) return Promise.resolve(undefined);
  // Photos within about 100 m share a lookup: the name is a town or city.
  const key = `${lat.toFixed(3)},${lng.toFixed(3)}`;
  let pending = cache.get(key);
  if (!pending) {
    pending = lookup(lat, lng, token);
    cache.set(key, pending);
  }
  return pending;
}

async function lookup(lat: number, lng: number, token: string): Promise<string | undefined> {
  try {
    const url =
      `https://api.mapbox.com/search/geocode/v6/reverse?longitude=${lng}&latitude=${lat}` +
      `&types=place,locality,district,region,country&limit=1&language=en&access_token=${encodeURIComponent(token)}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(4000) });
    if (!res.ok) return undefined;
    const data = (await res.json()) as {
      features?: { properties?: { name?: string; feature_type?: string; context?: { country?: { name?: string } } } }[];
    };
    const props = data.features?.[0]?.properties;
    if (!props?.name) return undefined;
    const country = props.context?.country?.name;
    const name = country && props.feature_type !== "country" && country !== props.name ? `${props.name}, ${country}` : props.name;
    return name.slice(0, 160);
  } catch {
    return undefined;
  }
}
