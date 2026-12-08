"use client";

import { useEffect, useRef, useState } from "react";
import { MapPin } from "lucide-react";
import { cn } from "@/lib/utils";

export type Device = "iphone" | "android" | "computer";

/** Which steps to show first. Only call in the browser (the upload window is browser-only). */
export function detectDevice(): Device {
  const ua = typeof navigator === "undefined" ? "" : navigator.userAgent;
  // iPads ask for desktop sites, so they say "Macintosh": a touch screen gives them away.
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && typeof navigator !== "undefined" && navigator.maxTouchPoints > 1)) return "iphone";
  if (/Android/.test(ua)) return "android";
  return "computer";
}

/** The one step people miss most, shown under "Choose photos" on phones. */
export const QUICK_TIP: Record<Device, string | null> = {
  iphone: "iPhone: in the photo picker, tap Options at the top and turn on Location.",
  android: "Android: when the photo picker asks, allow it to include location info.",
  computer: null,
};

const DEVICES: { id: Device; label: string }[] = [
  { id: "iphone", label: "iPhone" },
  { id: "android", label: "Android" },
  { id: "computer", label: "Computer" },
];

const STEPS: Record<Device, string[]> = {
  iphone: [
    "Let the Camera save where photos are taken: Settings → Privacy & Security → Location Services → Camera → While Using the App.",
    "When you choose photos here, tap Options at the top of the photo picker and turn on Location. Without it, iPhones send photos without their location.",
    "Choose photos from your library. A photo taken with “Take Photo” from this window arrives without a location.",
  ],
  android: [
    "Let the Camera save where photos are taken: in the Camera app's settings, turn on Location tags (also called Save location).",
    "When the photo picker asks whether to include location info, allow it. Android removes it otherwise.",
    "Still no location? Try choosing the photos with Files (or Browse) instead of the photo picker.",
  ],
  computer: [
    "Upload the original files, as they came from the phone or camera. Edited copies and photos sent through chat apps often lose their location.",
    "From Photos on a Mac: File → Export → Export Unmodified Original, or turn on Location information in the export options.",
    "From Google Photos or iCloud, download the original photos rather than shared copies.",
  ],
};

/**
 * How to keep a photo's location so the map can read it, for the device in
 * use first. Shown over the upload window, like its other questions.
 */
export function LocationHelp({ onClose }: { onClose: () => void }) {
  const [device, setDevice] = useState<Device>(detectDevice);
  const card = useRef<HTMLDivElement>(null);
  // Focus the guide itself, from its top: focusing "Got it" scrolled a phone
  // straight past the title and the device tabs.
  useEffect(() => card.current?.focus({ preventScroll: true }), []);
  return (
    // The whole screen (the upload window can be short), above the upload window.
    <div
      className="fixed inset-0 z-[110] bg-background/80 backdrop-blur-sm flex items-center justify-center p-4 sm:p-6 animate-fade-in"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={card}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="location-help-title"
        className="bg-card border border-border rounded-xl shadow-2xl p-6 sm:p-8 max-w-md w-full max-h-full overflow-y-auto flex flex-col outline-none"
      >
        <div className="w-12 h-12 bg-muted text-foreground rounded-full flex items-center justify-center mb-4 self-center">
          <MapPin size={24} aria-hidden />
        </div>
        <h3 id="location-help-title" className="text-xl font-bold tracking-tight text-center mb-1">
          Keep the location in your photos
        </h3>
        <p className="text-sm text-muted-foreground text-center mb-5 leading-relaxed">
          Photos land on your map by themselves when the location is saved in the file.
        </p>
        <div role="tablist" aria-label="Device" className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-muted mb-4">
          {DEVICES.map((d) => (
            <button
              key={d.id}
              type="button"
              role="tab"
              aria-selected={device === d.id}
              onClick={() => setDevice(d.id)}
              className={cn(
                "rounded-md px-2 py-1.5 text-xs font-semibold transition-colors",
                device === d.id ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {d.label}
            </button>
          ))}
        </div>
        <ol role="tabpanel" className="space-y-3 mb-5">
          {STEPS[device].map((step, i) => (
            <li key={i} className="flex gap-3 text-sm leading-relaxed text-foreground/85">
              <span className="shrink-0 w-5 h-5 mt-0.5 rounded-full bg-muted text-[11px] font-bold flex items-center justify-center" aria-hidden>
                {i + 1}
              </span>
              <span>{step}</span>
            </li>
          ))}
        </ol>
        <p className="text-xs text-muted-foreground leading-relaxed mb-5">
          A photo without a location can still go on the map: open it here and move the map to the spot, or place them all one by one.
        </p>
        <button
          type="button"
          onClick={onClose}
          className="w-full py-2.5 rounded-lg bg-foreground text-background font-medium hover:opacity-90 transition-opacity"
        >
          Got it
        </button>
      </div>
    </div>
  );
}
