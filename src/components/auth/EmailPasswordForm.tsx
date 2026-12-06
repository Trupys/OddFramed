"use client";

import { useState } from "react";
import { Eye, EyeOff, Loader2, MailCheck } from "lucide-react";
import { rememberNextPage } from "@/lib/next-path";

type Mode = "signin" | "signup";
type Status =
  | { kind: "idle" | "busy" }
  | { kind: "error"; message: string; unconfirmed?: boolean }
  | { kind: "sent"; reason: "confirm" | "reset" };

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const MIN_PASSWORD = 8;
const MAX_PASSWORD = 72; // Supabase's limit
const INPUT =
  "w-full h-11 px-3.5 rounded-xl border border-border bg-background text-sm outline-none focus:border-foreground/50 focus:ring-2 focus:ring-foreground/10 transition-colors";
const SUBMIT =
  "w-full inline-flex items-center justify-center gap-1.5 h-11 px-4 rounded-xl bg-foreground text-background text-sm font-semibold hover:opacity-90 transition-opacity disabled:opacity-60";
const LINK = "text-xs font-semibold text-muted-foreground hover:text-foreground transition-colors";

/** A friendly sentence for Supabase's auth errors. */
export function authErrorMessage(error: { code?: string; status?: number; message: string; reasons?: string[] }): string {
  if (error.code === "weak_password" && error.reasons?.includes("pwned")) {
    return "This password has appeared in a data leak, so it isn't safe. Please choose another one.";
  }
  switch (error.code) {
    case "invalid_credentials":
      return "Wrong email or password.";
    case "email_not_confirmed":
      return "Confirm your email first: open the link we sent you.";
    case "user_already_exists":
    case "email_exists":
      return "There's already an account with this email. Sign in instead.";
    case "weak_password":
      return `Use at least ${MIN_PASSWORD} characters, with upper and lower case letters, a number and a special character.`;
    case "same_password":
      return error.message;
    case "signup_disabled":
      return "New accounts are paused right now. Please try again later.";
    case "email_address_invalid":
      return "Enter a valid email address.";
    case "email_address_not_authorized":
      // Supabase's own email service only writes to the project's team.
      return "We can't send emails right now, so this can't be finished by email. Please try again later, or sign in another way.";
  }
  if (error.status === 429 || /rate limit|too many/i.test(error.message)) return "Too many attempts. Please wait a minute and try again.";
  return "Something went wrong. Please try again.";
}

/**
 * Supabase's password rule for this project (Authentication -> Providers ->
 * Email): lower and upper case letters, a number and one of its symbols.
 */
