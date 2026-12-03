"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, Check, Loader2 } from "lucide-react";
import { validateCollectionTitle } from "@/lib/validations/collection";

export function CreateCollectionCard() {
  const router = useRouter();
  const [isOpen, setIsOpen] = useState(false);
  const [titleInput, setTitleInput] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleCreateCollection = async () => {
    const validation = validateCollectionTitle(titleInput);
    if (!validation.success) {
      setErrorMsg(validation.error || "Invalid collection name");
      return;
    }

    try {
      setIsSubmitting(true);
      setErrorMsg(null);

      const res = await fetch("/api/collections", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: validation.data }),
      });

      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.error || "Failed to create collection");
      }

      setTitleInput("");
      setIsOpen(false);
      router.refresh();
    } catch (err) {
      console.error("Create collection error:", err);
      setErrorMsg(err instanceof Error && err.message ? err.message : "Failed to create collection");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="relative aspect-square w-full flex flex-col items-center justify-center">
      {!isOpen ? (
        <>
        {/* No fill of its own: it blends in with the page */}
        <button
          onClick={() => {
            setErrorMsg(null);
            setTitleInput("");
            setIsOpen(true);
          }}
          aria-label="New collection"
          title="New collection"
          className="h-14 w-14 sm:h-16 sm:w-16 border border-border/80 text-foreground/70 hover:text-foreground hover:border-foreground/60 transition-colors rounded-full flex items-center justify-center cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground/30"
        >
          <Plus size={24} strokeWidth={2} aria-hidden />
        </button>
        {/* Touch screens have no hover tooltip, so the + gets a quiet caption there. */}
        <span className="hidden pointer-coarse:block mt-2.5 text-[10px] font-bold uppercase tracking-widest text-muted-foreground" aria-hidden>
          New collection
        </span>
        </>
      ) : (
        /* Inline Modal Box */
        <div className="w-full max-w-xs border border-border rounded-xl p-5 bg-card shadow-2xl animate-in fade-in zoom-in-95 text-center">
          <h4 className="text-xs font-bold uppercase tracking-widest text-foreground mb-3">
            New Collection Name
          </h4>

          <div className="flex flex-col gap-2.5">
            <input
              type="text"
              value={titleInput}
              disabled={isSubmitting}
              autoFocus
              onChange={(e) => {
                setTitleInput(e.target.value);
                if (errorMsg) setErrorMsg(null);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") handleCreateCollection();
                if (e.key === "Escape") setIsOpen(false);
              }}
              placeholder="e.g. Architecture 2026"
              maxLength={50}
              className={`w-full px-3 py-2 text-sm border rounded-md bg-transparent outline-none text-center ${
                errorMsg ? 'border-destructive text-destructive' : 'border-border focus:border-foreground'
              }`}
            />

            <div className="flex justify-between gap-2 -mt-1">
              <p className="text-xs text-destructive font-medium text-left">{errorMsg}</p>
              <span className="text-[10px] text-muted-foreground tabular-nums shrink-0">{titleInput.length}/50</span>
            </div>

            <div className="flex gap-2 pt-1">
              <button
                disabled={isSubmitting}
                onClick={() => setIsOpen(false)}
                className="flex-1 py-1.5 text-xs font-semibold border border-border rounded-md text-foreground/75 hover:text-foreground hover:border-foreground/50 transition-colors disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                disabled={isSubmitting}
                onClick={handleCreateCollection}
                className="flex-1 py-1.5 text-xs font-semibold bg-foreground text-background rounded-md hover:opacity-90 transition-opacity flex items-center justify-center gap-1 disabled:opacity-50"
              >
                {isSubmitting ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />} Save
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
