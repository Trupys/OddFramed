"use client";

import { useState } from "react";
import { usePathname } from "next/navigation";
import { Upload } from "lucide-react";
import { CollectionOption, ImageData } from "@/types";
import { Gallery } from "@/components/gallery/Gallery";
import { SortPill } from "@/components/ui/SortPill";
import { openUploadWindow } from "@/lib/ui-events";

export type PhotoSort = "newest" | "oldest" | "title" | "camera";

const SORT_OPTIONS: { value: PhotoSort; label: string }[] = [
  { value: "newest", label: "Newest First" },
  { value: "oldest", label: "Oldest First" },
  { value: "title", label: "Title (A-Z)" },
  { value: "camera", label: "Camera Model" },
];

interface SingleCollectionClientProps {
  initialImages: ImageData[];
  sort: PhotoSort;
  collections: CollectionOption[];
  gear?: { cameras: string[]; lenses: string[] };
}

/** When the photo was taken, falling back to when it was uploaded. */
function photoTime(image: ImageData): number {
  return Date.parse(image.takenAt || image.createdAt) || 0;
}

export function SingleCollectionClient({ initialImages, sort: initialSort, collections, gear }: SingleCollectionClientProps) {
  const pathname = usePathname();
  // Sorting happens right here in the browser (instantly); the address bar is
  // updated too, so a reload or a shared link keeps the same order.
  const [sort, setSort] = useState<PhotoSort>(initialSort);
  const changeSort = (next: PhotoSort) => {
    setSort(next);
    window.history.replaceState(window.history.state, "", next === "newest" ? pathname : `${pathname}?sort=${next}`);
  };

  const sortedImages = [...initialImages].sort((a, b) => {
    if (sort === "oldest") {
      return photoTime(a) - photoTime(b);
    }
    if (sort === "title") {
      return a.title.localeCompare(b.title);
    }
    if (sort === "camera") {
      // Photos without a camera go last.
      const ca = a.metadata.camera, cb = b.metadata.camera;
      if (!ca !== !cb) return ca ? -1 : 1;
      return ca.localeCompare(cb) || photoTime(b) - photoTime(a);
    }
    // Default: newest
    return photoTime(b) - photoTime(a);
  });

  if (initialImages.length === 0) {
    return (
      <div className="max-w-7xl mx-auto px-4 md:px-8">
        <div className="min-h-[50dvh] bg-muted/30 border border-dashed border-border/70 rounded-md flex flex-col items-center justify-center gap-5 p-8 text-center shadow-inner">
          <span className="text-sm font-bold uppercase tracking-widest text-muted-foreground/60">
            Empty Collection
          </span>
          <p className="text-sm text-muted-foreground max-w-sm">
            No photos here yet. Upload some and they&apos;ll be added to this collection.
          </p>
          <button
            onClick={openUploadWindow}
            className="px-5 py-2.5 border border-border/80 text-foreground/80 hover:text-foreground bg-card/30 hover:bg-muted/50 hover:border-foreground/60 transition-all rounded-full text-xs font-bold uppercase tracking-widest flex items-center gap-2 shadow-sm"
          >
            <Upload size={14} strokeWidth={2.5} /> Upload photos
          </button>
        </div>
      </div>
    );
  }

  return (
    <div>
      {/* Nothing to sort with a single photo. */}
      {sortedImages.length > 1 && (
        <div className="flex justify-end mb-6 px-4 md:px-8 max-w-7xl mx-auto">
          <SortPill
            value={sort}
            options={SORT_OPTIONS}
            onChange={changeSort}
          />
        </div>
      )}
      <Gallery images={sortedImages} collections={collections} gear={gear} />
    </div>
  );
}
