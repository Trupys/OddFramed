"use client";

import { useEffect, useRef, useState, type MouseEvent } from "react";
import { Camera, CreditCard, Map as MapIcon, Palette, Upload, User, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * `wrap`: the label with a soft hyphen where it may break on the smallest
 * phones (below 390 px), where a long word is wider than its column.
 */
const SETTINGS_SECTIONS: { id: string; label: string; wrap?: string; icon: LucideIcon }[] = [
  { id: "profile", label: "Profile", icon: User },
  { id: "appearance", label: "Appearance", wrap: "Appear\u00ADance", icon: Palette },
  { id: "map", label: "Map", icon: MapIcon },
  { id: "camera-bag", label: "Camera bag", icon: Camera },
  { id: "uploads", label: "Uploads", icon: Upload },
  { id: "account", label: "Plan & account", icon: CreditCard },
];

/** The section being read: the last one whose top has passed a line a third of the way down the screen. */
function useActiveSection(): number {
  const [active, setActive] = useState(0);
  useEffect(() => {
    const sections = SETTINGS_SECTIONS.map(({ id }) => document.getElementById(id));
    let frame = 0;
    const update = () => {
      frame = 0;
      const line = window.innerHeight / 3;
      let index = 0;
      sections.forEach((section, i) => {
        if (section && section.getBoundingClientRect().top <= line) index = i;
      });
      // Scrolled to the end: the last section, even if it's too short to reach the line.
      if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2) index = sections.length - 1;
      setActive(index);
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
    };
  }, []);
  return active;
}

/** A section's icon on the line: filled for the one being read, outlined in black for those above it. */
function Node({ icon: Icon, index, active }: { icon: LucideIcon; index: number; active: number }) {
  return (
    <span
      aria-hidden
      className={cn(
        "relative z-10 flex size-7 shrink-0 items-center justify-center rounded-full border-2 transition-colors duration-300",
        index === active
          ? "border-foreground bg-foreground text-background"
          : index < active
            ? "border-foreground bg-background text-foreground"
            : "border-border bg-background text-muted-foreground group-hover:border-foreground/50 group-hover:text-foreground",
      )}
    >
      <Icon size={13} strokeWidth={2.25} />
    </span>
  );
}

/** Share of the line filled up to the section being read, for scaleX/scaleY (smoother than resizing it). */
const filled = (active: number) => active / (SETTINGS_SECTIONS.length - 1);

/** True once an element has scrolled up out of view. */
function useScrolledPast() {
  const ref = useRef<HTMLElement>(null);
  const [past, setPast] = useState(false);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new IntersectionObserver(([entry]) => setPast(!entry.isIntersecting && entry.boundingClientRect.top < 0));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [ref, past] as const;
}

/**
 * The Settings sections as icons on a line, filled up to the one being read.
 * From tablets up, a column on the left that stays in view while the page
 * scrolls (labels beside the icons on large screens). On phones, a row above
 * the sections; once it scrolls away, a slim bar with the icons and the
 * current section's name slides in at the top of the screen. Clicking glides
 * to that section.
 */
