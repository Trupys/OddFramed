import { Loader2 } from "lucide-react";

/** Shown instantly while a page's data loads, instead of a frozen screen. */
export default function Loading() {
  return (
    <div className="min-h-(--stage-h) flex items-center justify-center" role="status" aria-live="polite">
      <Loader2 className="animate-spin text-muted-foreground/60" size={28} strokeWidth={1.5} aria-hidden />
      <span className="sr-only">Loading…</span>
    </div>
  );
}
