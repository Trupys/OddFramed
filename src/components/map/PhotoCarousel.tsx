"use client";

import { useEffect } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import type { ImageData } from "@/types";
import type { MapCardField } from "@/lib/settings-shared";
import { PhotoCard, cardPhoto } from "@/components/map/PhotoCard";

const ARROW =
  "absolute top-1/2 -translate-y-1/2 z-10 inline-flex size-8 items-center justify-center rounded-full border border-border bg-card text-foreground/80 shadow-md transition-colors hover:text-foreground hover:border-foreground/50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground";

/**
 * Photos taken at (almost) the same spot, one card at a time: the same card
 * as a single photo, with arrows on each side. Opens from a group's number
 * on the map when zooming in can't separate them. The arrow keys move too,
 * and Escape closes it.
 */
export function PhotoCarousel({
  photos,
  at,
  onMove,
  onOpen,
  onClose,
  fields,
  collectionTitle,
  below,
  shift,
}: {
  photos: ImageData[];
  at: number;
  onMove: (at: number) => void;
  onOpen: (photo: ImageData) => void;
  onClose: () => void;
  fields: readonly MapCardField[];
  collectionTitle: (slug: string) => string | undefined;
  /** Opens below its group's number instead of above it. */
  below: boolean;
  /** Moved sideways (px) to stay inside the map. */
  shift: number;
}) {
  const count = photos.length;
  const photo = photos[((at % count) + count) % count];
  const step = (by: number) => onMove((((at + by) % count) + count) % count);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "ArrowRight") step(1);
      else if (event.key === "ArrowLeft") step(-1);
      else if (event.key === "Escape") onClose();
      else return;
      event.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  if (!photo) return null;
  return (
    <div
      role="group"
      aria-roledescription="carousel"
      aria-label={`${count} photos taken here`}
      data-map-carousel
      className={cn("absolute left-1/2 animate-pop-in", below ? "top-full mt-2 origin-top" : "bottom-full mb-2 origin-bottom")}
      style={{ translate: `calc(-50% + ${shift}px) 0` }}
    >
      <div className="relative">
        <button
          type="button"
          aria-label={`Open ${photo.title}`}
          onClick={() => onOpen(photo)}
          className="block rounded-xl text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
        >
          <PhotoCard photo={cardPhoto(photo, collectionTitle(photo.collectionSlug))} fields={fields} />
        </button>
        <span
          aria-live="polite"
          className="pointer-events-none absolute top-2 right-2 rounded-full bg-background/85 px-2 py-0.5 text-[10px] font-bold tabular-nums text-foreground shadow-sm backdrop-blur-md"
        >
          {photos.indexOf(photo) + 1} / {count}
        </span>
        <button type="button" aria-label="Previous photo" onClick={() => step(-1)} className={cn(ARROW, "-left-4")}>
          <ChevronLeft size={16} aria-hidden />
        </button>
        <button type="button" aria-label="Next photo" onClick={() => step(1)} className={cn(ARROW, "-right-4")}>
          <ChevronRight size={16} aria-hidden />
        </button>
      </div>
    </div>
  );
}
