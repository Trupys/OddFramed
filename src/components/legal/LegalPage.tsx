import type { ReactNode } from "react";
import Link from "next/link";
import { breadcrumbData, PUBLIC_PAGES } from "@/lib/site";
import { JsonLd } from "@/components/seo/JsonLd";

export { INSTAGRAM_URL } from "@/lib/site";

export interface LegalSection {
  title: string;
  body: ReactNode;
}

/**
 * Plain text pages (About, Plans, Privacy, Terms) in the Settings card style.
 * `title` is the page's heading for screen readers and search engines (the
 * header already shows it); `label` is the small line at the top, "Last
 * updated …" when `updated` is given.
 */
export function LegalPage({
  title,
  path,
  intro,
  updated,
  label,
  sections,
}: {
  title: string;
  path: string;
  intro: ReactNode;
  updated?: string;
  label?: string;
  sections: LegalSection[];
}) {
  const others = PUBLIC_PAGES.filter((page) => page.path !== "/" && page.path !== path);
  return (
    <div className="pt-8 sm:pt-12 pb-16 px-4 sm:px-6">
      <JsonLd data={breadcrumbData(title, path)} />
      <article className="mx-auto w-full max-w-2xl bg-card border border-border rounded-xl shadow-sm">
        <header className="px-5 sm:px-8 pt-6 sm:pt-8 pb-5 border-b border-border/70">
          <h1 className="sr-only">{title}</h1>
          <p className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground">{updated ? `Last updated ${updated}` : label}</p>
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
          {others.map((page) => (
            <Link key={page.path} href={page.path} className="hover:text-foreground transition-colors">
              {page.name}
            </Link>
          ))}
          <Link href="/" className="hover:text-foreground transition-colors">Back to OddFramed</Link>
        </footer>
      </article>
    </div>
  );
}

function slug(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}
