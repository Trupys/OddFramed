"use client";

import { useEffect } from "react";
import { MessageCard, messageButtonClass } from "@/components/ui/MessageCard";

/** Shown when a page fails to load (e.g. the database is briefly unreachable). */
export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <MessageCard
      title="Something went wrong"
      actions={
        <button type="button" onClick={reset} className={messageButtonClass}>
          Try again
        </button>
      }
    >
      Your photos are safe. This page couldn&apos;t load right now. Please try again in a moment.
    </MessageCard>
  );
}
