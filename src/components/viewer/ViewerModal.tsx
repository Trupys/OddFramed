"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { motion, AnimatePresence } from "framer-motion";
import { X, ChevronLeft, ChevronRight, ChevronDown, Trash2, Edit3, Check, Loader2, MapPin, Plus, Trash } from "lucide-react";
import { CollectionOption, ImageData } from "@/types";
import { validatePhotoInput } from "@/lib/validations/photo";
import { DEFAULT_COLLECTION_SLUG, slugify, titleFromSlug } from "@/lib/slug";
import { imageSrcSet, imageUrl } from "@/lib/images";
import { MapPickerModal } from "./MapPickerModal";

interface ViewerModalProps {
  image: ImageData | null;
  isOpen: boolean;
  /** The user's collections, for the "move to collection" picker. */
  collections: CollectionOption[];
  onClose: () => void;
  onNext?: () => void;
  onPrev?: () => void;
}

const VIEWER_SIZES = "(min-width: 1024px) 60vw, 100vw";
const VIEWER_WIDTHS = [1280, 1920, 2560] as const;

/** ISO timestamp -> "YYYY-MM-DD" in the viewer's local time, for the date input. */
function toDateInput(iso?: string): string {
  if (!iso || Number.isNaN(Date.parse(iso))) return "";
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** "YYYY-MM-DD" from the date input -> ISO timestamp at local noon (no day shift). */
function fromDateInput(value: string): string {
  const [y, m, d] = value.split("-").map(Number);
  return new Date(y, m - 1, d, 12).toISOString();
}

/** "14 Jul 2025" in the viewer's language, or "Unknown". */
function formatTakenDate(iso?: string): string {
  if (!iso || Number.isNaN(Date.parse(iso))) return "Unknown";
  return new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

/** A saved list from localStorage (browser only), or the defaults. */
function readSavedList(key: string, defaults: string[]): string[] {
  if (typeof window === "undefined") return defaults;
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? "null");
    return Array.isArray(saved) && saved.every((v) => typeof v === "string") ? saved : defaults;
  } catch {
    return defaults;
  }
}

/** Adds the current value to a list of options if it isn't there yet. */
function withCurrent(options: string[], current: string): string[] {
  return current && !options.includes(current) ? [current, ...options] : options;
}

const DEFAULT_CAMERAS = ["Sony A7 IV", "Canon EOS R5", "Nikon Z7 II", "Fujifilm X-T5", "Leica Q3", "iPhone 15 Pro"];
const DEFAULT_LENSES = ["50mm f/1.4", "24-70mm f/2.8", "85mm f/1.8", "35mm f/1.4", "70-200mm f/2.8", "16-35mm f/2.8"];

// Editor field styles: one height and type size for every input and menu.
const FIELD_BOX =
  "w-full px-3 text-[13px] text-foreground border border-border/70 rounded-md bg-card/40 outline-none placeholder:text-muted-foreground/50 focus:border-foreground/50 focus:ring-2 focus:ring-foreground/10 transition-colors";
const FIELD = `${FIELD_BOX} h-10 lg:h-9`;
const LABEL = "block text-[10px] font-bold uppercase tracking-widest text-muted-foreground mb-1.5";

/** A native menu styled like the text fields, with its own arrow. */
function SelectBox({
  id,
  value,
  onChange,
  children,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  children: React.ReactNode;
}) {
  return (
    <div className="relative">
      <select
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={`${FIELD} appearance-none pr-9 cursor-pointer truncate`}
      >
        {children}
      </select>
      <ChevronDown size={14} aria-hidden className="absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none text-muted-foreground" />
    </div>
  );
}

/** "Type a new name, then Add or Cancel" row (new collection, camera, lens). */
function InlineAdd({
  id,
  value,
  placeholder,
  onChange,
  onAdd,
  onCancel,
}: {
  id: string;
  value: string;
  placeholder: string;
  onChange: (value: string) => void;
  onAdd: () => void;
  onCancel: () => void;
}) {
  return (
    <div className="flex gap-2">
      <input
        id={id}
        type="text"
        value={value}
        autoFocus
        maxLength={60}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") onAdd();
          if (e.key === "Escape") {
            e.stopPropagation();
            onCancel();
          }
        }}
        placeholder={placeholder}
        className={`${FIELD} flex-1 min-w-0`}
      />
      <button type="button" onClick={onAdd} className="h-10 px-3 bg-foreground text-background rounded-md text-xs font-semibold hover:opacity-90 transition-opacity">
        Add
      </button>
      <button type="button" onClick={onCancel} className="h-10 px-3 border border-border rounded-md text-xs hover:bg-muted transition-colors">
        Cancel
      </button>
    </div>
  );
}

