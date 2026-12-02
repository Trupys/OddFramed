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
 * A native <select> stretched invisibly over the whole pill: a click or tap
 * anywhere on it opens the system menu (which closes on an outside tap or
 * Escape), and it works with touch, mouse and keyboard.
 */
export function SortPill<T extends string>({ value, options, onChange, label = "Sort" }: SortPillProps<T>) {
  const current = options.find((o) => o.value === value) ?? options[0];
  return (
    <div className="relative inline-flex items-center gap-1.5 bg-card/60 border border-border/60 rounded-md pl-2.5 pr-7 py-1.5 text-xs text-muted-foreground hover:text-foreground hover:border-border transition-colors shadow-sm cursor-pointer focus-within:ring-2 focus-within:ring-foreground/20">
      <ArrowUpDown size={12} aria-hidden />
      <span className="font-medium text-[11px]" aria-hidden>{label}:</span>
      <span className="text-[11px] font-semibold text-foreground whitespace-nowrap" aria-hidden>
        {current?.label}
      </span>
      <ChevronDown size={12} aria-hidden className="absolute right-2 pointer-events-none" />
      <select
        aria-label={label}
        value={value}
        onChange={(e) => {
          const next = options.find((o) => o.value === e.target.value);
          if (next) onChange(next.value);
        }}
        className="absolute inset-0 w-full h-full opacity-0 cursor-pointer appearance-none text-base"
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  );
}