const CHARACTER_RULES = [
  { pattern: /[a-z]/, needs: "a lowercase letter" },
  { pattern: /[A-Z]/, needs: "an uppercase letter" },
  { pattern: /[0-9]/, needs: "a number" },
  { pattern: /[!@#$%^&*()_+\-=[\]{};'\\:"|<>?,./`~]/, needs: "a special character (like ! ? # or %)" },
];

/** "a, b and c" */
const listed = (items: string[]) => (items.length > 1 ? `${items.slice(0, -1).join(", ")} and ${items.at(-1)}` : items[0]);

/** For a new password: what it still needs under Supabase's rules, or null if it's fine. */
export function passwordProblem(password: string): string | null {
  if (new TextEncoder().encode(password).length > MAX_PASSWORD) return `Use at most ${MAX_PASSWORD} characters.`;
  const missing = CHARACTER_RULES.filter((rule) => !rule.pattern.test(password)).map((rule) => rule.needs);
  if (password.length < MIN_PASSWORD) {
    return `Use at least ${MIN_PASSWORD} characters${missing.length ? `, including ${listed(missing)}` : ""}.`;
  }
  return missing.length ? `Your password needs ${listed(missing)}.` : null;
}

export function PasswordInput({
  id,
  value,
  onChange,
  autoComplete,
  className = INPUT,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  autoComplete: string;
  className?: string;
}) {
  const [shown, setShown] = useState(false);
  return (
    <div className="relative">
      <input
        id={id}
        name="password"
        type={shown ? "text" : "password"}
        autoComplete={autoComplete}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={`${className} pr-11`}
      />
      <button
        type="button"
        onClick={() => setShown((s) => !s)}
        aria-label={shown ? "Hide password" : "Show password"}
        aria-pressed={shown}
        className="absolute inset-y-0 right-0 w-11 inline-flex items-center justify-center text-muted-foreground hover:text-foreground transition-colors"
      >
        {shown ? <EyeOff size={16} aria-hidden /> : <Eye size={16} aria-hidden />}
      </button>
    </div>
  );
}

/**
 * Email and password, for both tabs of the sign-in screen. Everything talks
 * to Supabase straight from the browser (so its per-visitor rate limits
 * apply); after signing in, /api/auth/finish does the same last step as
 * /auth/callback and says which page to open.
 */
export function EmailPasswordForm({ mode }: { mode: Mode }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [forgotPassword, setForgot] = useState(false);
  const forgot = forgotPassword && mode === "signin";
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  const address = email.trim();
  const busy = status.kind === "busy";

  const fail = (message: string, unconfirmed = false) => setStatus({ kind: "error", message, unconfirmed });

  const run = async (action: (auth: Awaited<ReturnType<typeof getAuth>>) => Promise<void>) => {
    setStatus({ kind: "busy" });
    try {
      await action(await getAuth());
    } catch {
      fail("Something went wrong. Please check your connection and try again.");
    }
  };

  const finish = async () => {
    const res = await fetch("/api/auth/finish", { method: "POST" });
    const { next } = res.ok ? ((await res.json()) as { next: string }) : { next: "/" };
    window.location.assign(next);
  };

  const sendConfirmation = () =>
    run(async (auth) => {
      const { error } = await auth.resend({ type: "signup", email: address, options: { emailRedirectTo: callbackUrl() } });
      if (error) return fail(authErrorMessage(error));
      setStatus({ kind: "sent", reason: "confirm" });
    });

  const sendReset = () =>
    run(async (auth) => {
      // The reset link signs in and opens Settings to choose a new password.
      rememberNextPage("/settings?password=reset", 3600);
      const { error } = await auth.resetPasswordForEmail(address, { redirectTo: callbackUrl() });
      if (error) return fail(authErrorMessage(error));
      setStatus({ kind: "sent", reason: "reset" });
    });

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!EMAIL.test(address)) return fail("Enter a valid email address.");
    if (forgot) return sendReset();
    if (!password) return fail("Enter your password.");
    if (mode === "signup") {
      const problem = passwordProblem(password);
      if (problem) return fail(problem);
    }
    return run(async (auth) => {
      const { data, error } =
        mode === "signin"
          ? await auth.signInWithPassword({ email: address, password })
          : await auth.signUp({ email: address, password, options: { emailRedirectTo: callbackUrl() } });
      if (error) return fail(authErrorMessage(error), error.code === "email_not_confirmed");
      if (data.session) return finish();
      setStatus({ kind: "sent", reason: "confirm" }); // the account needs its email confirmed first
    });
  };

  if (status.kind === "sent") {
    const reset = status.reason === "reset";
    return (
      <div role="status" className="rounded-xl border border-border bg-card p-4 text-center">
        <MailCheck size={22} className="mx-auto text-foreground" aria-hidden />
        <p className="mt-2 text-sm font-semibold">Check your inbox</p>
        <p className="mt-1 text-xs text-muted-foreground leading-relaxed">
          We sent {reset ? "a link to choose a new password" : "a link to confirm your account"} to{" "}
          <span className="font-semibold text-foreground break-all">{address}</span>. Open it in this browser to continue.
        </p>
        <div className="mt-3 flex justify-center gap-4">
          <button type="button" disabled={busy} onClick={reset ? sendReset : sendConfirmation} className={LINK}>
            Send it again
          </button>
          <button
            type="button"
            onClick={() => {
              setForgot(false);
              setStatus({ kind: "idle" });
            }}
            className={LINK}
          >
            Use a different email
          </button>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-2" aria-label={forgot ? "Reset your password" : "Email and password"}>
      <label htmlFor="auth-email" className="sr-only">Email address</label>
      <input
        id="auth-email"
        name="email"
        type="email"
        autoComplete="email"
        inputMode="email"
        placeholder="you@example.com"
        value={email}
        onChange={(e) => {
          setEmail(e.target.value);
          if (status.kind === "error") setStatus({ kind: "idle" });
        }}
        className={INPUT}
      />
      {!forgot && (
        <>
          <div className="flex items-baseline justify-between pt-1">
            <label htmlFor="auth-password" className="text-xs font-semibold text-muted-foreground">
              Password{mode === "signup" && <span className="font-normal"> · at least {MIN_PASSWORD} characters</span>}
            </label>
            {mode === "signin" && (
              <button type="button" onClick={() => { setForgot(true); setStatus({ kind: "idle" }); }} className={LINK}>
                Forgot password?
              </button>
            )}
          </div>
          <PasswordInput
            id="auth-password"
            value={password}
            autoComplete={mode === "signin" ? "current-password" : "new-password"}
            onChange={(value) => {
              setPassword(value);
              if (status.kind === "error") setStatus({ kind: "idle" });
            }}
          />
        </>
      )}
      <button type="submit" disabled={busy} className={SUBMIT}>
        {busy && <Loader2 size={16} className="animate-spin" aria-hidden />}
        {forgot ? "Send reset link" : mode === "signin" ? "Sign in" : "Create account"}
      </button>
      {forgot && (
        <button type="button" onClick={() => { setForgot(false); setStatus({ kind: "idle" }); }} className={`${LINK} block mx-auto`}>
          Back to sign in
        </button>
      )}
      {status.kind === "error" && (
        <p role="alert" className="text-xs text-destructive font-medium">
          {status.message}{" "}
          {status.unconfirmed && (
            <button type="button" onClick={sendConfirmation} className="underline underline-offset-2">
              Send the link again
            </button>
          )}
        </p>
      )}
    </form>
  );
}

async function getAuth() {
  const { createClient } = await import("@/lib/supabase/client");
  return createClient().auth;
}

const callbackUrl = () => `${window.location.origin}/auth/callback`;
