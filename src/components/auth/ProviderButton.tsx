"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";

export type ProviderId = "google" | "apple" | "github" | "azure" | "facebook" | "discord" | "twitter" | "linkedin_oidc";

export const PROVIDER_NAMES: Record<ProviderId, string> = {
  google: "Google",
  apple: "Apple",
  github: "GitHub",
  azure: "Microsoft",
  facebook: "Facebook",
  discord: "Discord",
  twitter: "X",
  linkedin_oidc: "LinkedIn",
};

/** Brand marks, drawn inline so they stay sharp and need no extra requests. */
export function ProviderIcon({ provider, size = 20 }: { provider: ProviderId; size?: number }) {
  const common = { width: size, height: size, "aria-hidden": true } as const;
  switch (provider) {
    case "google":
      return (
        <svg {...common} viewBox="0 0 48 48">
          <path fill="#FFC107" d="M43.611,20.083H42V20H24v8h11.303c-1.649,4.657-6.08,8-11.303,8c-6.627,0-12-5.373-12-12c0-6.627,5.373-12,12-12c3.059,0,5.842,1.154,7.961,3.039l5.657-5.657C34.046,6.053,29.268,4,24,4C12.955,4,4,12.955,4,24c0,11.045,8.955,20,20,20c11.045,0,20-8.955,20-20C44,22.659,43.862,21.35,43.611,20.083z" />
          <path fill="#FF3D00" d="M6.306,14.691l6.571,4.819C14.655,15.108,18.961,12,24,12c3.059,0,5.842,1.154,7.961,3.039l5.657-5.657C34.046,6.053,29.268,4,24,4C16.318,4,9.656,8.337,6.306,14.691z" />
          <path fill="#4CAF50" d="M24,44c5.166,0,9.86-1.977,13.409-5.192l-6.19-5.238C29.211,35.091,26.715,36,24,36c-5.202,0-9.619-3.317-11.283-7.946l-6.522,5.025C9.505,39.556,16.227,44,24,44z" />
          <path fill="#1976D2" d="M43.611,20.083H42V20H24v8h11.303c-0.792,2.237-2.231,4.166-4.087,5.571c0.001-0.001,0.002-0.001,0.003-0.002l6.19,5.238C36.971,39.205,44,34,44,24C44,22.659,43.862,21.35,43.611,20.083z" />
        </svg>
      );
    case "apple":
      return (
        <svg {...common} viewBox="0 0 24 24" fill="currentColor">
          <path d="M16.37 12.6c-.02-2.2 1.8-3.26 1.88-3.31-1.03-1.5-2.62-1.7-3.18-1.73-1.35-.14-2.64.8-3.33.8-.69 0-1.74-.78-2.86-.76-1.47.02-2.83.86-3.59 2.17-1.53 2.66-.39 6.6 1.1 8.75.73 1.05 1.6 2.24 2.73 2.2 1.1-.05 1.51-.71 2.84-.71 1.32 0 1.7.71 2.86.69 1.18-.02 1.93-1.07 2.65-2.13.84-1.22 1.18-2.4 1.2-2.46-.03-.01-2.3-.88-2.32-3.51zM14.2 6.13c.6-.73 1.01-1.75.9-2.76-.87.04-1.92.58-2.54 1.31-.56.65-1.05 1.69-.92 2.69.97.07 1.96-.49 2.56-1.24z" />
        </svg>
      );
    case "github":
      return (
        <svg {...common} viewBox="0 0 24 24" fill="currentColor">
          <path d="M12 .5C5.65.5.5 5.65.5 12a11.5 11.5 0 0 0 7.86 10.92c.58.1.79-.25.79-.56v-2c-3.2.7-3.87-1.37-3.87-1.37-.52-1.33-1.28-1.68-1.28-1.68-1.04-.72.08-.7.08-.7 1.15.08 1.76 1.18 1.76 1.18 1.03 1.76 2.69 1.25 3.35.96.1-.75.4-1.25.73-1.54-2.55-.29-5.24-1.28-5.24-5.69 0-1.26.45-2.29 1.18-3.1-.12-.29-.51-1.46.11-3.05 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.77 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.81 1.18 1.84 1.18 3.1 0 4.42-2.69 5.4-5.26 5.68.41.36.78 1.06.78 2.14v3.17c0 .31.21.67.8.56A11.5 11.5 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5z" />
        </svg>
      );
    case "azure":
      return (
        <svg {...common} viewBox="0 0 24 24">
          <path fill="#F25022" d="M2 2h9.5v9.5H2z" />
          <path fill="#7FBA00" d="M12.5 2H22v9.5h-9.5z" />
          <path fill="#00A4EF" d="M2 12.5h9.5V22H2z" />
          <path fill="#FFB900" d="M12.5 12.5H22V22h-9.5z" />
        </svg>
      );
    case "facebook":
      return (
        <svg {...common} viewBox="0 0 24 24">
          <path fill="#1877F2" d="M24 12a12 12 0 1 0-13.88 11.85v-8.38H7.08V12h3.04V9.36c0-3 1.79-4.67 4.53-4.67 1.31 0 2.69.24 2.69.24v2.95h-1.52c-1.49 0-1.96.93-1.96 1.88V12h3.33l-.53 3.47h-2.8v8.38A12 12 0 0 0 24 12z" />
        </svg>
      );
    case "discord":
      return (
        <svg {...common} viewBox="0 0 24 24">
          <path fill="#5865F2" d="M20.32 4.37A19.8 19.8 0 0 0 15.4 2.8l-.22.45a18.3 18.3 0 0 1 4.54 1.43 17 17 0 0 0-15.44 0A18.3 18.3 0 0 1 8.82 3.25L8.6 2.8a19.7 19.7 0 0 0-4.93 1.57C.56 9.05-.29 13.6.13 18.1a19.9 19.9 0 0 0 6.05 3.06l.49-.8-.03-.02a13 13 0 0 1-2.13-1.02l.5-.39a14.2 14.2 0 0 0 13.98 0l.5.39c-.68.4-1.39.74-2.13 1.02l.46.82a19.8 19.8 0 0 0 6.05-3.06c.5-5.2-.84-9.72-3.55-13.73zM8.02 15.33c-1.18 0-2.16-1.09-2.16-2.42 0-1.34.96-2.42 2.16-2.42 1.21 0 2.18 1.09 2.16 2.42 0 1.33-.96 2.42-2.16 2.42zm7.97 0c-1.19 0-2.16-1.09-2.16-2.42 0-1.34.96-2.42 2.16-2.42 1.21 0 2.18 1.09 2.16 2.42 0 1.33-.95 2.42-2.16 2.42z" />
        </svg>
      );
    case "twitter":
      return (
        <svg {...common} viewBox="0 0 24 24" fill="currentColor">
          <path d="M18.24 2.25h3.31l-7.23 8.26 8.5 11.24h-6.66l-5.21-6.82-5.97 6.82H1.67l7.73-8.84L1.25 2.25h6.83l4.71 6.23 5.45-6.23zm-1.16 17.52h1.83L7.08 4.13H5.12l11.96 15.64z" />
        </svg>
      );
    case "linkedin_oidc":
      return (
        <svg {...common} viewBox="0 0 24 24">
          <path fill="#0A66C2" d="M20.45 20.45h-3.56v-5.57c0-1.33-.03-3.04-1.85-3.04-1.86 0-2.14 1.45-2.14 2.94v5.67H9.35V9h3.41v1.56h.05c.48-.9 1.64-1.85 3.37-1.85 3.6 0 4.27 2.37 4.27 5.46v6.28zM5.34 7.43a2.06 2.06 0 1 1 0-4.13 2.06 2.06 0 0 1 0 4.13zM7.12 20.45H3.56V9h3.56v11.45zM22.22 0H1.77C.79 0 0 .77 0 1.73v20.54C0 23.23.79 24 1.77 24h20.45c.98 0 1.78-.77 1.78-1.73V1.73C24 .77 23.2 0 22.22 0z" />
        </svg>
      );
  }
}

