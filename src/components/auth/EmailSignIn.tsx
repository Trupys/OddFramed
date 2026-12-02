"use client";

import { useState } from "react";
import { Loader2, Mail, MailCheck } from "lucide-react";

/** "Email me a sign-in link": no password; the link signs in or creates the account. */
export function EmailSignIn({ buttonLabel }: { buttonLabel: string }) {
  const [email, setEmail] = useState("");
  const [state, setState] = useState<{ kind: "idle" | "sending" | "sent" } | { kind: "error"; message: string }>({ kind: "idle" });

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    const address = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) {
      setState({ kind: "error", message: "Enter a valid email address." });
      return;
    }
    setState({ kind: "sending" });
    try {
      const { createClient } = await import("@/lib/supabase/client");
      const { error } = await createClient().auth.signInWithOtp({
        email: address,
        options: { emailRedirectTo: `${window.location.origin}/auth/callback`, shouldCreateUser: true },
      });
      if (error) {
        const tooMany = error.status === 429 || /rate limit|too many/i.test(error.message);
        throw new Error(tooMany ? "Too many emails were sent just now. Please wait a minute and try again." : "The email couldn't be sent. Please try again.");
      }
      setState({ kind: "sent" });
    } catch (err) {
      setState({ kind: "error", message: err instanceof Error ? err.message : "The email couldn't be sent. Please try again." });
    }
  };

  if (state.kind === "sent") {
    return (
      <div role="status" className="rounded-xl border border-border bg-card p-4 text-center">
        <MailCheck size={22} className="mx-auto text-foreground" aria-hidden />
        <p className="mt-2 text-sm font-semibold">Check your inbox</p>
        <p className="mt-1 text-xs text-muted-foreground leading-relaxed">
          We sent a sign-in link to <span className="font-semibold text-foreground break-all">{email.trim()}</span>. Open it in this
          browser to continue.
        </p>
        <button type="button" onClick={() => setState({ kind: "idle" })} className="mt-3 text-xs font-semibold underline underline-offset-2 hover:opacity-70">
          Use a different email
        </button>
      </div>
    );
  }

  return (
    <form onSubmit={send} noValidate className="space-y-2">
      <label htmlFor="sign-in-email" className="sr-only">Email address</label>
      <div className="flex flex-col gap-2">
        <input
          id="sign-in-email"
          type="email"
          autoComplete="email"
          inputMode="email"
          placeholder="you@example.com"
          value={email}
          onChange={(e) => {
            setEmail(e.target.value);
            if (state.kind === "error") setState({ kind: "idle" });
          }}
          className="w-full h-11 px-3.5 rounded-xl border border-border bg-background text-sm outline-none focus:border-foreground/50 focus:ring-2 focus:ring-foreground/10 transition-colors"
        />
        <button
          type="submit"
          disabled={state.kind === "sending"}
          className="w-full inline-flex items-center justify-center gap-1.5 h-11 px-4 rounded-xl bg-foreground text-background text-sm font-semibold hover:opacity-90 transition-opacity disabled:opacity-60"
        >
          {state.kind === "sending" ? <Loader2 size={16} className="animate-spin" aria-hidden /> : <Mail size={16} aria-hidden />}
          {buttonLabel}
        </button>
      </div>
      {state.kind === "error" && (
        <p role="alert" className="text-xs text-destructive font-medium">{state.message}</p>
      )}
    </form>
  );
}
