import type { ReactNode } from "react";
import Link from "next/link";

export interface LegalSection {
  title: string;
  body: ReactNode;
}

/** Plain text pages (Privacy, Terms) in the Settings card style. */
export function LegalPage({ intro, updated, sections }: { intro: ReactNode; updated: string; sections: LegalSection[] }) {
  return (
    <div className="pt-8 sm:pt-12 pb-16 px-4 sm:px-6">
      <article className="mx-auto w-full max-w-2xl bg-card border border-border rounded-xl shadow-sm">
        <header className="px-5 sm:px-8 pt-6 sm:pt-8 pb-5 border-b border-border/70">
          <p className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground">Last updated {updated}</p>
          <div className="mt-3 text-sm text-foreground/80 leading-relaxed">{intro}</div>
        </header>
        <div className="px-5 sm:px-8 py-6 sm:py-8 space-y-7">
          {sections.map((section) => (
            <section key={section.title} aria-labelledby={`legal-${slug(section.title)}`}>
              <h2 id={`legal-${slug(section.title)}`} className="text-sm font-bold uppercase tracking-widest text-foreground">
                {section.title}
              </h2>
              <div className="mt-2.5 space-y-2.5 text-sm text-muted-foreground leading-relaxed [&_a]:text-foreground [&_a]:underline [&_a]:underline-offset-2 [&_li]:pl-1 [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:space-y-1.5 [&_strong]:text-foreground [&_strong]:font-semibold">
                {section.body}
              </div>
            </section>
          ))}
        </div>
        <footer className="px-5 sm:px-8 py-4 border-t border-border/70 flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted-foreground">
          <Link href="/privacy" className="hover:text-foreground transition-colors">Privacy</Link>
          <Link href="/terms" className="hover:text-foreground transition-colors">Terms</Link>
          <Link href="/" className="hover:text-foreground transition-colors">Back to OddFramed</Link>
        </footer>
      </article>
    </div>
  );
}

function slug(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

export const INSTAGRAM_URL = "https://www.instagram.com/oddframed";
