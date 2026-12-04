"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import Link from "next/link";
import { Camera, FolderOpen, Globe2 } from "lucide-react";
import { PROVIDER_NAMES as PROVIDER_LABEL, ProviderButton, type ProviderId } from "@/components/auth/ProviderButton";
import { EmailPasswordForm } from "@/components/auth/EmailPasswordForm";
import { cn } from "@/lib/utils";
import { rememberNextPage } from "@/lib/next-path";
import { FREE_PLAN_LIMITS } from "@/lib/plans";

const COPY = {
  signin: {
    title: "Welcome back",
    text: "Sign in to see your photos on the map.",
    verb: "Sign in",
  },
  signup: {
    title: "Create your account",
    text: "Your photos, pinned where you took them.",
    verb: "Sign up",
  },
} as const;

type Mode = keyof typeof COPY;
const MODES: Mode[] = ["signin", "signup"];

/**
 * The left side of the sign-in screen. Shows the ways in that are switched on
 * in Supabase (see lib/auth-methods.ts). Opens on "Create account" for a
 * first visit and on "Sign in" once this browser has signed in before.
 */
export function SignInPanel({
  authError,
  providers,
  email,
  next,
  returning = false,
}: {
  authError?: boolean;
  providers: ProviderId[];
  email: boolean;
  /** The page to open after signing in (from ?next=, already checked to be on this site). */
  next?: string;
  /** This browser has signed in before. */
  returning?: boolean;
}) {
  const [mode, setMode] = useState<Mode>(returning ? "signin" : "signup");
  const [providerError, setProviderError] = useState<string | null>(null);
  const tabRefs = useRef<Record<Mode, HTMLButtonElement | null>>({ signin: null, signup: null });
  const copy = COPY[mode];
  const [main, ...others] = providers.length ? providers : (["google"] as ProviderId[]);

  // Remember where to go after signing in (read by lib/sign-in.ts, the last
  // step of every sign-in method), and tidy the address bar.
  useEffect(() => {
    rememberNextPage(next ?? null);
    const url = new URL(window.location.href);
    if (url.searchParams.has("auth_error") || url.searchParams.has("next")) {
      url.searchParams.delete("auth_error");
      url.searchParams.delete("next");
      window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
    }
  }, [next]);

  // Arrow keys, Home and End move between the two tabs.
  const onTabKey = (event: KeyboardEvent<HTMLButtonElement>) => {
    const index = MODES.indexOf(mode);
    const target =
      event.key === "ArrowRight" ? MODES[(index + 1) % MODES.length]
      : event.key === "ArrowLeft" ? MODES[(index + MODES.length - 1) % MODES.length]
      : event.key === "Home" ? MODES[0]
      : event.key === "End" ? MODES[MODES.length - 1]
      : null;
    if (!target) return;
    event.preventDefault();
    setMode(target);
    tabRefs.current[target]?.focus();
  };

  return (
    <div className="w-full max-w-sm">
      <h1 className="text-3xl sm:text-4xl [@media(min-height:561px)_and_(max-height:700px)]:text-3xl [@media(max-height:560px)]:text-2xl font-black tracking-tight">{copy.title}</h1>
      <p className="text-sm text-muted-foreground mt-2 [@media(max-height:700px)]:mt-1 leading-relaxed">{copy.text}</p>

      <div role="tablist" aria-label="Sign in or create an account" className="mt-[clamp(1rem,3dvh,1.5rem)] [@media(max-height:700px)]:mt-3 grid grid-cols-2 p-1 rounded-full bg-muted/60 border border-border text-xs font-semibold">
        {MODES.map((id) => (
          <button
            key={id}
            ref={(el) => {
              tabRefs.current[id] = el;
            }}
            id={`signin-tab-${id}`}
            type="button"
            role="tab"
            aria-selected={mode === id}
            aria-controls="signin-panel"
            tabIndex={mode === id ? 0 : -1}
            onClick={() => setMode(id)}
            onKeyDown={onTabKey}
            className={cn(
              "h-8 rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground/30",
              mode === id ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {id === "signin" ? "Sign in" : "Create account"}
          </button>
        ))}
      </div>

      <div className="mt-[clamp(0.75rem,2dvh,1.25rem)] space-y-2.5 [@media(max-height:700px)]:space-y-2" role="tabpanel" id="signin-panel" aria-labelledby={`signin-tab-${mode}`}>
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
            <div className="flex items-center gap-3 py-1 [@media(max-height:700px)]:py-0 text-[10px] font-bold uppercase tracking-widest text-muted-foreground" aria-hidden>
              <span className="h-px flex-1 bg-border" /> or <span className="h-px flex-1 bg-border" />
            </div>
            <EmailPasswordForm mode={mode} />
          </>
        )}
        <p className="pt-1 [@media(max-height:700px)]:pt-0 text-[11px] text-muted-foreground text-center">
          {mode === "signin" ? (
            <>
              New here?{" "}
              <button type="button" onClick={() => setMode("signup")} className="font-semibold text-foreground/80 hover:text-foreground transition-colors">
                Create an account
              </button>
            </>
          ) : (
            <>
              <Link href="/pricing" className="underline underline-offset-2 hover:text-foreground">Free plan</Link>: {FREE_PLAN_LIMITS}. No card needed.
            </>
          )}
        </p>
        <p className="text-[10px] text-muted-foreground/80 text-center leading-relaxed">
          Your photos stay private to you. By continuing you agree to the{" "}
          <Link href="/terms" className="underline underline-offset-2 hover:text-foreground">Terms</Link> and{" "}
          <Link href="/privacy" className="underline underline-offset-2 hover:text-foreground">Privacy Policy</Link>.
        </p>
        {(authError || providerError) && (
          <p role="alert" className="text-xs text-destructive font-medium text-center">
            {providerError ?? "Sign-in didn't complete. Please try again."}
          </p>
        )}
      </div>

      {/* Only beside the preview on tall screens: on phones the preview right
          below says the same, and elsewhere it would only fit by scrolling. */}
      <ul className="hidden wide:[@media(min-height:931px)]:block mt-[clamp(1rem,3dvh,2rem)] pt-[clamp(0.75rem,2.5dvh,1.5rem)] border-t border-border/60 space-y-2.5 text-sm">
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
        <li className="pl-7 text-xs">
          <Link href="/about" className="font-semibold text-muted-foreground hover:text-foreground transition-colors">
            How OddFramed works →
          </Link>
        </li>
      </ul>
    </div>
  );
}
