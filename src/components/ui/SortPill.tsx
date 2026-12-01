"use client";

import { ArrowUpDown, ChevronDown } from "lucide-react";

interface SortPillProps<T extends string> {
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
  label?: string;
}

/**
 * The small "Sort: …" control above the collections grid and photo galleries.
 * A native <select>, so it opens and closes like any system menu (closes on an
 * outside tap or Escape) and works with touch, mouse and keyboard.
 */
export function SortPill<T extends string>({ value, options, onChange, label = "Sort" }: SortPillProps<T>) {
  return (
    <label className="relative inline-flex items-center gap-1.5 bg-card/60 border border-border/60 rounded-md pl-2.5 pr-7 py-1.5 text-xs text-muted-foreground hover:text-foreground hover:border-border transition-colors shadow-sm cursor-pointer focus-within:ring-2 focus-within:ring-foreground/20">
      <ArrowUpDown size={12} aria-hidden />
      <span className="font-medium text-[11px]">{label}:</span>
      <select
        value={value}
        onChange={(e) => {
          const next = options.find((o) => o.value === e.target.value);
          if (next) onChange(next.value);
        }}
        className="appearance-none bg-transparent text-[11px] font-semibold text-foreground outline-none cursor-pointer"
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <ChevronDown size={12} aria-hidden className="absolute right-2 pointer-events-none" />
    </label>
  );
}
