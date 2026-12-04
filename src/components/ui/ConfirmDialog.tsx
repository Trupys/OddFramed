"use client";

import type { ReactNode } from "react";
import { Loader2 } from "lucide-react";

/**
 * A question in a pop-up over the whole screen, centred, in the style of the
 * upload window's "Close without uploading?". The safe choice is focused
 * first; a click outside, or Escape (handled by the window it sits in),
 * cancels. Place it inside that window, and make the window's other content
 * `inert` while it shows, so the keyboard stays in the question.
 */
export function ConfirmDialog({
  icon,
  title,
  text,
  cancelLabel,
  confirmLabel,
  busy = false,
  error,
  onCancel,
  onConfirm,
}: {
  icon: ReactNode;
  title: string;
  text: ReactNode;
  cancelLabel: string;
  confirmLabel: string;
  busy?: boolean;
  error?: string | null;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center p-6 bg-background/80 backdrop-blur-sm animate-fade-in"
      onClick={(e) => {
        // Never through to the window underneath (a click there may close it).
        e.stopPropagation();
        if (e.target === e.currentTarget && !busy) onCancel();
      }}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-dialog-title"
        aria-describedby="confirm-dialog-text"
        className="bg-card border border-border rounded-xl shadow-2xl p-6 sm:p-8 max-w-md w-full text-center flex flex-col items-center animate-pop-in"
      >
        <div className="w-14 h-14 sm:w-16 sm:h-16 bg-destructive/10 text-destructive rounded-full flex items-center justify-center mb-5 sm:mb-6" aria-hidden>
          {icon}
        </div>
        <h3 id="confirm-dialog-title" className="text-xl sm:text-2xl font-bold mb-2 tracking-tight">
          {title}
        </h3>
        <p id="confirm-dialog-text" className="text-sm sm:text-base text-muted-foreground mb-6 sm:mb-8 leading-relaxed">
          {text}
        </p>
        {error && (
          <p role="alert" className="-mt-3 mb-5 text-xs font-medium text-destructive">
            {error}
          </p>
        )}
        <div className="flex gap-3 sm:gap-4 w-full">
          <button
            type="button"
            autoFocus
            disabled={busy}
            onClick={onCancel}
            className="flex-1 py-2.5 rounded-lg bg-foreground text-background font-medium hover:opacity-90 transition-opacity disabled:opacity-50"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onConfirm}
            className="flex-1 py-2.5 rounded-lg border border-destructive/40 text-destructive font-medium hover:bg-destructive/10 transition-colors flex items-center justify-center gap-1.5 disabled:opacity-60"
          >
            {busy && <Loader2 size={15} className="animate-spin" aria-hidden />}
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
