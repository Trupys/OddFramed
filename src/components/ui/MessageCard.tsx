import type { ReactNode } from "react";

/** Centered card in the style of the sign-in card, for 404s and errors. */
export function MessageCard({ title, children, actions }: { title: string; children: ReactNode; actions?: ReactNode }) {
  return (
    <div className="min-h-(--stage-h) flex items-center justify-center p-4">
      <div className="bg-card/95 border border-border p-6 sm:p-8 md:p-12 rounded-2xl shadow-2xl flex flex-col items-center text-center max-w-xl w-full">
        <h1 className="text-3xl sm:text-4xl font-black mb-3 tracking-tight">{title}</h1>
        <div className="text-muted-foreground mb-6 md:mb-8 text-sm md:text-base">{children}</div>
        {actions && <div className="flex flex-wrap items-center justify-center gap-3">{actions}</div>}
      </div>
    </div>
  );
}

export const messageButtonClass =
  "px-6 py-3 border border-border/80 text-foreground/80 hover:text-foreground bg-card/30 hover:bg-muted/50 hover:border-foreground/60 transition-all rounded-full text-xs font-bold uppercase tracking-widest shadow-sm";
