"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { CalendarDays, ChevronDown, Layers } from "lucide-react";
import { cn } from "@/lib/utils";
import { MAP_CONTROL } from "@/components/map/MapViewToggle";

/** A collection that has photos on the map. */
export interface MapCollection {
  slug: string;
  title: string;
  /** Its photos with a location. */
  count: number;
}

/** One choice in a map menu: a collection or a year. */
export interface MapFilterOption {
  key: string;
  title: string;
  /** Its photos with a location. */
  count: number;
}

const SAVED_COLLECTIONS = "oddframed-map-hidden-collections";
const SAVED_YEARS = "oddframed-map-hidden-years";

function savedHidden(storageKey: string): string[] {
  try {
    const value = JSON.parse(localStorage.getItem(storageKey) ?? "[]");
    return Array.isArray(value) ? value.filter((key): key is string => typeof key === "string") : [];
  } catch {
    return []; // on the server, or storage switched off
  }
}

/**
 * What a map menu leaves off the map, remembered on this device. Hidden
 * choices are stored (not shown ones), so a new collection or year appears by
 * itself. Whatever shows them must render only in the browser.
 */
function useSavedHidden(storageKey: string): [string[], (hidden: string[]) => void] {
  const [hidden, setHidden] = useState<string[]>(() => savedHidden(storageKey));
  const choose = (next: string[]) => {
    setHidden(next);
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      // private browsing: just don't remember it
    }
  };
  return [hidden, choose];
}

/** The collections left off the main map. */
export const useHiddenCollections = () => useSavedHidden(SAVED_COLLECTIONS);
/** The years left off the main map. */
export const useHiddenYears = () => useSavedHidden(SAVED_YEARS);

/** The year a photo counts under in the year menu ("none" when it has no date taken). */
export const NO_YEAR = "none";
export function photoYear(takenAt: string | null | undefined): string {
  const year = takenAt ? new Date(takenAt).getFullYear() : NaN;
  return Number.isFinite(year) ? String(year) : NO_YEAR;
}

/** The years that photos were taken in, newest first, then "No date". */
export function yearOptions(takenAts: (string | null | undefined)[]): MapFilterOption[] {
  const counts = new Map<string, number>();
  for (const takenAt of takenAts) {
    const year = photoYear(takenAt);
    counts.set(year, (counts.get(year) ?? 0) + 1);
  }
  return [...counts.entries()]
    .sort(([a], [b]) => (a === NO_YEAR ? 1 : b === NO_YEAR ? -1 : Number(b) - Number(a)))
    .map(([key, count]) => ({ key, title: key === NO_YEAR ? "No date" : key, count }));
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
  return (
    <MapFilterMenu
      id="map-collections"
      name="Collections on the map"
      allLabel="All collections"
      noneLabel="No collections"
      plural="collections"
      icon={<Layers size={15} className="shrink-0" aria-hidden />}
      options={collections.map((c) => ({ key: c.slug, title: c.title, count: c.count }))}
      hidden={hidden}
      onChange={onChange}
      className={className}
    />
  );
}

/** The menu beside it: which years the map shows. */
export function YearFilter({
  years,
  hidden,
  onChange,
  className,
}: {
  years: MapFilterOption[];
  hidden: string[];
  onChange: (hidden: string[]) => void;
  className?: string;
}) {
  return (
    <MapFilterMenu
      id="map-years"
      name="Years on the map"
      allLabel="All years"
      noneLabel="No years"
      plural="years"
      icon={<CalendarDays size={15} className="shrink-0" aria-hidden />}
      options={years}
      hidden={hidden}
      onChange={onChange}
      className={className}
    />
  );
}

function MapFilterMenu({
  id,
  name,
  allLabel,
  noneLabel,
  plural,
  icon,
  options,
  hidden,
  onChange,
  className,
}: {
  id: string;
  /** What the menu picks, for screen readers ("Collections on the map"). */
  name: string;
  allLabel: string;
  noneLabel: string;
  plural: string;
  icon: ReactNode;
  options: MapFilterOption[];
  hidden: string[];
  onChange: (hidden: string[]) => void;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const all = useRef<HTMLInputElement>(null);

  const shown = options.filter((o) => !hidden.includes(o.key));
  const allShown = shown.length === options.length;
  const label = allShown
    ? allLabel
    : shown.length === 0
      ? noneLabel
      : shown.length === 1
        ? shown[0].title
        : `${shown.length} ${plural}`;

  // "All …" is half-ticked when only some are shown.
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

  const toggle = (key: string) =>
    onChange(hidden.includes(key) ? hidden.filter((k) => k !== key) : [...hidden, key]);

  return (
    <div ref={root} className={cn("relative min-w-0 max-w-full", className)}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        aria-label={`${name}: ${label}`}
        onClick={() => setOpen((o) => !o)}
        className={cn(MAP_CONTROL, "h-9 max-w-full gap-1.5 px-3 text-xs font-semibold", !allShown && "text-foreground border-foreground/40")}
      >
        {icon}
        <span className="truncate">{label}</span>
        <ChevronDown size={14} className={cn("shrink-0 transition-transform", open && "rotate-180")} aria-hidden />
      </button>
      {open && (
        <div
          id={id}
          role="group"
          aria-label={name}
          className="absolute left-0 top-full mt-2 w-64 max-w-[calc(100vw-1.5rem)] max-h-[min(22rem,calc(var(--stage-h)-5rem))] overflow-y-auto overscroll-contain rounded-xl border border-border bg-card p-1.5 shadow-xl animate-pop-in origin-top-left"
        >
          <label className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm font-semibold hover:bg-muted">
            <input
              ref={all}
              type="checkbox"
              checked={allShown}
              onChange={() => onChange(allShown ? options.map((o) => o.key) : [])}
              className="size-4 shrink-0 accent-foreground"
            />
            {allLabel}
          </label>
          <div className="my-1 border-t border-border/70" />
          {options.map((option) => (
            <label
              key={option.key}
              className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-foreground/85 hover:bg-muted"
            >
              <input
                type="checkbox"
                checked={!hidden.includes(option.key)}
                onChange={() => toggle(option.key)}
                className="size-4 shrink-0 accent-foreground"
              />
              <span className="min-w-0 flex-1 truncate">{option.title}</span>
              <span className="shrink-0 text-xs tabular-nums text-muted-foreground" aria-label={`${option.count} photos`}>
                {option.count}
              </span>
            </label>
          ))}
        </div>
      )}
    </div>
  );
}
