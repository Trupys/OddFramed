// Settings definitions shared by the server and the browser.

export const THEMES = ["light", "dark", "system"] as const;
export type Theme = (typeof THEMES)[number];

export const FONTS = [
  { id: "signature", label: "Signature", description: "The original OddFramed lettering", cssVar: "--font-chelsea" },
  { id: "clean", label: "Clean", description: "A calm, modern sans-serif", cssVar: "--font-inter" },
  { id: "editorial", label: "Editorial", description: "A classic magazine serif", cssVar: "--font-fraunces" },
  { id: "typewriter", label: "Typewriter", description: "Monospaced, like a contact sheet", cssVar: "--font-plex-mono" },
] as const;
export type FontChoice = (typeof FONTS)[number]["id"];
export const FONT_IDS = FONTS.map((f) => f.id) as FontChoice[];

export interface UserSettings {
  displayName: string | null;
  /** Public URL of the custom profile photo, if one was uploaded. */
  avatarUrl: string | null;
  theme: Theme;
  font: FontChoice;
  cameras: string[];
  lenses: string[];
  /** Collection slug that new uploads go to, or null for "New Collection". */
  defaultCollection: string | null;
  /** Remove GPS from the stored photo files (the map location is kept). */
  stripLocation: boolean;
}

export const DEFAULT_SETTINGS: UserSettings = {
  displayName: null,
  avatarUrl: null,
  theme: "light",
  font: "signature",
  cameras: [],
  lenses: [],
  defaultCollection: null,
  stripLocation: true,
};

export const GEAR_NAME_MAX = 80;
export const MAX_CAMERAS = 100;
export const MAX_LENSES = 200;
export const DISPLAY_NAME_MAX = 60;

/** Trims and collapses spaces; null if nothing is left or it's too long. */
export function cleanGearName(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const name = value.replace(/\s+/g, " ").trim();
  return name && name.length <= GEAR_NAME_MAX ? name : null;
}

/** A list of unique (case-insensitive) gear names, in the given order. */
export function uniqueGear(names: unknown[], max: number): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of names) {
    const name = cleanGearName(raw);
    if (!name || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    out.push(name);
    if (out.length >= max) break;
  }
  return out;
}

/** Inline script for <head>: applies "system" theme before the page paints (no flash). */
export const THEME_SCRIPT = `(function(){try{var d=document.documentElement;var t=d.getAttribute("data-theme");var dark=t==="dark"||(t==="system"&&window.matchMedia("(prefers-color-scheme: dark)").matches);d.classList.toggle("dark",dark);}catch(e){}})();`;
