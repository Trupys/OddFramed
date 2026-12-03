"use client";

import { useEffect, useState, type MouseEvent } from "react";

const SETTINGS_SECTIONS = [
  { id: "profile", label: "Profile" },
  { id: "appearance", label: "Appearance" },
  { id: "camera-bag", label: "Camera bag" },
  { id: "uploads", label: "Uploads" },
  { id: "account", label: "Plan & account" },
] as const;

const DOT =
  "relative z-10 h-[11px] w-[11px] shrink-0 rounded-full border-2 border-border bg-background transition-colors duration-300 group-hover:border-foreground/50 group-aria-[current]:border-foreground group-aria-[current]:bg-foreground";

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

/**
 * The Settings sections as dots on a line, with the one being read
 * highlighted. On large screens a list on the left that stays in view while
 * the page scrolls; on smaller ones a row above the sections. Clicking glides
 * to that section.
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

  const link = (id: string, index: number) => ({
    href: `#${id}`,
    "aria-current": index === active ? ("location" as const) : undefined,
    onClick: (event: MouseEvent<HTMLAnchorElement>) => go(event, id),
  });

  return (
    <div>
      <nav aria-label="Settings sections" className="lg:hidden mb-6">
        <ol className="relative grid grid-cols-5">
          <span aria-hidden className="absolute top-[5px] left-[10%] right-[10%] h-px bg-border" />
          <span
            aria-hidden
            className="absolute top-[5px] left-[10%] h-px bg-foreground transition-[width] duration-300"
            style={{ width: `${active * 20}%` }}
          />
          {SETTINGS_SECTIONS.map(({ id, label }, index) => (
            <li key={id} className="min-w-0">
              <a
                {...link(id, index)}
                className="group flex flex-col items-center gap-1.5 text-center text-[10px] leading-tight font-semibold text-muted-foreground hover:text-foreground aria-[current]:text-foreground transition-colors"
              >
                <span aria-hidden className={DOT} />
                <span className="text-balance">{label}</span>
              </a>
            </li>
          ))}
        </ol>
      </nav>

      {/* Fixed rather than sticky: the page's body is its own scroll box, which
          stops sticky elements. With no left/right set, it keeps its place in
          the left column. */}
      <nav aria-label="Settings sections" className="hidden lg:block fixed top-[calc(var(--header-h)+3.75rem)] w-40">
        <ol className="relative">
          <span aria-hidden className="absolute left-[5px] top-4 bottom-4 w-px bg-border" />
          <span
            aria-hidden
            className="absolute left-[5px] top-4 w-px bg-foreground transition-[height] duration-300"
            style={{ height: `${active * 2}rem` }}
          />
          {SETTINGS_SECTIONS.map(({ id, label }, index) => (
            <li key={id}>
              <a
                {...link(id, index)}
                className="group flex items-center gap-3 h-8 text-xs font-semibold whitespace-nowrap text-muted-foreground hover:text-foreground aria-[current]:text-foreground transition-colors"
              >
                <span aria-hidden className={DOT} />
                {label}
              </a>
            </li>
          ))}
        </ol>
      </nav>
    </div>
  );
}