/**
 * Sign in with one provider (Supabase OAuth). The large style is used for the
 * main button, the compact one for the row of other providers.
 */
export function ProviderButton({
  provider,
  label,
  compact = false,
  onError,
}: {
  provider: ProviderId;
  label?: string;
  compact?: boolean;
  onError?: (message: string | null) => void;
}) {
  const [loading, setLoading] = useState(false);
  const name = PROVIDER_NAMES[provider];

  const signIn = async () => {
    setLoading(true);
    onError?.(null);
    try {
      const { createClient } = await import("@/lib/supabase/client");
      const { error } = await createClient().auth.signInWithOAuth({
        provider,
        options: {
          redirectTo: `${window.location.origin}/auth/callback`,
          // Microsoft only shares the email address when asked for it.
          ...(provider === "azure" ? { scopes: "email" } : {}),
        },
      });
      if (error) throw error;
    } catch (err) {
      console.error(`${name} sign-in failed:`, err);
      onError?.(`Signing in with ${name} didn't start. Please try again or use another option.`);
      setLoading(false);
    }
  };

  return (
    <button
      type="button"
      onClick={signIn}
      disabled={loading}
      aria-label={compact ? `Continue with ${name}` : undefined}
      className={cn(
        "w-full flex items-center justify-center bg-background text-foreground/85 hover:text-foreground border border-border hover:border-foreground/50 transition-colors duration-300 disabled:opacity-50 cursor-pointer",
        compact
          ? "gap-2 h-11 px-3 rounded-xl text-sm font-semibold shadow-sm"
          : "gap-3 py-3.5 [@media(max-height:700px)]:py-3 px-4 sm:px-6 rounded-xl font-bold shadow-md",
      )}
    >
      {loading ? <Loader2 className="animate-spin" size={compact ? 18 : 20} /> : <ProviderIcon provider={provider} size={compact ? 18 : 22} />}
      {compact ? name : loading ? `Connecting to ${name}…` : (label ?? `Continue with ${name}`)}
    </button>
  );
}
