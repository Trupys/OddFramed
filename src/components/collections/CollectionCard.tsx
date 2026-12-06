"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Collection } from "@/types";
import { cn } from "@/lib/utils";
import { Pencil, Check, X, Loader2, Trash2, Download } from "lucide-react";
import { isDefaultCollection } from "@/lib/slug";
import { validateCollectionTitle } from "@/lib/validations/collection";
import { previewSrc } from "@/lib/images";

interface CollectionCardProps {
  collection: Collection;
}

export function CollectionCard({ collection }: CollectionCardProps) {
  const router = useRouter();
  const previews = collection.images.slice(0, 3);
  const [isEditing, setIsEditing] = useState(false);
  const [titleInput, setTitleInput] = useState(collection.title);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isConfirmingDelete, setIsConfirmingDelete] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const photoCount = collection.images.length;
  const isUnsorted = isDefaultCollection(collection.slug);

  /** photos: "keep" moves them to Unsorted, "delete" removes them too. */
  const handleDelete = async (photos: "keep" | "delete") => {
    try {
      setIsDeleting(true);
      setErrorMsg(null);
      const res = await fetch(`/api/collections/${encodeURIComponent(collection.slug)}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ photos }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Failed to delete the collection");
      setIsConfirmingDelete(false);
      router.refresh();
    } catch (err) {
      setErrorMsg(err instanceof Error && err.message ? err.message : "Failed to delete the collection");
    } finally {
      setIsDeleting(false);
    }
  };

  const handleSaveRename = async () => {
    const validation = validateCollectionTitle(titleInput, collection.title);
    if (!validation.success) {
      setErrorMsg(validation.error || "Invalid collection title");
      return;
    }

    try {
      setIsSaving(true);
      setErrorMsg(null);

      const res = await fetch(`/api/collections/${encodeURIComponent(collection.slug)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ newTitle: validation.data }),
      });

      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.error || "Failed to rename collection");
      }

      setIsEditing(false);
      router.refresh();
    } catch (err) {
      console.error("Rename collection error:", err);
      setErrorMsg(err instanceof Error && err.message ? err.message : "Failed to save name");
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="group relative flex flex-col gap-5 min-w-0">
      {/* Photo Cards Stack Link or Blank Square for Empty Collection */}
      <Link 
        href={`/collections/${encodeURIComponent(collection.slug)}`}
        prefetch={true}
        className="block rounded-sm focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-foreground/40"
        aria-label={`Open ${collection.title}`}
      >
        <div className="relative aspect-square w-full">
          {previews.length > 0 ? (
            previews.map((img, idx) => (
              <div
                key={img.id}
                className={cn(
                  "absolute inset-0 bg-muted shadow-lg overflow-hidden rounded-sm border border-white/10 transition-transform duration-500 ease-out",
                  idx === 0 && "z-30 group-hover:-translate-y-1",
                  idx === 1 && "z-20 rotate-[-4deg] translate-x-2 translate-y-1 group-hover:rotate-[-6deg]",
                  idx === 2 && "z-10 rotate-[4deg] -translate-x-2 translate-y-2 group-hover:rotate-[6deg]"
                )}
              >
                {/* eslint-disable-next-line @next/next/no-img-element -- resized by Cloudflare, see lib/images.ts */}
                <img
                  src={previewSrc(img, 800, 800)}
                  alt={idx === 0 ? img.title : ""}
                  className="w-full h-full object-cover"
                  loading="lazy"
                  decoding="async"
                />
              </div>
            ))
          ) : (
            /* Blank square for empty collection */
            <div className="absolute inset-0 bg-muted/30 border border-dashed border-border/70 rounded-md flex flex-col items-center justify-center p-6 text-center shadow-inner">
              <span className="text-sm font-bold uppercase tracking-widest text-muted-foreground/60">
                Empty Collection
              </span>
            </div>
          )}
        </div>
      </Link>

      {/* Collection Details & Pencil Action */}
      <div className="pt-2 relative">
        {isConfirmingDelete ? (
          /* Delete: say what happens to the photos, and let the user choose */
          <div role="alertdialog" aria-label={`Delete ${collection.title}?`} className="flex flex-col gap-2.5 animate-fade-in">
            <p className="text-sm font-semibold text-foreground">
              Delete &ldquo;{collection.title}&rdquo;?
            </p>
            <p className="text-xs text-muted-foreground leading-relaxed">
              {photoCount === 0
                ? "It's empty, so nothing else changes."
                : isUnsorted
                  ? `This deletes its ${photoCount} ${photoCount === 1 ? "photo" : "photos"} for good.`
                  : `Its ${photoCount} ${photoCount === 1 ? "photo can move" : "photos can move"} to Unsorted, or be deleted with it.`}
            </p>
            <div className="flex flex-wrap gap-2">
              {photoCount > 0 && !isUnsorted && (
                <button
                  disabled={isDeleting}
                  onClick={() => handleDelete("keep")}
                  className="flex-1 min-w-[9rem] py-2 px-3 rounded-lg border border-border bg-card text-foreground/75 font-medium hover:text-foreground hover:border-foreground/50 transition-colors text-xs disabled:opacity-50"
                >
                  Keep photos
                </button>
              )}
              <button
                disabled={isDeleting}
                onClick={() => handleDelete(photoCount > 0 ? "delete" : "keep")}
                className="flex-1 min-w-[9rem] flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg bg-destructive text-destructive-foreground font-medium hover:opacity-90 transition-all text-xs disabled:opacity-50"
              >
                {isDeleting ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}
                {photoCount > 0 ? `Delete ${photoCount === 1 ? "photo" : "photos"} too` : "Delete"}
              </button>
              <button
                disabled={isDeleting}
                onClick={() => setIsConfirmingDelete(false)}
                className="py-2 px-3 rounded-lg text-xs font-medium text-muted-foreground hover:text-foreground transition-colors"
              >
                Cancel
              </button>
            </div>
            {errorMsg && <p className="text-xs text-destructive font-medium">{errorMsg}</p>}
          </div>
        ) : !isEditing ? (
          <div className="flex items-start justify-between gap-2">
            <Link 
              href={`/collections/${encodeURIComponent(collection.slug)}`}
              className="block flex-1 min-w-0"
            >
              <h3 className="text-xl sm:text-2xl font-bold tracking-tighter text-foreground line-clamp-2 break-words" title={collection.title}>
                {collection.title}
              </h3>
              <p className="text-sm font-medium text-foreground/50 tracking-widest mt-1">
                {collection.images.length} {collection.images.length === 1 ? "Photograph" : "Photographs"}
              </p>
            </Link>

            {/* Pencil Icon Button: Muted gray, appears ONLY when card is hovered */}
            <button
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setErrorMsg(null);
                setTitleInput(collection.title);
                setIsEditing(true);
              }}
              className="p-1.5 rounded-md text-muted-foreground/40 hover:text-foreground transition-all opacity-0 group-hover:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100 shrink-0 mt-0.5"
              title="Edit collection name"
              aria-label={`Rename ${collection.title}`}
            >
              <Pencil size={18} />
            </button>
            {/* The original files as one .zip, made by the server while it downloads. */}
            {photoCount > 0 && (
              <a
                href={`/api/collections/${encodeURIComponent(collection.slug)}/download`}
                download
                className="-ml-1 p-1.5 rounded-md text-muted-foreground/40 hover:text-foreground transition-all opacity-0 group-hover:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100 shrink-0 mt-0.5"
                title="Download all photos (.zip)"
                aria-label={`Download ${collection.title} as a .zip`}
              >
                <Download size={18} />
              </a>
            )}
            <button
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setErrorMsg(null);
                setIsConfirmingDelete(true);
              }}
              className="-ml-1 p-1.5 rounded-md text-muted-foreground/40 hover:text-destructive transition-all opacity-0 group-hover:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100 shrink-0 mt-0.5"
              title="Delete collection"
              aria-label={`Delete ${collection.title}`}
            >
              <Trash2 size={18} />
            </button>
          </div>
        ) : (
          /* Inline Rename Form */
          <div className="flex flex-col gap-2 animate-fade-in">
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={titleInput}
                disabled={isSaving}
                autoFocus
                onChange={(e) => {
                  setTitleInput(e.target.value);
                  if (errorMsg) setErrorMsg(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") handleSaveRename();
                  if (e.key === "Escape") {
                    setTitleInput(collection.title);
                    setErrorMsg(null);
                    setIsEditing(false);
                  }
                }}
                aria-label="Collection name"
                maxLength={50}
                className={`flex-1 min-w-0 text-lg font-bold border-b-2 bg-transparent px-1 py-1 outline-none transition-colors ${
                  errorMsg ? 'border-destructive text-destructive' : 'border-foreground text-foreground'
                }`}
                placeholder="Enter new title"
              />
              <button
                disabled={isSaving}
                onClick={handleSaveRename}
                className="p-1.5 bg-foreground text-background rounded-md hover:opacity-90 transition-opacity disabled:opacity-50"
                title="Save title"
                aria-label="Save title"
              >
                {isSaving ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
              </button>
              <button
                disabled={isSaving}
                onClick={() => {
                  setTitleInput(collection.title);
                  setErrorMsg(null);
                  setIsEditing(false);
                }}
                className="p-1.5 border border-border rounded-md text-foreground/75 hover:text-foreground hover:border-foreground/50 transition-colors disabled:opacity-50"
                title="Cancel"
                aria-label="Cancel renaming"
              >
                <X size={14} />
              </button>
            </div>
            <div className="flex justify-between gap-2">
              <p className="text-xs text-destructive font-medium animate-fade-in min-h-4">{errorMsg}</p>
              <span className="text-[10px] text-muted-foreground tabular-nums shrink-0">{titleInput.length}/50</span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
