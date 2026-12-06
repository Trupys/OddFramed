"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronDown, Layers } from "lucide-react";
import { cn } from "@/lib/utils";
import { MAP_CONTROL } from "@/components/map/MapViewToggle";

/** A collection that has photos on the map. */
export interface MapCollection {
  slug: string;
  title: string;
  /** Its photos with a location. */
  count: number;
}

const SAVED = "oddframed-map-hidden-collections";

function savedHidden(): string[] {
  try {
    const value = JSON.parse(localStorage.getItem(SAVED) ?? "[]");
    return Array.isArray(value) ? value.filter((slug): slug is string => typeof slug === "string") : [];
  } catch {
    return []; // on the server, or storage switched off
  }
}

/**
 * The collections left off the main map, remembered on this device. Hidden
 * ones are stored (not shown ones), so a new collection appears by itself.
 * Whatever shows them must render only in the browser.
 */
export function useHiddenCollections(): [string[], (hidden: string[]) => void] {
  const [hidden, setHidden] = useState<string[]>(savedHidden);
  const choose = (next: string[]) => {
    setHidden(next);
    try {
      localStorage.setItem(SAVED, JSON.stringify(next));
    } catch {
      // private browsing: just don't remember it
    }
  };
  return [hidden, choose];
}

/** The menu on the main map's top-left corner: which collections it shows. */
export function CollectionFilter({
  collections,
  hidden,
  onChange,
  className,
}: {
  collections: MapCollection[];
  hidden: string[];
  onChange: (hidden: string[]) => void;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const all = useRef<HTMLInputElement>(null);

  const shown = collections.filter((c) => !hidden.includes(c.slug));
  const allShown = shown.length === collections.length;
  const label = allShown
    ? "All collections"
    : shown.length === 0
      ? "No collections"
      : shown.length === 1
        ? shown[0].title
        : `${shown.length} collections`;

  // "All collections" is half-ticked when only some are shown.
  useEffect(() => {
    if (all.current) all.current.indeterminate = !allShown && shown.length > 0;
  }, [allShown, shown.length, open]);

  // Pressing anywhere else or Escape closes the list.
  useEffect(() => {
    if (!open) return;
    const away = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", away);
    window.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", away);
      window.removeEventListener("keydown", escape);
    };
  }, [open]);

  const toggle = (slug: string) =>
    onChange(hidden.includes(slug) ? hidden.filter((s) => s !== slug) : [...hidden, slug]);

  return (
    <div ref={root} className={cn("max-w-[calc(100%-6rem)]", className)}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls="map-collections"
        aria-label={`Collections on the map: ${label}`}
        onClick={() => setOpen((o) => !o)}
        className={cn(MAP_CONTROL, "h-9 max-w-full gap-1.5 px-3 text-xs font-semibold", !allShown && "text-foreground border-foreground/40")}
      >
        <Layers size={15} className="shrink-0" aria-hidden />
        <span className="truncate">{label}</span>
        <ChevronDown size={14} className={cn("shrink-0 transition-transform", open && "rotate-180")} aria-hidden />
      </button>
      {open && (
        <div
          id="map-collections"
          role="group"
          aria-label="Collections on the map"
          className="absolute left-0 top-full mt-2 w-64 max-w-[calc(100vw-1.5rem)] max-h-[min(22rem,calc(var(--stage-h)-5rem))] overflow-y-auto overscroll-contain rounded-xl border border-border bg-card p-1.5 shadow-xl animate-pop-in origin-top-left"
        >
          <label className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm font-semibold hover:bg-muted">
            <input
              ref={all}
              type="checkbox"
              checked={allShown}
              onChange={() => onChange(allShown ? collections.map((c) => c.slug) : [])}
              className="size-4 shrink-0 accent-foreground"
            />
            All collections
          </label>
          <div className="my-1 border-t border-border/70" />
          {collections.map((collection) => (
            <label
              key={collection.slug}
              className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-foreground/85 hover:bg-muted"
            >
              <input
                type="checkbox"
                checked={!hidden.includes(collection.slug)}
                onChange={() => toggle(collection.slug)}
                className="size-4 shrink-0 accent-foreground"
              />
              <span className="min-w-0 flex-1 truncate">{collection.title}</span>
              <span className="shrink-0 text-xs tabular-nums text-muted-foreground" aria-label={`${collection.count} photos`}>
                {collection.count}
              </span>
            </label>
          ))}
        </div>
      )}
    </div>
  );
}
