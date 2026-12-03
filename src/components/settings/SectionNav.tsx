"use client";

import { useEffect, useState, type MouseEvent } from "react";
import { Camera, CreditCard, Map as MapIcon, Palette, Upload, User, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

const SETTINGS_SECTIONS: { id: string; label: string; icon: LucideIcon }[] = [
  { id: "profile", label: "Profile", icon: User },
  { id: "appearance", label: "Appearance", icon: Palette },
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

/**
 * The Settings sections as icons on a line, filled up to the one being read.
 * From tablets up, a column on the left that stays in view while the page
 * scrolls (labels beside the icons on large screens); on phones, a row above
 * the sections. Clicking glides to that section.
 */
export function SectionNav() {
  const active = useActiveSection();

  const go = (event: MouseEvent<HTMLAnchorElement>, id: string) => {
    const target = document.getElementById(id);
    if (!target) return;
    event.preventDefault();
    const smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    target.scrollIntoView({ behavior: smooth ? "smooth" : "auto", block: "start" });
    window.history.replaceState(window.history.state, "", `#${id}`);
  };

  const link = (id: string, label: string, index: number) => ({
    href: `#${id}`,
    title: label,
    "aria-current": index === active ? ("location" as const) : undefined,
    onClick: (event: MouseEvent<HTMLAnchorElement>) => go(event, id),
  });

  return (
    <div>
      <nav aria-label="Settings sections" className="md:hidden mb-6">
        <ol className="relative grid grid-cols-6">
          <span aria-hidden className="absolute top-[13px] left-[calc(100%/12)] right-[calc(100%/12)] h-0.5 rounded-full bg-border" />
          <span
            aria-hidden
            className="absolute top-[13px] left-[calc(100%/12)] h-0.5 rounded-full bg-foreground transition-[width] duration-300"
            style={{ width: `calc(100% / 6 * ${active})` }}
          />
          {SETTINGS_SECTIONS.map(({ id, label, icon }, index) => (
            <li key={id} className="min-w-0">
              <a
                {...link(id, label, index)}
                className="group flex flex-col items-center gap-1.5 text-center text-[10px] leading-tight font-semibold text-muted-foreground hover:text-foreground aria-[current]:text-foreground transition-colors"
              >
                <Node icon={icon} index={index} active={active} />
                <span className="text-balance">{label}</span>
              </a>
            </li>
          ))}
        </ol>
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
            className="absolute left-[13px] top-[calc(var(--step)/2)] w-0.5 rounded-full bg-foreground transition-[height] duration-300"
            style={{ height: `calc(var(--step) * ${active})` }}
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
