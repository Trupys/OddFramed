"use client";

import { useState } from "react";
import { Camera, FolderOpen, Globe2 } from "lucide-react";
import { PROVIDER_NAMES as PROVIDER_LABEL, ProviderButton, type ProviderId } from "@/components/auth/ProviderButton";
import { EmailSignIn } from "@/components/auth/EmailSignIn";
import { cn } from "@/lib/utils";

const COPY = {
  signin: {
    title: "Welcome back",
    text: "Sign in to see your photos on the map.",
    verb: "Sign in",
    email: "Email me a link",
    note: "New here? Any of these creates your free account.",
  },
  signup: {
    title: "Create your account",
    text: "Upload your photos and OddFramed pins each one where it was taken.",
    verb: "Sign up",
    email: "Email me a link",
    note: "Free plan: 200 MB and 20 photos. No card needed.",
  },
} as const;

/**
 * The left side of the sign-in screen. Shows the ways in that are switched on
 * in Supabase (see lib/auth-methods.ts); both tabs use the same methods, as
 * signing in with a new account creates it.
 */
export function SignInPanel({
  authError,
  providers,
  email,
}: {
  authError?: boolean;
  providers: ProviderId[];
  email: boolean;
}) {
  const [mode, setMode] = useState<keyof typeof COPY>("signin");
  const [providerError, setProviderError] = useState<string | null>(null);
  const copy = COPY[mode];
  const [main, ...others] = providers.length ? providers : (["google"] as ProviderId[]);

  return (
    <div className="w-full max-w-sm">
      <p className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground">OddFramed</p>
      <h1 className="text-3xl sm:text-4xl [@media(max-height:560px)]:text-2xl font-black tracking-tight mt-2">{copy.title}</h1>
      <p className="text-sm text-muted-foreground mt-3 [@media(max-height:560px)]:mt-1.5 leading-relaxed min-h-[2.75rem]">{copy.text}</p>

      <div role="tablist" aria-label="Sign in or create an account" className="mt-6 [@media(max-height:560px)]:mt-3 grid grid-cols-2 p-1 rounded-full bg-muted/60 border border-border text-xs font-semibold">
        {(["signin", "signup"] as const).map((id) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={mode === id}
            onClick={() => setMode(id)}
            className={cn(
              "h-8 rounded-full transition-colors",
              mode === id ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {id === "signin" ? "Sign in" : "Create account"}
          </button>
        ))}
      </div>

      <div className="mt-5 space-y-2.5" role="tabpanel">
        <ProviderButton provider={main} label={`${copy.verb} with ${PROVIDER_LABEL[main]}`} onError={setProviderError} />
        {others.length > 0 && (
          <div className={cn("grid gap-2.5", others.length === 1 ? "grid-cols-1" : others.length % 3 === 0 ? "grid-cols-3" : "grid-cols-2")}>
            {others.map((provider) => (
              <ProviderButton key={provider} provider={provider} compact onError={setProviderError} />
            ))}
          </div>
        )}
        {email && (
          <>
            <div className="flex items-center gap-3 py-1 text-[10px] font-bold uppercase tracking-widest text-muted-foreground" aria-hidden>
              <span className="h-px flex-1 bg-border" /> or <span className="h-px flex-1 bg-border" />
            </div>
            <EmailSignIn buttonLabel={copy.email} />
          </>
        )}
        <p className="pt-1 text-[11px] text-muted-foreground text-center">{copy.note}</p>
        {(authError || providerError) && (
          <p role="alert" className="text-xs text-destructive font-medium text-center">
            {providerError ?? "Sign-in didn't complete. Please try again."}
          </p>
        )}
      </div>

      <ul className="mt-8 pt-6 border-t border-border/60 space-y-3 text-sm [@media(max-height:560px)]:hidden">
        {[
          { icon: Globe2, text: "Every photo pinned on a map you can spin and zoom" },
          { icon: Camera, text: "Camera, lens, date and place read from the file" },
          { icon: FolderOpen, text: "Collections you can sort, rename and fill in seconds" },
        ].map(({ icon: Icon, text }) => (
          <li key={text} className="flex items-start gap-3 text-foreground/80">
            <Icon size={16} className="shrink-0 mt-0.5 text-muted-foreground" aria-hidden />
            <span>{text}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
