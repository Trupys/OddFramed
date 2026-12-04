"use client";

import { cn } from "@/lib/utils";

/** An on/off switch (the one in Settings). Name it with `labelledBy` (a visible label's id) or `label`. */
export function Switch({
  checked,
  onChange,
  labelledBy,
  label,
  disabled = false,
  className,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  labelledBy?: string;
  label?: string;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-labelledby={labelledBy}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        "relative shrink-0 h-6 w-11 rounded-full border transition-colors disabled:opacity-50",
        checked ? "bg-foreground border-foreground" : "bg-muted border-border",
        className,
      )}
    >
      <span
        className={cn(
          "absolute top-0.5 left-0.5 h-4.5 w-4.5 rounded-full shadow-sm transition-transform",
          checked ? "translate-x-5 bg-background" : "translate-x-0 bg-card border border-border",
        )}
      />
    </button>
  );
}