export function ViewerModal({ image, isOpen, collections, onClose, onNext, onPrev }: ViewerModalProps) {
  const router = useRouter();
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const [isEditing, setIsEditing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [isMapPickerOpen, setIsMapPickerOpen] = useState(false);

  // New collection typed in the editor (not saved until the photo is saved)
  const [pendingCollection, setPendingCollection] = useState<CollectionOption | null>(null);
  const [isCreatingNewCollection, setIsCreatingNewCollection] = useState(false);
  const [newCollectionInput, setNewCollectionInput] = useState("");

  // Cameras & Lenses Lists
  const [camerasList, setCamerasList] = useState<string[]>(() => readSavedList("oddframed_cameras", DEFAULT_CAMERAS));
  const [lensesList, setLensesList] = useState<string[]>(() => readSavedList("oddframed_lenses", DEFAULT_LENSES));
  const [isAddingCamera, setIsAddingCamera] = useState(false);
  const [newCameraInput, setNewCameraInput] = useState("");
  const [isAddingLens, setIsAddingLens] = useState(false);
  const [newLensInput, setNewLensInput] = useState("");

  // Edit form state
  const [formData, setFormData] = useState({
    title: "",
    collectionSlug: "",
    takenAt: "",
    camera: "",
    lens: "",
    aperture: "",
    shutterSpeed: "",
    iso: "",
    description: "",
    latitude: "",
    longitude: "",
  });

  // Each time a photo is opened, reset the edit form to its saved values
  // (closing forgets the form, so abandoned edits never come back).
  const [formForId, setFormForId] = useState<string | null>(null);
  if (!image && formForId !== null) {
    setFormForId(null);
  }
  if (image && image.id !== formForId) {
    setFormForId(image.id);
    setFormData({
        title: image.title || "",
        collectionSlug: image.collectionSlug || DEFAULT_COLLECTION_SLUG,
        takenAt: toDateInput(image.takenAt),
        camera: image.metadata?.camera || "",
        lens: image.metadata?.lens || "",
        aperture: image.metadata?.aperture || "",
        shutterSpeed: image.metadata?.shutterSpeed || "",
        iso: image.metadata?.iso || "",
        description: image.description || "",
        latitude: image.location ? String(image.location.lat) : "",
        longitude: image.location ? String(image.location.lng) : "",
      });
    setIsEditing(false);
    setEditError(null);
    setDeleteError(null);
    setIsCreatingNewCollection(false);
    setPendingCollection(null);
  }

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!isOpen || isMapPickerOpen) return;
      if (e.key === "Escape") {
        if (isEditing) {
          setIsEditing(false);
        } else {
          onClose();
        }
      }
      if (!isEditing && e.key === "ArrowRight" && onNext) onNext();
      if (!isEditing && e.key === "ArrowLeft" && onPrev) onPrev();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, isEditing, isMapPickerOpen, onClose, onNext, onPrev]);

  useEffect(() => {
    if (isOpen) {
      document.body.style.overflow = "hidden";
    } else {
      document.body.style.overflow = "unset";
    }
    return () => {
      document.body.style.overflow = "unset";
    };
  }, [isOpen]);

  const handleDeletePhoto = async () => {
    if (!image?.id || image.id.startsWith('mock-')) return;
    if (!confirm('Delete this photo permanently? This cannot be undone.')) {
      return;
    }

    try {
      setIsDeleting(true);
      setDeleteError(null);

      const res = await fetch(`/api/photos/${image.id}`, {
        method: 'DELETE',
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || 'Failed to delete photo');
      }

      onClose();
      router.refresh();
    } catch (err) {
      console.error('Failed to delete photo:', err);
      setDeleteError(err instanceof Error && err.message ? err.message : 'Deletion failed');
    } finally {
      setIsDeleting(false);
    }
  };

  const handleSaveCamera = () => {
    if (!newCameraInput.trim()) return;
    const updated = Array.from(new Set([...camerasList, newCameraInput.trim()]));
    setCamerasList(updated);
    setFormData((prev) => ({ ...prev, camera: newCameraInput.trim() }));
    localStorage.setItem("oddframed_cameras", JSON.stringify(updated));
    setNewCameraInput("");
    setIsAddingCamera(false);
  };

  const handleDeleteCamera = (cameraToDelete: string) => {
    const updated = camerasList.filter((c) => c !== cameraToDelete);
    setCamerasList(updated);
    localStorage.setItem("oddframed_cameras", JSON.stringify(updated));
    if (formData.camera === cameraToDelete) {
      setFormData((prev) => ({ ...prev, camera: "" }));
    }
  };

  const handleSaveLens = () => {
    if (!newLensInput.trim()) return;
    const updated = Array.from(new Set([...lensesList, newLensInput.trim()]));
    setLensesList(updated);
    setFormData((prev) => ({ ...prev, lens: newLensInput.trim() }));
    localStorage.setItem("oddframed_lenses", JSON.stringify(updated));
    setNewLensInput("");
    setIsAddingLens(false);
  };

  const handleDeleteLens = (lensToDelete: string) => {
    const updated = lensesList.filter((l) => l !== lensToDelete);
    setLensesList(updated);
    localStorage.setItem("oddframed_lenses", JSON.stringify(updated));
    if (formData.lens === lensToDelete) {
      setFormData((prev) => ({ ...prev, lens: "" }));
    }
  };

  const handleCreateAndSelectCollection = () => {
    const name = newCollectionInput.trim();
    if (!name) return;
    const formattedSlug = slugify(name);

    if (!collections.some((c) => c.slug === formattedSlug)) {
      setPendingCollection({ slug: formattedSlug, title: name });
    }
    setFormData((prev) => ({ ...prev, collectionSlug: formattedSlug }));
    setIsCreatingNewCollection(false);
    setNewCollectionInput("");
  };

  const handleSaveEdit = async () => {
    if (!image?.id) return;

    // 1. Zod Validation Check
    const validation = validatePhotoInput({
      title: formData.title,
      collectionSlug: formData.collectionSlug,
      latitude: formData.latitude ? parseFloat(formData.latitude) : null,
      longitude: formData.longitude ? parseFloat(formData.longitude) : null,
      // Keep the exact original timestamp unless the date was changed.
      takenAt: !formData.takenAt
        ? null
        : formData.takenAt === toDateInput(image.takenAt)
          ? image.takenAt
          : fromDateInput(formData.takenAt),
      camera: formData.camera,
      lens: formData.lens,
      aperture: formData.aperture,
      shutterSpeed: formData.shutterSpeed,
      iso: formData.iso,
      description: formData.description,
    });

    if (!validation.success) {
      setEditError(validation.error || "Invalid parameters");
      return;
    }

    try {
      setIsSaving(true);
      setEditError(null);

      const res = await fetch(`/api/photos/${image.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(validation.data),
      });

      const resData = await res.json();

      if (!res.ok) {
        throw new Error(resData.error || "Failed to update photo metadata");
      }

      setIsEditing(false);
      onClose();
      router.refresh();
    } catch (err) {
      console.error("Failed to update photo:", err);
      setEditError(err instanceof Error && err.message ? err.message : "Failed to save edits");
    } finally {
      setIsSaving(false);
    }
  };

  // AnimatePresence must stay mounted while closing so the exit fade can play;
  // it keeps rendering the last photo until the animation finishes.
  const srcSet = image ? imageSrcSet(image.src, VIEWER_WIDTHS) : undefined;
  const collectionTitle = image
    ? collections.find((c) => c.slug === image.collectionSlug)?.title ?? titleFromSlug(image.collectionSlug)
    : "";
  const collectionOptions = [
    ...collections.filter((c) => c.slug !== DEFAULT_COLLECTION_SLUG),
    ...(pendingCollection && !collections.some((c) => c.slug === pendingCollection.slug) ? [pendingCollection] : []),
  ];

  return (
    <AnimatePresence>
      {isOpen && image && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-[60] flex flex-col wide:flex-row bg-white/95 backdrop-blur-md"
          role="dialog"
          aria-modal="true"
          aria-label={image.title || "Photo"}
          onClick={onClose}
        >

          <div className="absolute top-3 right-3 lg:top-8 lg:right-8 z-[70]">
            <button
              onClick={onClose}
              aria-label="Close"
              className="p-2 text-black/40 hover:text-black transition-colors bg-white/50 rounded-full lg:bg-transparent"
            >
              <X size={24} strokeWidth={1.5} className="lg:w-8 lg:h-8" />
            </button>
          </div>


          <div className={`relative w-full wide:w-[60%] ${isEditing ? "h-[28dvh]" : "h-[45dvh]"} wide:h-dvh shrink-0 flex flex-col items-center justify-center p-2 wide:p-6 lg:p-12 bg-black/5 transition-[height] duration-300`}>
            

            <div className="absolute inset-y-0 left-1 lg:left-8 z-40 hidden wide:flex items-center">
              <button
                onClick={(e) => { e.stopPropagation(); onPrev?.(); }}
                aria-label="Previous photo"
                className="p-2 lg:p-4 text-black/20 hover:text-black transition-colors"
              >
                <ChevronLeft size={36} strokeWidth={1} />
              </button>
            </div>

            <div className="absolute inset-y-0 right-1 lg:right-8 z-40 hidden wide:flex items-center">
              <button
                onClick={(e) => { e.stopPropagation(); onNext?.(); }}
                aria-label="Next photo"
                className="p-2 lg:p-4 text-black/20 hover:text-black transition-colors"
              >
                <ChevronRight size={36} strokeWidth={1} />
              </button>
            </div>

            <motion.div 
              initial={{ scale: 0.98, opacity: 0, y: 10 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.98, opacity: 0, y: -10 }}
              transition={{ type: "spring", damping: 25, stiffness: 300 }}
              className="relative w-full h-full flex items-center justify-center pointer-events-none"
            >
              <motion.img
                src={srcSet ? imageUrl(image.src, { width: 1920 }) : image.src}
                srcSet={srcSet}
                sizes={srcSet ? VIEWER_SIZES : undefined}
                alt={image.title}
                className="object-contain max-h-[100%] max-w-[100%] pointer-events-auto shadow-2xl cursor-grab active:cursor-grabbing"
                onClick={(e) => e.stopPropagation()}
                drag="x"
                dragConstraints={{ left: 0, right: 0 }}
                dragElastic={0.2}
                onDragEnd={(_, { offset }) => {
                  if (offset.x < -50) onNext?.();
                  else if (offset.x > 50) onPrev?.();
                }}
              />
            </motion.div>
          </div>


          <div 
            className={`w-full wide:w-[40%] flex-1 min-h-0 wide:h-dvh overflow-y-auto overscroll-contain bg-white px-5 wide:px-8 lg:px-12 ${isEditing ? "pt-6 wide:pt-16 lg:pt-20" : "py-6 wide:pt-16 wide:pb-8 lg:pt-24 lg:pb-12"} flex flex-col border-t wide:border-t-0 wide:border-l border-border/10`}
            onClick={(e) => e.stopPropagation()}
          >
            {!isEditing ? (
              /* View Mode */
              <div className="my-auto w-full max-w-sm mx-auto space-y-4 lg:space-y-6 flex flex-col items-center text-center">
                <div className="w-full min-w-0">
                  <h2
                    className="text-xl lg:text-3xl font-serif text-foreground leading-snug line-clamp-3 break-words [overflow-wrap:anywhere]"
                    title={image.title || "Untitled"}
                  >
                    {image.title || "Untitled"}
                  </h2>
                  {image.collectionSlug && (
                    <span className="text-[10px] font-extrabold uppercase tracking-widest text-muted-foreground mt-1 inline-block max-w-full break-words">
                      Collection: {collectionTitle}
                    </span>
                  )}
                </div>

                {image.description && (
                  <div className="space-y-2 lg:space-y-4 w-full">
                    <p className="text-xs lg:text-sm text-foreground/80 leading-relaxed font-light line-clamp-4 wide:line-clamp-none break-words [overflow-wrap:anywhere] whitespace-pre-line">
                      {image.description}
                    </p>
                  </div>
                )}

                <div className="pt-4 mt-2 lg:pt-6 border-t border-border/20 space-y-2 lg:space-y-4 w-full max-w-sm mx-auto">
                  <div className="space-y-1 lg:space-y-2.5 text-xs lg:text-sm">
                    <div className="flex justify-between items-center py-1 lg:py-1.5 border-b border-border/10">
                      <span className="text-muted-foreground">Camera</span>
                      <span className="font-medium text-foreground text-right max-w-[60%] truncate" title={image.metadata.camera}>{image.metadata.camera || "Unknown"}</span>
                    </div>
                    
                    <div className="flex justify-between items-center py-1 lg:py-1.5 border-b border-border/10">
                      <span className="text-muted-foreground">Lens</span>
                      <span className="font-medium text-foreground text-right max-w-[60%] truncate" title={image.metadata.lens}>{image.metadata.lens || "Unknown"}</span>
                    </div>

                    <div className="flex justify-between items-center py-1 lg:py-1.5 border-b border-border/10">
                      <span className="text-muted-foreground">Aperture</span>
                      <span className="font-medium text-foreground text-right">{image.metadata.aperture ? `ƒ/${image.metadata.aperture}` : "Unknown"}</span>
                    </div>

                    <div className="flex justify-between items-center py-1 lg:py-1.5 border-b border-border/10">
                      <span className="text-muted-foreground">Shutter Speed</span>
                      <span className="font-medium text-foreground text-right">{image.metadata.shutterSpeed ? `${image.metadata.shutterSpeed}s` : "Unknown"}</span>
                    </div>

                    <div className="flex justify-between items-center py-1 lg:py-1.5 border-b border-border/10">
                      <span className="text-muted-foreground">Taken</span>
                      <span className="font-medium text-foreground text-right">{formatTakenDate(image.takenAt)}</span>
                    </div>

                    <div className="flex justify-between items-center py-1 lg:py-1.5 border-b border-border/10">
                      <span className="text-muted-foreground">ISO</span>
                      <span className="font-medium text-foreground text-right">{image.metadata.iso || "Unknown"}</span>
                    </div>
                  </div>

                  {/* Actions: Edit & Delete Buttons */}
                  {!image.id.startsWith('mock-') && (
                    <div className="pt-4 w-full flex flex-col gap-2">
                      {deleteError && (
                        <p className="text-xs text-destructive mb-1">{deleteError}</p>
                      )}
                      
                      <div className="flex flex-wrap gap-2">
                        <button
                          onClick={() => setIsEditing(true)}
                          className="flex-1 min-w-[8.5rem] whitespace-nowrap flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg border border-border bg-card text-foreground font-medium hover:bg-muted transition-all text-xs"
                        >
                          <Edit3 size={14} /> Edit Parameters
                        </button>
                        
                        <button
                          disabled={isDeleting}
                          onClick={handleDeletePhoto}
                          className="flex-1 min-w-[8.5rem] whitespace-nowrap flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg bg-destructive/10 text-destructive font-medium hover:bg-destructive hover:text-destructive-foreground transition-all text-xs disabled:opacity-50"
                        >
                          {isDeleting ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />} Delete
                        </button>
                      </div>
                    </div>
                  )}
                </div>

              </div>
            ) : (
              /* Edit Mode: same width and calm spacing as the details view */
              <div className="my-auto max-w-sm mx-auto w-full text-left animate-in fade-in">
                {/* No second close button here: Cancel is always in view, Escape works,
                    and the viewer's own X sits right above this corner. */}
                <div className="border-b border-border/40 pb-3 mb-4">
                  <h3 className="text-xs font-bold uppercase tracking-widest">Edit Photo Parameters</h3>
                </div>

                {editError && (
                  <p className="text-xs text-destructive bg-destructive/10 p-2.5 rounded-md border border-destructive/20 mb-4">
                    {editError}
                  </p>
                )}

                {/* The photo */}
                <div className="space-y-4">
                  <div>
                    <label htmlFor="edit-title" className={LABEL}>Title</label>
                    <input
                      id="edit-title"
                      type="text"
                      value={formData.title}
                      maxLength={120}
                      onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                      className={FIELD}
                    />
                  </div>

                  <div>
                    <label htmlFor="edit-collection" className={LABEL}>Collection</label>
                    {!isCreatingNewCollection ? (
                      <>
                        <SelectBox
                          id="edit-collection"
                          value={formData.collectionSlug}
                          onChange={(value) => setFormData({ ...formData, collectionSlug: value })}
                        >
                          <option value="new-collection">New Collection</option>
                          {collectionOptions.map((c) => (
                            <option key={c.slug} value={c.slug}>
                              {c.title}
                            </option>
                          ))}
                        </SelectBox>
                        <button
                          type="button"
                          onClick={() => setIsCreatingNewCollection(true)}
                          className="mt-2 text-[11px] font-medium text-muted-foreground hover:text-foreground flex items-center gap-1 transition-colors"
                        >
                          <Plus size={12} /> Create new collection and move photo
                        </button>
                      </>
                    ) : (
                      <InlineAdd
                        id="edit-collection"
                        value={newCollectionInput}
                        placeholder="New collection name"
                        onChange={setNewCollectionInput}
                        onAdd={handleCreateAndSelectCollection}
                        onCancel={() => setIsCreatingNewCollection(false)}
                      />
                    )}
                  </div>

                  <div>
                    <label htmlFor="edit-date" className={LABEL}>Date Taken</label>
                    <input
                      id="edit-date"
                      type="date"
                      value={formData.takenAt}
                      onChange={(e) => setFormData({ ...formData, takenAt: e.target.value })}
                      className={`${FIELD} cursor-pointer`}
                    />
                  </div>

                  <div>
                    <label htmlFor="edit-description" className={LABEL}>Description</label>
                    <textarea
                      id="edit-description"
                      rows={2}
                      value={formData.description}
                      onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                      className={`${FIELD_BOX} py-2 leading-relaxed resize-none`}
                    />
                  </div>
                </div>

                {/* The camera */}
                <div className="space-y-4 border-t border-border/30 pt-4 mt-4">
                  <div>
                    <div className="flex justify-between items-center gap-2 mb-1.5">
                      <label htmlFor="edit-camera" className={`${LABEL} mb-0`}>Camera</label>
                      {formData.camera && camerasList.includes(formData.camera) && !isAddingCamera && (
                        <button
                          type="button"
                          onClick={() => handleDeleteCamera(formData.camera)}
                          className="text-[10px] text-muted-foreground hover:text-destructive flex items-center gap-1 transition-colors"
                          title="Remove this camera from your list"
                        >
                          <Trash size={10} /> Remove from list
                        </button>
                      )}
                    </div>
                    {!isAddingCamera ? (
                      <SelectBox
                        id="edit-camera"
                        value={formData.camera}
                        onChange={(value) => {
                          if (value === "__add_new__") setIsAddingCamera(true);
                          else setFormData({ ...formData, camera: value });
                        }}
                      >
                        <option value="">Select Camera...</option>
                        {withCurrent(camerasList, formData.camera).map((cam) => (
                          <option key={cam} value={cam}>
                            {cam}
                          </option>
                        ))}
                        <option value="__add_new__">+ Add Custom Camera...</option>
                      </SelectBox>
                    ) : (
                      <InlineAdd
                        id="edit-camera"
                        value={newCameraInput}
                        placeholder="e.g. Sony A7 IV"
                        onChange={setNewCameraInput}
                        onAdd={handleSaveCamera}
                        onCancel={() => setIsAddingCamera(false)}
                      />
                    )}
                  </div>

                  <div>
                    <div className="flex justify-between items-center gap-2 mb-1.5">
                      <label htmlFor="edit-lens" className={`${LABEL} mb-0`}>Lens</label>
                      {formData.lens && lensesList.includes(formData.lens) && !isAddingLens && (
                        <button
                          type="button"
                          onClick={() => handleDeleteLens(formData.lens)}
                          className="text-[10px] text-muted-foreground hover:text-destructive flex items-center gap-1 transition-colors"
                          title="Remove this lens from your list"
                        >
                          <Trash size={10} /> Remove from list
                        </button>
                      )}
                    </div>
                    {!isAddingLens ? (
                      <SelectBox
                        id="edit-lens"
                        value={formData.lens}
                        onChange={(value) => {
                          if (value === "__add_new__") setIsAddingLens(true);
                          else setFormData({ ...formData, lens: value });
                        }}
                      >
                        <option value="">Select Lens...</option>
                        {withCurrent(lensesList, formData.lens).map((l) => (
                          <option key={l} value={l}>
                            {l}
                          </option>
                        ))}
                        <option value="__add_new__">+ Add Custom Lens...</option>
                      </SelectBox>
                    ) : (
                      <InlineAdd
                        id="edit-lens"
                        value={newLensInput}
                        placeholder="e.g. 50mm f/1.4"
                        onChange={setNewLensInput}
                        onAdd={handleSaveLens}
                        onCancel={() => setIsAddingLens(false)}
                      />
                    )}
                  </div>

                  <div className="grid grid-cols-3 gap-3">
                    <div className="min-w-0">
                      <label htmlFor="edit-aperture" className={LABEL}>Aperture</label>
                      <input
                        id="edit-aperture"
                        type="text"
                        inputMode="decimal"
                        value={formData.aperture}
                        onChange={(e) => setFormData({ ...formData, aperture: e.target.value })}
                        className={FIELD}
                        placeholder="1.8"
                      />
                    </div>
                    <div className="min-w-0">
                      <label htmlFor="edit-shutter" className={LABEL}>Shutter</label>
                      <input
                        id="edit-shutter"
                        type="text"
                        value={formData.shutterSpeed}
                        onChange={(e) => setFormData({ ...formData, shutterSpeed: e.target.value })}
                        className={FIELD}
                        placeholder="1/1000"
                      />
                    </div>
                    <div className="min-w-0">
                      <label htmlFor="edit-iso" className={LABEL}>ISO</label>
                      <input
                        id="edit-iso"
                        type="text"
                        inputMode="numeric"
                        value={formData.iso}
                        onChange={(e) => setFormData({ ...formData, iso: e.target.value })}
                        className={FIELD}
                        placeholder="100"
                      />
                    </div>
                  </div>
                </div>

                {/* The place */}
                <div className="border-t border-border/30 pt-4 mt-4">
                  <div className="flex justify-between items-center gap-2 mb-1.5">
                    <span className={`${LABEL} mb-0`}>Location</span>
                    <button
                      type="button"
                      onClick={() => setIsMapPickerOpen(true)}
                      className="text-[11px] font-semibold text-foreground/80 hover:text-foreground flex items-center gap-1 px-2.5 py-1 rounded-full border border-border/70 hover:border-foreground/50 bg-card/40 transition-colors"
                      title="Pick location on map"
                    >
                      <MapPin size={12} className="text-destructive" /> Pick on Map
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <input
                      type="text"
                      inputMode="decimal"
                      aria-label="Latitude"
                      value={formData.latitude}
                      onChange={(e) => setFormData({ ...formData, latitude: e.target.value })}
                      className={FIELD}
                      placeholder="Latitude"
                    />
                    <input
                      type="text"
                      inputMode="decimal"
                      aria-label="Longitude"
                      value={formData.longitude}
                      onChange={(e) => setFormData({ ...formData, longitude: e.target.value })}
                      className={FIELD}
                      placeholder="Longitude"
                    />
                  </div>
                </div>

                {/* Stays in view while the form scrolls on small screens */}
                <div className="sticky bottom-0 z-10 -mx-1 px-1 pt-3 pb-6 mt-3 bg-white flex gap-2">
                  <button
                    disabled={isSaving}
                    onClick={() => setIsEditing(false)}
                    className="flex-1 h-10 rounded-lg border border-border bg-card font-medium hover:bg-muted transition-colors text-xs"
                  >
                    Cancel
                  </button>
                  <button
                    disabled={isSaving}
                    onClick={handleSaveEdit}
                    className="flex-1 h-10 rounded-lg bg-foreground text-background font-medium hover:opacity-90 transition-opacity text-xs flex items-center justify-center gap-1.5 disabled:opacity-50 whitespace-nowrap"
                  >
                    {isSaving ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />} Save Parameters
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Interactive Map Picker Modal */}
          <MapPickerModal
            isOpen={isMapPickerOpen}
            initialLat={formData.latitude ? parseFloat(formData.latitude) : undefined}
            initialLng={formData.longitude ? parseFloat(formData.longitude) : undefined}
            onClose={() => setIsMapPickerOpen(false)}
            onSelectLocation={(lat, lng) => {
              setFormData((prev) => ({
                ...prev,
                latitude: lat.toFixed(6),
                longitude: lng.toFixed(6),
              }));
            }}
          />

        </motion.div>
      )}
    </AnimatePresence>
  );
}
