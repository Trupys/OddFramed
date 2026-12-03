"use client";

import { Upload } from "lucide-react";
import Link from "next/link";
import { openUploadWindow } from "@/lib/ui-events";

/**
 * Shown over the map when none of the user's photos has a location yet,
 * so a new (or empty) map explains itself.
 */
export function MapEmptyHint({ hasPhotos }: { hasPhotos: boolean }) {
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-6 sm:bottom-10 z-10 flex justify-center px-4">
      <div className="pointer-events-auto max-w-md w-full bg-card/95 backdrop-blur-md border border-border rounded-2xl shadow-xl px-5 py-4 flex flex-col sm:flex-row items-center gap-3 sm:gap-4 text-center sm:text-left">
        <p className="text-sm text-muted-foreground flex-1">
          {hasPhotos ? (
            <>
              None of your photos has a location yet. Open one in{" "}
              <Link href="/collections" className="text-foreground underline">Collections</Link>{" "}
              and use <span className="text-foreground">Pick on Map</span>.
            </>
          ) : (
            "Your map is empty. Upload photos and they appear where they were taken."
          )}
        </p>
        {!hasPhotos && (
          <button
            onClick={openUploadWindow}
            className="shrink-0 px-5 py-2.5 border border-border/80 text-foreground/75 bg-card hover:text-foreground hover:border-foreground/60 transition-colors rounded-full text-xs font-bold uppercase tracking-widest flex items-center gap-2 shadow-sm"
          >
            <Upload size={14} strokeWidth={2.5} /> Upload photos
          </button>
        )}
      </div>
    </div>
  );
}
