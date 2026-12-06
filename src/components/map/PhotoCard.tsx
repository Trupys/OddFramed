import { Camera, Folder } from "lucide-react";
import { cn } from "@/lib/utils";
import { previewSrc } from "@/lib/images";
import type { MapCardField } from "@/lib/settings-shared";
import type { ImageData } from "@/types";

/** What a photo card can show. */
export interface CardPhoto {
  src: string;
  title: string;
  /** "Glenfinnan · Scotland" */
  place?: string;
  /** "27 Sep 2026" */
  date?: string;
  /** The collection's name. */
  collection?: string;
  description?: string;
  /** ["ƒ/8", "1/1000s", "ISO 200"] */
  exposure: string[];
  /** "Sony α7 IV · 24–70mm" */
  camera?: string;
}

/** A photo on the user's map, as its card shows it. For the browser only (the date is in the viewer's language). */
export function cardPhoto(image: ImageData, collection?: string): CardPhoto {
  const { aperture, shutterSpeed, iso, camera, lens } = image.metadata;
  const taken = image.takenAt && !Number.isNaN(Date.parse(image.takenAt)) ? new Date(image.takenAt) : null;
  return {
    src: previewSrc(image, 480, 320),
    title: image.title,
    place: image.place?.split(",").map((part) => part.trim()).filter(Boolean).join(" · "),
    date: taken?.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }),
    collection,
    description: image.description?.trim() || undefined,
    exposure: [aperture && `ƒ/${aperture}`, shutterSpeed && `${shutterSpeed}s`, iso && `ISO ${iso}`].filter((v): v is string => Boolean(v)),
    camera: [camera, lens].filter(Boolean).join(" · ") || undefined,
  };
}

/**
 * A photo with where and when it was taken, and the details the user chose
 * (Settings -> Map): shown when pointing at a pin on the map, and on the
 * sign-in screen's preview.
 * Made of spans, so it can sit inside the pin's button. `small`: tighter, for
 * the sign-in preview on phones.
 */
export function PhotoCard({ photo, fields, small = false, className }: { photo: CardPhoto; fields: readonly MapCardField[]; small?: boolean; className?: string }) {
  const show = (field: MapCardField) => fields.includes(field);
  const title = show("title") && photo.title;
  const place = photo.place;
  const date = photo.date;
  const exposure = show("exposure") ? photo.exposure : [];
  const camera = show("camera") && photo.camera;
  const collection = show("collection") && photo.collection;
  const description = show("description") && photo.description;
  const details = title || place || date || collection || description || exposure.length > 0 || camera;

  return (
    <span className={cn("block w-44 sm:w-56 rounded-xl border border-border bg-card text-left text-foreground shadow-2xl overflow-hidden", className)}>
      {/* eslint-disable-next-line @next/next/no-img-element -- resized by Cloudflare or a stored preview, see lib/images.ts */}
      <img src={photo.src} alt="" width={480} height={320} className="block w-full aspect-[3/2] object-cover bg-muted" />
      {details && (
        <span className={cn("block", small ? "px-2 py-1.5 space-y-1" : "p-3 space-y-2")}>
          {(title || place || date) && (
            <span className="block">
              {title && <span className={cn("block font-bold tracking-tight", small ? "text-xs line-clamp-2" : "text-sm truncate")}>{title}</span>}
              {place && <span className="block text-[9px] font-extrabold uppercase tracking-widest text-muted-foreground mt-0.5 truncate">{place}</span>}
              {date && <span className="block text-[11px] font-medium text-foreground/70 mt-0.5">{date}</span>}
            </span>
          )}
          {description && (
            <span className={cn("block text-[11px] leading-snug text-foreground/80 break-words [overflow-wrap:anywhere]", small ? "line-clamp-1" : "line-clamp-2")}>
              {description}
            </span>
          )}
          {exposure.length > 0 && (
            <span className="flex flex-wrap gap-1 text-[10px] font-medium">
              {exposure.map((value) => (
                <span key={value} className="px-1.5 py-0.5 rounded bg-muted text-foreground/80">{value}</span>
              ))}
            </span>
          )}
          {camera && (
            <span className="flex items-center gap-1 text-[10px] text-muted-foreground min-w-0">
              <Camera size={10} className="shrink-0" aria-hidden /> <span className="truncate">{camera}</span>
            </span>
          )}
          {collection && (
            <span className="flex items-center gap-1 text-[10px] text-muted-foreground min-w-0">
              <Folder size={10} className="shrink-0" aria-hidden /> <span className="truncate">{collection}</span>
            </span>
          )}
        </span>
      )}
    </span>
  );
}
