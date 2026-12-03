"use client";

import { useEffect, useSyncExternalStore } from "react";
import type { FontChoice, Theme } from "@/lib/settings-shared";

const DARK_QUERY = "(prefers-color-scheme: dark)";

function resolveDark(theme: string | null): boolean {
  return theme === "dark" || (theme === "system" && window.matchMedia(DARK_QUERY).matches);
}

/** Applies a theme right away (before the server has saved it). */
export function applyTheme(theme: Theme) {
  const root = document.documentElement;
  root.setAttribute("data-theme", theme);
  root.classList.toggle("dark", resolveDark(theme));
}

/** Applies a site font right away. */
export function applyFont(font: FontChoice) {
  document.documentElement.setAttribute("data-font", font);
}

/**
 * With the "System" theme, follow the device when it switches between light
 * and dark. Also re-checks when the page swaps theme without a reload (e.g.
 * signing out moves to "system", and React rewrites the class list).
 */
export function useSystemThemeSync() {
  useEffect(() => {
    const media = window.matchMedia(DARK_QUERY);
    const root = document.documentElement;
    const update = () => {
      // toggle() with the value it already has changes nothing, so the
      // observer below never loops.
      if (root.getAttribute("data-theme") === "system") root.classList.toggle("dark", media.matches);
    };
    const observer = new MutationObserver(update);
    observer.observe(root, { attributes: true, attributeFilter: ["data-theme", "class"] });
    media.addEventListener("change", update);
    update();
    return () => {
      observer.disconnect();
      media.removeEventListener("change", update);
    };
  }, []);
}

function subscribe(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  return () => observer.disconnect();
}

/** True while the dark theme is showing (e.g. to pick the dark map style). */
export function useIsDark(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => document.documentElement.classList.contains("dark"),
    () => false,
  );
}
