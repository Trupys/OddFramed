import { Camera, MapPin } from "lucide-react";

/** One photo pin on the preview map (positions are percentages of the map). */
function Pin({ x, y, src, size = "sm" }: { x: string; y: string; src: string; size?: "sm" | "lg" }) {
  return (
    <span
      className={
        size === "lg"
          ? "absolute -translate-x-1/2 -translate-y-1/2 h-[16%] aspect-square rounded-lg border-2 border-white shadow-2xl overflow-hidden ring-1 ring-black/10 z-10"
          : "absolute -translate-x-1/2 -translate-y-1/2 h-[7.5%] aspect-square rounded-md border-2 border-white shadow-md overflow-hidden"
      }
      style={{ left: x, top: y }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- small static preview image */}
      <img src={src} alt="" className="w-full h-full object-cover" />
    </span>
  );
}

/** A bunch of photos close together, drawn like the map's own clusters. */
function Cluster({ x, y, count }: { x: string; y: string; count: number }) {
  return (
    <span
      className="absolute -translate-x-1/2 -translate-y-1/2 h-[6.5%] min-h-5 aspect-square rounded-full bg-card border border-foreground shadow-md flex items-center justify-center text-[9px] sm:text-[11px] font-black text-foreground"
      style={{ left: x, top: y }}
    >
      {count}
    </span>
  );
}

/**
 * The right side of the sign-in screen: the site in action, built from a map
 * image and live elements (so it stays sharp and follows the theme).
 * The photos are the owner's own: the Glenfinnan Viaduct (Scotland), a
 * waterfall in Italy and a winter road in Lithuania; the numbered bubbles are
 * made-up groups of photos (Paris, Amsterdam, Copenhagen, Prague). The map is
 * the site's own map style, rendered once; positions are where those places
 * fall on it.
 */
export function AppPreview() {
  return (
    <figure className="relative w-full max-w-2xl mx-auto" aria-label="A preview of OddFramed: your photos pinned on a map">
      <div className="rounded-2xl border border-border bg-card shadow-2xl overflow-hidden">
        <div className="flex items-center gap-1.5 px-3.5 h-8 border-b border-border/70 bg-muted/40" aria-hidden>
          <span className="h-2.5 w-2.5 rounded-full bg-foreground/15" />
          <span className="h-2.5 w-2.5 rounded-full bg-foreground/15" />
          <span className="h-2.5 w-2.5 rounded-full bg-foreground/15" />
          <span className="ml-3 text-[10px] text-muted-foreground tracking-widest uppercase">oddframed.com</span>
        </div>
        <div className="relative aspect-[4/3] overflow-hidden">
          {/* eslint-disable-next-line @next/next/no-img-element -- static map picture */}
          <img
            src="/preview/map.webp"
            alt=""
            width={1232}
            height={924}
            className="absolute inset-0 w-full h-full object-cover dark:invert dark:hue-rotate-180 dark:brightness-[0.85]"
          />
          <Cluster x="36.4%" y="61.3%" count={23} />
          <Cluster x="41.6%" y="46.1%" count={6} />
          <Cluster x="57.3%" y="30.7%" count={4} />
          <Cluster x="61.1%" y="56.1%" count={11} />
          <Pin x="55.9%" y="82.8%" src="/preview/waterfall-pin.webp" />
          <Pin x="82%" y="33%" src="/preview/winter-road-pin.webp" />
          <Pin x="20.4%" y="24.9%" src="/preview/glenfinnan-pin.webp" size="lg" />
          <span className="absolute bottom-1 right-2 text-[8px] sm:text-[9px] text-black/55 dark:text-white/55">
            © Mapbox © OpenStreetMap
          </span>
        </div>
      </div>

      {/* A photo's details, as the viewer shows them */}
      {/* Above the pins: on phones it covers the Glenfinnan pin, which is the photo it shows. */}
      <div className="absolute z-20 -bottom-6 -left-3 sm:-left-8 w-44 sm:w-56 rounded-xl border border-border bg-card shadow-2xl overflow-hidden animate-[float-gentle_7s_ease-in-out_infinite] motion-reduce:animate-none [@media(max-height:560px)]:hidden">
        {/* eslint-disable-next-line @next/next/no-img-element -- static preview image */}
        <img src="/preview/glenfinnan.webp" alt="" width={480} height={320} className="w-full aspect-[3/2] object-cover" />
        <div className="p-3">
          <p className="text-sm font-bold tracking-tight truncate">Glenfinnan Viaduct</p>
          <p className="text-[9px] font-extrabold uppercase tracking-widest text-muted-foreground mt-0.5">Glenfinnan · Scotland</p>
          <div className="mt-2 flex flex-wrap gap-1 text-[10px] font-medium">
            {["ƒ/8", "1/1000s", "ISO 200"].map((v) => (
              <span key={v} className="px-1.5 py-0.5 rounded bg-muted text-foreground/80">{v}</span>
            ))}
          </div>
          <p className="mt-2 text-[10px] text-muted-foreground flex items-center gap-1">
            <Camera size={10} aria-hidden /> Sony α7 IV · 24–70mm
          </p>
        </div>
      </div>

      <div className="absolute -top-4 -right-2 sm:-right-5 rounded-full border border-border bg-card shadow-lg px-3 py-1.5 text-[10px] sm:text-[11px] font-semibold flex items-center gap-1.5 animate-[float-gentle_8s_ease-in-out_infinite_1s] motion-reduce:animate-none">
        <MapPin size={12} className="text-destructive" aria-hidden /> Location read from the photo
      </div>
    </figure>
  );
}
