"use client";

import { useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { Search, Upload, X } from "lucide-react";
import { CollectionOption, ImageData } from "@/types";
import { Gallery, type GalleryHandle } from "@/components/gallery/Gallery";
import { GlobeMap } from "@/components/map/GlobeMap";
import { SortPill } from "@/components/ui/SortPill";
import { openUploadWindow } from "@/lib/ui-events";
import type { MapCardField, MapPinSize } from "@/lib/settings-shared";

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
  /** The map's photo cards and photo size, from Settings -> Map. */
  map: { cardFields: MapCardField[]; pinSize: MapPinSize };
}

/** When the photo was taken, falling back to when it was uploaded. */
function photoTime(image: ImageData): number {
  return Date.parse(image.takenAt || image.createdAt) || 0;
}

/** Distinct non-empty values, sorted, for a filter menu. */
function distinct(values: string[]): string[] {
  return [...new Set(values.filter(Boolean))].sort((a, b) => a.localeCompare(b));
}

export function SingleCollectionClient({ initialImages, sort: initialSort, collections, gear, map }: SingleCollectionClientProps) {
  const pathname = usePathname();
  const gallery = useRef<GalleryHandle>(null);
  const [query, setQuery] = useState("");
  const [camera, setCamera] = useState("all");
  const [lens, setLens] = useState("all");
  const cameras = distinct(initialImages.map((i) => i.metadata.camera));
  const lenses = distinct(initialImages.map((i) => i.metadata.lens));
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

  // Search title, description, place, camera and lens; then the menus.
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const visibleImages = sortedImages.filter((image) => {
    if (camera !== "all" && image.metadata.camera !== camera) return false;
    if (lens !== "all" && image.metadata.lens !== lens) return false;
    if (!words.length) return true;
    const text = [image.title, image.description, image.place, image.metadata.camera, image.metadata.lens].join(" ").toLowerCase();
    return words.every((word) => text.includes(word));
  });
  const filtering = words.length > 0 || camera !== "all" || lens !== "all";
  const clearFilters = () => {
    setQuery("");
    setCamera("all");
    setLens("all");
  };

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
            className="px-5 py-2.5 border border-border/80 text-foreground/80 hover:text-foreground hover:border-foreground/60 transition-colors rounded-full text-xs font-bold uppercase tracking-widest flex items-center gap-2"
          >
            <Upload size={14} strokeWidth={2.5} /> Upload photos
          </button>
        </div>
      </div>
    );
  }

  return (
    <div>
      {/* Where this collection's photos were taken (those the search shows). */}
      {initialImages.some((image) => image.location) && (
        <div className="px-4 md:px-8 max-w-7xl mx-auto mb-6">
          <div className="h-[clamp(11rem,32svh,18rem)] rounded-sm border border-border/60 bg-muted/30 overflow-hidden shadow-sm">
            <GlobeMap
              compact
              images={visibleImages}
              cardFields={map.cardFields}
              pinSize={map.pinSize}
              onOpen={(image) => gallery.current?.open(image.id)}
            />
          </div>
        </div>
      )}
      {/* Nothing to search, filter or sort with a single photo. */}
      {sortedImages.length > 1 && (
        <div className="flex flex-wrap items-center justify-between gap-2 mb-6 px-4 md:px-8 max-w-7xl mx-auto">
          <label className="relative flex items-center min-w-0 w-full sm:w-64">
            <Search size={12} aria-hidden className="absolute left-2.5 text-muted-foreground pointer-events-none" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search this collection"
              aria-label="Search this collection"
              className="w-full h-[30px] pl-7 pr-2.5 bg-transparent border border-border/60 rounded-md text-[11px] text-foreground placeholder:text-muted-foreground outline-none hover:border-border focus:border-foreground/40 focus:ring-2 focus:ring-foreground/10 transition-colors"
            />
          </label>
          <div className="flex flex-wrap items-center justify-end gap-2 ml-auto">
            {cameras.length > 1 && (
              <SortPill
                label="Camera"
                value={camera}
                options={[{ value: "all", label: "All" }, ...cameras.map((c) => ({ value: c, label: c }))]}
                onChange={setCamera}
              />
            )}
            {lenses.length > 1 && (
              <SortPill
                label="Lens"
                value={lens}
                options={[{ value: "all", label: "All" }, ...lenses.map((l) => ({ value: l, label: l }))]}
                onChange={setLens}
              />
            )}
            <SortPill value={sort} options={SORT_OPTIONS} onChange={changeSort} />
          </div>
        </div>
      )}
      {filtering && visibleImages.length === 0 ? (
        <div className="max-w-7xl mx-auto px-4 md:px-8">
          <div className="min-h-[30dvh] border border-dashed border-border/70 rounded-md flex flex-col items-center justify-center gap-4 p-8 text-center">
            <p className="text-sm text-muted-foreground">No photos match.</p>
            <button
              onClick={clearFilters}
              className="px-4 py-2 border border-border/80 text-foreground/80 hover:text-foreground hover:border-foreground/60 transition-all rounded-full text-xs font-bold uppercase tracking-widest flex items-center gap-1.5"
            >
              <X size={13} aria-hidden /> Clear search
            </button>
          </div>
        </div>
      ) : (
        <Gallery ref={gallery} images={visibleImages} collections={collections} gear={gear} />
      )}
    </div>
  );
}