export function SectionNav() {
  const active = useActiveSection();
  const [rowRef, scrolledPast] = useScrolledPast();

  const go = (event: MouseEvent<HTMLAnchorElement>, id: string) => {
    const target = document.getElementById(id);
    if (!target) return;
    event.preventDefault();
    const smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    target.scrollIntoView({ behavior: smooth ? "smooth" : "auto", block: "start" });
    window.history.replaceState(null, "", `#${id}`);
  };

  const link = (id: string, label: string, index: number) => ({
    href: `#${id}`,
    title: label,
    "aria-current": index === active ? ("location" as const) : undefined,
    onClick: (event: MouseEvent<HTMLAnchorElement>) => go(event, id),
  });

  return (
    <div>
      <nav ref={rowRef} aria-label="Settings sections" className="md:hidden mb-6">
        <ol className="relative grid grid-cols-6">
          <span aria-hidden className="absolute top-[13px] left-[calc(100%/12)] right-[calc(100%/12)] h-0.5 rounded-full bg-border" />
          <span
            aria-hidden
            className="absolute top-[13px] left-[calc(100%/12)] right-[calc(100%/12)] h-0.5 rounded-full bg-foreground origin-left transition-transform duration-300 ease-out"
            style={{ transform: `scaleX(${filled(active)})` }}
          />
          {SETTINGS_SECTIONS.map(({ id, label, wrap, icon }, index) => (
            <li key={id} className="min-w-0">
              <a
                {...link(id, label, index)}
                aria-label={label}
                className="group flex flex-col items-center gap-1.5 text-center text-[10px] leading-tight font-semibold text-muted-foreground hover:text-foreground aria-[current]:text-foreground transition-colors"
              >
                <Node icon={icon} index={index} active={active} />
                <span className="text-balance hyphens-none max-[389px]:hyphens-manual">{wrap ?? label}</span>
              </a>
            </li>
          ))}
        </ol>
      </nav>

      {/* Phones, once the row above has scrolled away. Fixed rather than
          sticky (see below); moved with a transform, so it glides smoothly. */}
      <nav
        aria-label="Settings sections"
        inert={!scrolledPast}
        className={cn(
          "md:hidden fixed inset-x-0 top-0 z-40 border-b bg-background pt-[env(safe-area-inset-top)] transition-[translate,visibility] duration-300 ease-out motion-reduce:transition-none",
          scrolledPast ? "translate-y-0" : "invisible -translate-y-full",
        )}
      >
        <div className="flex items-center gap-3 h-13 px-4 max-w-3xl mx-auto">
          <span aria-hidden className="min-w-0 flex-1 truncate text-xs font-semibold text-foreground">
            {SETTINGS_SECTIONS[active].label}
          </span>
          <ol className="relative flex shrink-0 items-center gap-1">
            <span aria-hidden className="absolute top-1/2 -mt-px left-3.5 right-3.5 h-0.5 rounded-full bg-border" />
            <span
              aria-hidden
              className="absolute top-1/2 -mt-px left-3.5 right-3.5 h-0.5 rounded-full bg-foreground origin-left transition-transform duration-300 ease-out"
              style={{ transform: `scaleX(${filled(active)})` }}
            />
            {SETTINGS_SECTIONS.map(({ id, label, icon }, index) => (
              <li key={id}>
                <a {...link(id, label, index)} aria-label={label} className="group flex">
                  <Node icon={icon} index={index} active={active} />
                </a>
              </li>
            ))}
          </ol>
        </div>
      </nav>

      {/* Fixed rather than sticky: the page's body is its own scroll box, which
          stops sticky elements. With no left/right set, it keeps its place in
          the left column. --step is the height of one section's row. */}
      <nav
        aria-label="Settings sections"
        className="hidden md:block fixed top-[calc(var(--header-h)+3.375rem)] w-8 lg:w-44 [--step:3rem] [@media(max-height:500px)]:top-[calc(var(--header-h)+1rem)] [@media(max-height:500px)]:[--step:2.25rem]"
      >
        <ol className="relative">
          <span aria-hidden className="absolute left-[13px] top-[calc(var(--step)/2)] bottom-[calc(var(--step)/2)] w-0.5 rounded-full bg-border" />
          <span
            aria-hidden
            className="absolute left-[13px] top-[calc(var(--step)/2)] bottom-[calc(var(--step)/2)] w-0.5 rounded-full bg-foreground origin-top transition-transform duration-300 ease-out"
            style={{ transform: `scaleY(${filled(active)})` }}
          />
          {SETTINGS_SECTIONS.map(({ id, label, icon }, index) => (
            <li key={id}>
              <a
                {...link(id, label, index)}
                className="group flex items-center gap-3 h-(--step) text-xs font-semibold whitespace-nowrap text-muted-foreground hover:text-foreground aria-[current]:text-foreground transition-colors"
              >
                <Node icon={icon} index={index} active={active} />
                <span className="sr-only lg:not-sr-only">{label}</span>
              </a>
            </li>
          ))}
        </ol>
      </nav>
    </div>
  );
}
