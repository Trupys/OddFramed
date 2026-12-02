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

/**
 * The right side of the sign-in screen: the site in action, built from a map
 * image and live elements (so it stays sharp and follows the theme).
 * Photos are the generated sample images used by the tests.
 */
export function AppPreview() {
  return (
    <figure className="relative w-full max-w-2xl mx-auto" aria-label="A preview of OddFramed: your photos pinned on a world map">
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
          <Pin x="18.8%" y="37.2%" src="/preview/photo-4.webp" />
          <Pin x="47%" y="9.5%" src="/preview/photo-3.webp" />
          <Pin x="66.8%" y="90%" src="/preview/photo-2.webp" />
          <Pin x="52.5%" y="37.9%" src="/preview/photo-1.webp" size="lg" />
          <span className="absolute bottom-1 right-2 text-[8px] sm:text-[9px] text-black/55 dark:text-white/55">
            © Mapbox © OpenStreetMap
          </span>
        </div>
      </div>

      {/* A photo's details, as the viewer shows them */}
      <div className="absolute -bottom-6 -left-3 sm:-left-8 w-44 sm:w-56 rounded-xl border border-border bg-card shadow-2xl overflow-hidden animate-[float-gentle_7s_ease-in-out_infinite] motion-reduce:animate-none [@media(max-height:560px)]:hidden">
        {/* eslint-disable-next-line @next/next/no-img-element -- static preview image */}
        <img src="/preview/photo-1.webp" alt="" className="w-full aspect-[3/2] object-cover" />
        <div className="p-3">
          <p className="text-sm font-bold tracking-tight truncate">Alfama Rooftops</p>
          <p className="text-[9px] font-extrabold uppercase tracking-widest text-muted-foreground mt-0.5">Lisbon · Portugal</p>
          <div className="mt-2 flex flex-wrap gap-1 text-[10px] font-medium">
            {["ƒ/1.8", "1/500s", "ISO 100"].map((v) => (
              <span key={v} className="px-1.5 py-0.5 rounded bg-muted text-foreground/80">{v}</span>
            ))}
          </div>
          <p className="mt-2 text-[10px] text-muted-foreground flex items-center gap-1">
            <Camera size={10} aria-hidden /> Canon EOS R50
          </p>
        </div>
      </div>

      <div className="absolute -top-4 -right-2 sm:-right-5 rounded-full border border-border bg-card shadow-lg px-3 py-1.5 text-[10px] sm:text-[11px] font-semibold flex items-center gap-1.5 animate-[float-gentle_8s_ease-in-out_infinite_1s] motion-reduce:animate-none">
        <MapPin size={12} className="text-destructive" aria-hidden /> Location read from the photo
      </div>
    </figure>
  );
}
