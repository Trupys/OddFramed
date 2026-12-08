"use client";

import React, { useState, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { Upload, X, MapPin, Calendar, ChevronLeft, Plus, AlertCircle, Edit2, CheckCircle2, Loader2, Zap, ImagePlus, ShieldCheck, Camera, Info } from "lucide-react";
import Map, { type MapRef } from 'react-map-gl/mapbox';
import 'mapbox-gl/dist/mapbox-gl.css';
import { DayPicker } from 'react-day-picker';
import { format, parseISO } from 'date-fns';
import 'react-day-picker/style.css';
import { readPhotoMetadata, type PhotoMetadata } from '@/lib/exif';
import { PHOTO_EXTENSIONS } from '@/lib/photo-format';
import { preparePhoto, makeThumbnail, PhotoNotSupportedError, MAX_ORIGINAL_BYTES } from '@/lib/photo-prepare';
import { suggestedTitle } from '@/lib/photo-title';
import { placeName } from '@/lib/geocode';
import { useFocusTrap } from '@/lib/use-focus-trap';
import { MapPickerModal } from '@/components/viewer/MapPickerModal';
import { formatBytes, SERVER_UPLOAD_LIMIT } from '@/lib/constants';
import { removeLocation } from '@/lib/photo-format';
import { PricingModal } from '@/components/pricing/PricingModal';
import { useIsClient } from '@/lib/use-is-client';
import { useIsDark } from '@/lib/use-theme';
import { applyMapLook, mapStyle, type MapView } from '@/lib/map-style';
import { MapViewSwitch } from '@/components/map/MapViewToggle';
import { Switch } from '@/components/ui/Switch';
import { CollectionPicker } from '@/components/upload/CollectionPicker';
import { PLANS } from '@/lib/plans';
import { LocationHelp, QUICK_TIP, detectDevice } from '@/components/upload/LocationHelp';

type UploadModalProps = {
  isOpen: boolean;
  onClose: () => void;
  /** Called after at least one photo was uploaded, to refresh the page data. */
  onUploaded?: () => void;
  /** Collection to put new photos in (the one being viewed), if any. */
  defaultCollection?: string;
  /** False until Stripe is set up (the pricing window then says "Coming soon"). */
  paymentsEnabled?: boolean;
  /** Remove GPS from the uploaded files (Settings); the map location is still saved. */
  stripLocation?: boolean;
  /** Titles of the user's collections, offered as suggestions. */
  collectionTitles?: string[];
  /** The plan's photo limit and how many more photos fit, when the window opened. */
  planLimit?: { plan: string; photoLimit: number; photosLeft: number };
};

/**
 * Photos one upload window takes at a time. Each one is read, checked and
 * given a preview before the upload can start, so a few thousand at once
 * would mean a long wait (and a lot of memory on a phone). Bigger libraries
 * go in rounds: the window says so.
 */
const MAX_AT_ONCE = 500;
/** Photos sent at the same time: faster than one by one, gentle on slow connections. */
const UPLOADS_AT_ONCE = 3;

// "image/*" lets phones offer their photo library (iPhones then hand over
// HEIC photos as JPEG); the extensions add RAW files from cameras.
const ACCEPT_ATTRIBUTE = ["image/*", ...PHOTO_EXTENSIONS.map((ext) => `.${ext}`)].join(",");

function isAcceptedFile(file: File): boolean {
  const ext = file.name.toLowerCase().split(".").pop() ?? "";
  if (PHOTO_EXTENSIONS.includes(ext)) return true;
  // Unusual extensions are fine if the browser knows it's an image (never SVG: it can hold scripts).
  return file.type.startsWith("image/") && file.type !== "image/svg+xml";
}

/** Camera settings read from the file, sent along with the upload. */
function exifFields(meta: PhotoMetadata) {
  return {
    camera: meta.camera ?? null,
    lens: meta.lens ?? null,
    aperture: meta.aperture ?? null,
    shutterSpeed: meta.shutterSpeed ?? null,
    iso: meta.iso ?? null,
    focalLength: meta.focalLength ?? null,
    exposureBias: meta.exposureBias ?? null,
    width: meta.width ?? null,
    height: meta.height ?? null,
  };
}

/** "Canon EOS R6 · RF 24-70mm · 35 mm · ƒ/2.8 · 1/250s · ISO 400" */
function cameraSummary(meta: PhotoMetadata): string {
  return [
    meta.camera,
    meta.lens,
    meta.focalLength,
    meta.aperture && `ƒ/${meta.aperture}`,
    meta.shutterSpeed && `${meta.shutterSpeed}s`,
    meta.iso && `ISO ${meta.iso}`,
    meta.exposureBias,
  ]
    .filter(Boolean)
    .join(" · ");
}

type UploadItem = {
  id: string;
  file: File;
  previewUrl: string;
  name: string;
  date: string;
  /** The location as shown and typed ("48.8584, 2.2945"). */
  location: string;
  /** The location that is saved: set from the photo's GPS, the typed text or the map. */
  coordinates?: { lat: number; lng: number };
  status?: 'pending' | 'uploading' | 'success' | 'error';
  progress?: number;
  errorMessage?: string;
  /**
   * This photo's own collection: used when the photos don't all go to one
   * collection, or when this one is set to go to a different one.
   */
  collection?: string;
  /** "Different collection": this photo skips the one collection the others go to. */
  ownCollection?: boolean;
  meta: PhotoMetadata;
  /** Small preview for galleries and the map (made in the browser). */
  thumb: File | null;
  /** Shown on the tile and in the details, e.g. "only a small preview in this RAW file". */
  note?: string;
  /** Place name looked up for the location when uploading. */
  place?: string;
};

export function UploadModal({ isOpen, onClose, onUploaded, defaultCollection, paymentsEnabled = false, stripLocation = true, collectionTitles = [], planLimit }: UploadModalProps) {
  const mounted = useIsClient();
  const [items, setItems] = useState<UploadItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const objectUrlsRef = useRef<Set<string>>(new Set());
  const [isDragging, setIsDragging] = useState(false);
  const [showWarning, setShowWarning] = useState(false);
  const [showDiscardWarning, setShowDiscardWarning] = useState(false);
  /** How to keep the location in photos (iPhone, Android, computer). */
  const [showLocationHelp, setShowLocationHelp] = useState(false);
  const [device] = useState(detectDevice);
  const [isCalendarOpen, setIsCalendarOpen] = useState(false);
  /**
   * idle: choosing photos and details. uploading: the progress bar shows and
   * nothing can change. done: every photo is up; the window stays exactly as
   * it is until it closes (no jump back to its start first).
   */
  const [phase, setPhase] = useState<'idle' | 'uploading' | 'done'>('idle');
  const isUploadingGlobal = phase !== 'idle';
  /** The photos in the current (or last) upload, for the overall progress bar. */
  const [runIds, setRunIds] = useState<string[]>([]);
  const closeTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [mapView, setMapView] = useState<MapView>('map');
  const miniMapRef = useRef<MapRef>(null);
  const isDark = useIsDark();
  const [isPricingModalOpen, setIsPricingModalOpen] = useState(false);
  /** Files still being read and converted (shown as "Preparing…" tiles). */
  const [preparing, setPreparing] = useState(0);
  /** All photos go to one collection (the switch above the photos), unless one is set to a different one. */
  const [oneCollection, setOneCollection] = useState(true);
  /** That one collection. */
  const [batchCollection, setBatchCollection] = useState(defaultCollection ?? "");
  /** Photos being given a location one after another: their ids, which one is open, and the last spot picked. */
  const [locating, setLocating] = useState<{ ids: string[]; at: number; last?: { lat: number; lng: number } } | null>(null);
  /**
   * Moving the mini map of a photo that already has a location only asks
   * first (an accidental drag must not change it): the spot it was moved to,
   * and which photo's location may move without asking (set or confirmed here).
   */
  const [pendingSpot, setPendingSpot] = useState<{ id: string; lat: number; lng: number } | null>(null);
  const [movable, setMovable] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  useFocusTrap(dialogRef, isOpen && !isPricingModalOpen && !locating);
  
  const [viewState, setViewState] = useState({
    longitude: 0,
    latitude: 20,
    zoom: 1
  });

  useEffect(() => {
    const objectUrls = objectUrlsRef.current;
    return () => {
      objectUrls.forEach(url => URL.revokeObjectURL(url));
      clearTimeout(closeTimer.current);
    };
  }, []);

  /** Photos the plan had room for when this window opened; the photos in it count against that. */
  const [roomAtOpen] = useState(planLimit?.photosLeft ?? Infinity);
  const planName = PLANS.find((p) => p.id === planLimit?.plan.toLowerCase())?.name ?? "current";
  const roomLeft = () => roomAtOpen - items.length - preparing;
  const planFullMessage = () =>
    items.length + preparing > 0
      ? `These photos fill the ${planName} plan's ${planLimit?.photoLimit} photos.`
      : `You've used all ${planLimit?.photoLimit} photos on the ${planName} plan.`;
  const askAboutPlans = (message: string) => {
    if (window.confirm(`${message}\n\nSee the plans with room for more?`)) setIsPricingModalOpen(true);
  };

  const windowRoomLeft = () => MAX_AT_ONCE - items.length - preparing;
  const windowFullMessage = `This window takes up to ${MAX_AT_ONCE} photos at a time. Upload these first, then add the next ones.`;

  /** The photo picker, unless the plan (or this window) has no room left. */
  const openPicker = () => {
    if (roomLeft() <= 0) askAboutPlans(planFullMessage());
    else if (windowRoomLeft() <= 0) window.alert(windowFullMessage);
    else fileInputRef.current?.click();
  };

  // While photos are being sent: warn before the page is closed or left, and
  // keep the screen on (a phone that locks itself stops the upload).
  useEffect(() => {
    if (phase !== 'uploading') return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    let lock: WakeLockSentinel | null = null;
    let stopped = false;
    const keepAwake = () => {
      if (document.visibilityState !== 'visible' || !('wakeLock' in navigator)) return;
      navigator.wakeLock.request('screen').then(
        (sentinel) => {
          if (stopped) sentinel.release().catch(() => {});
          else lock = sentinel;
        },
        () => {}, // not allowed (battery saver, older browser): uploads still work
      );
    };
    keepAwake();
    // The screen lock is dropped when the tab is hidden: take it again on return.
    document.addEventListener('visibilitychange', keepAwake);
    return () => {
      stopped = true;
      window.removeEventListener('beforeunload', warn);
      document.removeEventListener('visibilitychange', keepAwake);
      lock?.release().catch(() => {});
    };
  }, [phase]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      addFiles(Array.from(e.target.files));
    }
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const addFiles = async (files: File[]) => {
    const skipped = files.filter((file) => !isAcceptedFile(file));
    if (skipped.length > 0) {
      window.alert(
        `Skipped ${skipped.length} file${skipped.length === 1 ? "" : "s"} (${skipped.map((f) => f.name).slice(0, 3).join(", ")}${skipped.length > 3 ? ", …" : ""}). They aren't photos.`
      );
    }

    // Only as many as the plan, and this window, have room for (the photo
    // picker can't be told a maximum). Extra photos aren't read at all.
    const photos = files.filter(isAcceptedFile);
    const planRoom = Math.max(0, roomLeft());
    const windowRoom = Math.max(0, windowRoomLeft());
    const room = Math.min(planRoom, windowRoom);
    const accepted = photos.slice(0, room);
    const added = `only the first ${room} of the ${photos.length} you chose ${room === 1 ? "was" : "were"} added`;
    if (photos.length > room && planRoom <= windowRoom) {
      askAboutPlans(
        room === 0
          ? planFullMessage()
          : `The ${planName} plan has room for ${room} more photo${room === 1 ? "" : "s"}, so ${added}.`,
      );
    } else if (photos.length > room) {
      window.alert(
        room === 0
          ? windowFullMessage
          : `This window takes up to ${MAX_AT_ONCE} photos at a time, so ${added}. Upload them, then add the rest: they all go to the same map.`,
      );
    }
    const failed: string[] = [];
    setPreparing((n) => n + accepted.length);

    for (const file of accepted) {
      try {
        if (file.size > MAX_ORIGINAL_BYTES) {
          throw new PhotoNotSupportedError(`It's larger than ${formatBytes(MAX_ORIGINAL_BYTES)}.`);
        }
        const bytes = new Uint8Array(await file.arrayBuffer());
        // The photo's own metadata (GPS, date taken, camera settings), then a
        // version every browser can show (RAW, HEIC and TIFF become JPEG).
        const meta = await readPhotoMetadata(file, bytes);
        const prepared = await preparePhoto(file, bytes, { orientation: meta.orientation, tags: meta.tags, keepLocation: !stripLocation });
        meta.width = prepared.width;
        meta.height = prepared.height;

        const thumb = await makeThumbnail(prepared.file).catch(() => null);
        const url = URL.createObjectURL(thumb ?? prepared.file);
        objectUrlsRef.current.add(url);
        const gps = meta.lat !== undefined && meta.lng !== undefined ? { lat: meta.lat, lng: meta.lng } : null;

        const item: UploadItem = {
          id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`,
          file: prepared.file,
          previewUrl: url,
          name: suggestedTitle(file.name, meta.takenAt),
          // No date in the file: leave it empty rather than guess "today".
          date: meta.takenAt || "",
          location: gps ? `${gps.lat.toFixed(4)}, ${gps.lng.toFixed(4)}` : "",
          coordinates: gps || undefined,
          status: 'pending',
          progress: 0,
          meta,
          collection: "",
          thumb,
          note: prepared.note,
        };
        setItems(prev => [...prev, item]);
      } catch (error) {
        console.warn(`Could not prepare ${file.name}:`, error);
        failed.push(`${file.name}: ${error instanceof PhotoNotSupportedError ? error.message : "This file couldn't be opened."}`);
      } finally {
        setPreparing((n) => n - 1);
      }
    }

    if (failed.length > 0) {
      window.alert(`${failed.length === 1 ? "This photo" : "These photos"} couldn't be added:\n\n${failed.slice(0, 5).join("\n")}${failed.length > 5 ? "\n…" : ""}`);
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      addFiles(Array.from(e.dataTransfer.files));
    }
  };

  const removeItem = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const item = items.find(i => i.id === id);
    if (item) {
      URL.revokeObjectURL(item.previewUrl);
      objectUrlsRef.current.delete(item.previewUrl);
    }
    setItems(prev => prev.filter(i => i.id !== id));
    if (selectedId === id) setSelectedId(null);
  };

  /** Where a photo goes when the photos don't share one collection and it has none of its own. */
  const fallbackCollection = defaultCollection?.trim() || 'Unsorted';
  /** The collection name a photo goes to. */
  const collectionFor = (item: UploadItem) => {
    const own = item.collection?.trim();
    if (oneCollection) return (item.ownCollection && own) || batchCollection.trim() || 'unsorted';
    return own || fallbackCollection;
  };
  /** The user's collections, offered in the collection fields. */
  const collectionOptions = [
    ...new Set([...collectionTitles, ...(collectionTitles.some((t) => t.toLowerCase() === 'unsorted') ? [] : ['Unsorted'])]),
  ];

  const updateItem = <K extends keyof UploadItem>(id: string, field: K, value: UploadItem[K]) => {
    setItems(prev => prev.map(item => item.id === id ? { ...item, [field]: value } : item));
  };

  const handleUploadAttempt = () => {
    if (missingLocation.length > 0) {
      setShowWarning(true);
    } else {
      executeUpload();
    }
  };

  // Backup route through our server, for when the browser can't reach photo
  // storage directly. It only takes photos up to SERVER_UPLOAD_LIMIT, which
  // keeps each request small.
  const uploadViaServer = (item: UploadItem): Promise<boolean> => {
    return new Promise((resolve) => {
      const coords = item.coordinates;
      const formData = new FormData();
      formData.append('file', item.file);
      formData.append('title', item.name || item.file.name);
      formData.append('collectionSlug', collectionFor(item));
      if (item.thumb) formData.append('thumb', item.thumb);
      if (item.place) formData.append('place', item.place);
      if (coords?.lat != null) formData.append('latitude', String(coords.lat));
      if (coords?.lng != null) formData.append('longitude', String(coords.lng));
      if (item.date) formData.append('takenAt', item.date);
      for (const [field, value] of Object.entries(exifFields(item.meta))) {
        if (value != null) formData.append(field, String(value));
      }

      const xhr = new XMLHttpRequest();
      xhr.open('POST', '/api/upload/file', true);

      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable) {
          const percentComplete = Math.round((event.loaded / event.total) * 95);
          updateItem(item.id, 'progress', Math.max(20, percentComplete));
        }
      };

      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          updateItem(item.id, 'progress', 100);
          updateItem(item.id, 'status', 'success');
          resolve(true);
          return;
        }
        let message = `Upload failed (error ${xhr.status}). Please try again.`;
        if (xhr.status === 413) message = `This photo is too large for the backup upload (max ${formatBytes(SERVER_UPLOAD_LIMIT)}).`;
        try {
          const res = JSON.parse(xhr.responseText);
          if (res.error) message = res.details || res.error;
        } catch {
          // not JSON (e.g. a proxy error page): keep the message above
        }
        fail(item, message);
        resolve(false);
      };

      xhr.onerror = () => {
        fail(item, "Couldn't connect. Check your internet connection and try again.");
        resolve(false);
      };

      xhr.send(formData);
    });
  };

  const fail = (item: UploadItem, message: string) => {
    updateItem(item.id, 'status', 'error');
    updateItem(item.id, 'errorMessage', message);
  };

  // The direct upload to photo storage didn't work. Small photos can still go
  // through our server; for larger ones, find out why and say so.
  const handleDirectFailure = async (item: UploadItem): Promise<boolean> => {
    if (item.file.size <= SERVER_UPLOAD_LIMIT) return uploadViaServer(item);
    let storage: string | undefined;
    try {
      storage = (await (await fetch('/api/upload/status')).json()).storage;
    } catch {
      // no answer: treat as a connection problem
    }
    fail(
      item,
      storage === 'unavailable'
        ? "Photo storage isn't accepting uploads right now. Please try again later."
        : "Couldn't reach photo storage. Check your connection (or turn off a blocker for this site) and try again.",
    );
    return false;
  };

  /**
   * The file as uploaded. The location is saved with the photo for the map,
   * but the file anyone can download no longer reveals it. Done here, one
   * photo at a time, rather than when photos are added: a cleaned copy lives
   * in memory, and dozens of them at once was too much for phones.
   */
  const fileToSend = async (file: File): Promise<File> => {
    if (!stripLocation) return file;
    const cleaned = removeLocation(new Uint8Array(await file.arrayBuffer()));
    return new File([cleaned as BlobPart], file.name, { type: file.type });
  };

  const uploadSingleItem = async (original: UploadItem): Promise<boolean> => {
    updateItem(original.id, 'status', 'uploading');
    updateItem(original.id, 'errorMessage', undefined);
    updateItem(original.id, 'progress', 5);
    // A place name for the photo's location ("Glenfinnan, United Kingdom").
    const where = original.coordinates;
    const place = where ? await placeName(where.lat, where.lng) : undefined;
    let file: File;
    try {
      file = await fileToSend(original.file);
    } catch (error) {
      console.warn(`Could not remove the location from ${original.file.name}:`, error);
      fail(original, "This photo couldn't be prepared for upload. Remove it and add it again.");
      return false;
    }
    const item: UploadItem = { ...original, place, file };
    return new Promise((resolve) => {
      updateItem(item.id, 'progress', 10);
      const coords = item.coordinates;

      // 1. Ask our server for a one-time upload address (checks the plan's limits).
      fetch('/api/upload/presign', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileName: item.file.name,
          fileSize: item.file.size,
          contentType: item.file.type || 'image/jpeg',
          thumb: Boolean(item.thumb),
          // So a full plan is told before the file is sent (checked again when it's saved).
          collectionSlug: collectionFor(item),
        }),
      })
        .then(async (res) => {
          if (!res.ok) {
            const errData = await res.json().catch(() => ({}));
            const error = new Error(errData.details || errData.error || 'The upload could not be started. Please try again.');
            // 4xx means "not allowed" (limits, file type): retrying won't help.
            (error as Error & { final?: boolean }).final = res.status < 500;
            throw error;
          }
          return res.json();
        })
        .then(({ uploadUrl, r2Key, contentType, thumbUploadUrl }) => {
          // 2. Send the file straight to photo storage.
          const xhr = new XMLHttpRequest();
          xhr.open('PUT', uploadUrl, true);
          xhr.setRequestHeader('Content-Type', contentType || item.file.type || 'image/jpeg');

          xhr.upload.onprogress = (event) => {
            if (event.lengthComputable) {
              const percentComplete = Math.round((event.loaded / event.total) * 90);
              updateItem(item.id, 'progress', Math.max(15, percentComplete));
            }
          };

          xhr.onload = () => {
            if (xhr.status >= 200 && xhr.status < 300) {
              updateItem(item.id, 'progress', 95);

              // 3. Its small preview (optional: the photo still works without one),
              //    then save the photo's details.
              const sendThumb: Promise<unknown> =
                item.thumb && thumbUploadUrl
                  ? fetch(thumbUploadUrl, { method: 'PUT', headers: { 'Content-Type': 'image/jpeg' }, body: item.thumb }).catch(() => null)
                  : Promise.resolve();
              sendThumb.then(() => fetch('/api/upload/commit', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  title: item.name || item.file.name,
                  fileName: item.file.name,
                  r2Key,
                  collectionSlug: collectionFor(item),
                  place: item.place ?? null,
                  latitude: coords?.lat ?? null,
                  longitude: coords?.lng ?? null,
                  takenAt: item.date,
                  ...exifFields(item.meta),
                }),
              }))
                .then(async (commitRes) => {
                  if (!commitRes.ok) {
                    const commitErr = await commitRes.json().catch(() => ({}));
                    throw new Error(commitErr.details || commitErr.error || "The photo was uploaded but couldn't be saved. Please try again.");
                  }
                  updateItem(item.id, 'progress', 100);
                  updateItem(item.id, 'status', 'success');
                  resolve(true);
                })
                .catch((commitErr) => {
                  fail(item, commitErr instanceof Error && commitErr.message ? commitErr.message : "The photo couldn't be saved. Please try again.");
                  resolve(false);
                });
            } else {
              console.warn(`Direct upload to storage returned ${xhr.status}.`);
              handleDirectFailure(item).then(resolve);
            }
          };

          // Status 0: blocked (storage settings, a blocker extension) or offline.
          xhr.onerror = () => {
            console.warn('Direct upload to storage failed (network or CORS).');
            handleDirectFailure(item).then(resolve);
          };

          xhr.send(item.file);
        })
        .catch((err) => {
          if (err.final) {
            fail(item, err.message);
            resolve(false);
          } else if (err instanceof TypeError) {
            // fetch() itself failed: offline.
            fail(item, "Couldn't connect. Check your internet connection and try again.");
            resolve(false);
          } else {
            console.warn('Upload could not be started:', err);
            fail(item, err.message || 'The upload could not be started. Please try again.');
            resolve(false);
          }
        });
    });
  };

  // A few photos at a time, in order; one that fails is marked and the rest carry on.
  const executeUpload = async () => {
    setShowWarning(false);
    const batch = items.filter(i => i.status !== 'success');
    setRunIds(batch.map((i) => i.id));
    setPhase('uploading');

    let uploaded = 0;
    let failed = 0;
    const queue = [...batch];
    const sender = async () => {
      for (let item = queue.shift(); item; item = queue.shift()) {
        if (await uploadSingleItem(item)) uploaded += 1;
        else failed += 1;
      }
    };
    await Promise.all(Array.from({ length: Math.min(UPLOADS_AT_ONCE, queue.length) }, sender));

    // Show the new photos on the map, in collections and in the usage bars.
    if (uploaded > 0) onUploaded?.();
    if (failed > 0) {
      // The failed photos stay, with what went wrong, to try again.
      setPhase('idle');
      return;
    }
    setPhase('done');
    closeTimer.current = setTimeout(() => {
      setItems([]);
      setSelectedId(null);
      onClose();
    }, 900);
  };

  const handleCloseClick = () => {
    if (items.length > 0) {
      setShowDiscardWarning(true);
    } else {
      handleForceClose();
    }
  };

  const handleForceClose = () => {
    setItems([]);
    setSelectedId(null);
    setShowWarning(false);
    setShowDiscardWarning(false);
    setPhase('idle');
    onClose();
  };

  const selectedItem = items.find(i => i.id === selectedId);

  // Opening a photo centers the mini map on its location (or the world).
  const selectItem = (item: UploadItem) => {
    const coords = item.coordinates;
    setViewState(coords ? { longitude: coords.lng, latitude: coords.lat, zoom: 4 } : { longitude: 0, latitude: 20, zoom: 1 });
    setSelectedId(item.id);
    setPendingSpot(null);
    setMovable(coords ? null : item.id);
  };

  const placeSelected = (id: string, lat: number, lng: number) => {
    updateItem(id, 'coordinates', { lat, lng });
    updateItem(id, 'location', `${lat.toFixed(4)}, ${lng.toFixed(4)}`);
    setMovable(id);
  };

  // Escape steps back: closes the calendar or a warning, leaves a photo's
  // details, then closes the window (asking first if photos are staged).
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || isUploadingGlobal || isPricingModalOpen) return;
      event.preventDefault();
      if (locating) setLocating(null);
      else if (showLocationHelp) setShowLocationHelp(false);
      else if (isCalendarOpen) setIsCalendarOpen(false);
      else if (showWarning) setShowWarning(false);
      else if (showDiscardWarning) setShowDiscardWarning(false);
      else if (selectedId) setSelectedId(null);
      else handleCloseClick();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const missingLocation = items.filter((i) => i.status !== 'success' && !i.coordinates);
  const waiting = items.filter((i) => i.status !== 'success').length;
  const failedCount = items.filter((i) => i.status === 'error').length;

  // The whole upload's progress: finished photos (uploaded or failed) count in full.
  // Looked up by id: with hundreds of photos, searching the list for each one
  // on every progress update made the window crawl.
  const byId = new globalThis.Map(items.map((i) => [i.id, i] as const));
  const run = runIds.flatMap((id) => byId.get(id) ?? []);
  const finished = run.filter((i) => i.status === 'success' || i.status === 'error').length;
  const overall = run.length
    ? Math.round(run.reduce((sum, i) => sum + (i.status === 'success' || i.status === 'error' ? 100 : i.status === 'uploading' ? i.progress ?? 0 : 0), 0) / run.length)
    : 0;

  // Placing the photos without a location, one at a time.
  const startLocating = () => {
    setShowWarning(false);
    setLocating({ ids: missingLocation.map((i) => i.id), at: 0 });
  };
  const nextToLocate = (picked?: { lat: number; lng: number }) =>
    setLocating((current) => {
      if (!current || current.at + 1 >= current.ids.length) return null;
      return { ...current, at: current.at + 1, last: picked ?? current.last };
    });
  const locatingItem = locating ? items.find((i) => i.id === locating.ids[locating.at]) : undefined;
  // The map starts at the last spot picked, or where another photo of this batch was taken.
  const locatingStart = locating?.last ?? items.find((i) => i.coordinates)?.coordinates;

  if (!isOpen || !mounted) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center p-4 sm:p-6 bg-background/60 backdrop-blur-sm animate-fade-in"
      onMouseDown={(e) => {
        // A click on the dimmed background steps back, like Escape.
        if (e.target !== e.currentTarget || isUploadingGlobal) return;
        if (selectedId) setSelectedId(null);
        else handleCloseClick();
      }}
    >
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-label="Upload photos" className="relative bg-card w-full max-w-4xl max-h-[90dvh] rounded-xl shadow-2xl border border-border flex flex-col overflow-hidden outline-none">
        
        {/* Missing Location Warning Overlay */}
        {showWarning && (
          <div className="absolute inset-0 z-50 bg-background/80 backdrop-blur-sm flex items-center justify-center p-6 animate-fade-in">
            <div className="bg-card border border-border rounded-xl shadow-2xl p-8 max-w-md w-full text-center flex flex-col items-center">
              <div className="w-16 h-16 bg-destructive/10 text-destructive rounded-full flex items-center justify-center mb-6">
                <AlertCircle size={32} />
              </div>
              <h3 className="text-2xl font-bold mb-2 tracking-tight">Missing Locations</h3>
              <p className="text-muted-foreground mb-8 leading-relaxed">
                {missingLocation.length === 1 ? "One photo has" : `${missingLocation.length} photos have`} no location, so {missingLocation.length === 1 ? "it won't" : "they won't"} appear on your map. You can also add a location later by editing the photo.
              </p>
              <div className="flex gap-4 w-full">
                <button 
                  onClick={startLocating}
                  className="flex-1 py-2.5 rounded-lg border border-border font-medium text-foreground/75 hover:text-foreground hover:border-foreground/50 transition-colors"
                >
                  {missingLocation.length === 1 ? "Add location" : "Add locations"}
                </button>
                <button 
                  onClick={executeUpload}
                  className="flex-1 py-2.5 rounded-lg bg-foreground text-background font-medium hover:opacity-90 transition-opacity"
                >
                  Proceed Anyway
                </button>
              </div>
            </div>
          </div>
        )}

        {showLocationHelp && <LocationHelp onClose={() => setShowLocationHelp(false)} />}

        {/* Discard Warning Overlay */}
        {showDiscardWarning && (
          <div className="absolute inset-0 z-50 bg-background/80 backdrop-blur-sm flex items-center justify-center p-6 animate-fade-in">
            <div className="bg-card border border-border rounded-xl shadow-2xl p-8 max-w-md w-full text-center flex flex-col items-center">
              <div className="w-16 h-16 bg-destructive/10 text-destructive rounded-full flex items-center justify-center mb-6">
                <AlertCircle size={32} />
              </div>
              <h3 className="text-2xl font-bold mb-2 tracking-tight">Close without uploading?</h3>
              <p className="text-muted-foreground mb-8 leading-relaxed">
                {waiting === 1 ? "1 photo hasn't" : `${waiting} photos haven't`} been uploaded yet. Closing removes {waiting === 1 ? "it" : "them"} and your changes here. The files on your device are not affected.
              </p>
              <div className="flex gap-4 w-full">
                <button 
                  autoFocus
                  onClick={() => setShowDiscardWarning(false)}
                  className="flex-1 py-2.5 rounded-lg bg-foreground text-background font-medium hover:opacity-90 transition-opacity"
                >
                  Keep editing
                </button>
                <button 
                  onClick={handleForceClose}
                  className="flex-1 py-2.5 rounded-lg border border-destructive/40 text-destructive font-medium hover:bg-destructive/10 transition-colors"
                >
                  Discard
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Minimal Header */}
        <div className="flex items-center justify-between p-4 border-b border-border bg-muted/10 shrink-0">
          <div className="flex items-center gap-3">
            {selectedId ? (
              <button 
                onClick={() => setSelectedId(null)}
                className="p-1.5 rounded-md transition-colors flex items-center gap-1 text-sm font-medium text-foreground/75 hover:text-foreground"
              >
                <ChevronLeft size={16} /> All photos
              </button>
            ) : (
              <h2 className="text-lg font-semibold tracking-tight px-2">Upload Photos</h2>
            )}
          </div>
          {/* Not while editing a photo: there, the way out is back to all photos. */}
          {!selectedItem && (
            <button 
              disabled={isUploadingGlobal}
              onClick={handleCloseClick} 
              aria-label="Close"
              className="p-1.5 rounded-md transition-colors text-muted-foreground hover:text-foreground disabled:opacity-50"
            >
              <X size={18} />
            </button>
          )}
        </div>

        {/* Main Content */}
        <div className="overflow-y-auto flex flex-col bg-background relative min-h-[40vh]">
          {items.length === 0 && preparing === 0 ? (
            // Dropzone Empty State
            <div className="flex-1 flex p-4 sm:p-6">
              <div
                role="button"
                tabIndex={0}
                aria-label="Choose photos to upload"
                className={`flex-1 flex flex-col items-center justify-center text-center gap-1 px-6 py-10 sm:py-14 [@media(max-height:560px)]:py-5 rounded-xl border-2 border-dashed transition-colors cursor-pointer outline-none focus-visible:border-foreground/50 ${
                  isDragging ? 'border-foreground/60 bg-muted/50' : 'border-border hover:border-foreground/30'
                }`}
                onClick={() => openPicker()}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    openPicker();
                  }
                }}
                onDragOver={handleDragOver}
                onDragLeave={handleDragLeave}
                onDrop={handleDrop}
              >
                <div className="w-14 h-14 rounded-full bg-muted flex items-center justify-center mb-3 text-muted-foreground">
                  <ImagePlus size={24} strokeWidth={1.75} />
                </div>
                {/* Phones and tablets can't drag files: they just choose. */}
                <p className="text-lg font-semibold tracking-tight pointer-coarse:hidden">{isDragging ? 'Drop to add them' : 'Drop photos here'}</p>
                <p className="text-sm text-muted-foreground pointer-coarse:hidden">or</p>
                <p className="hidden pointer-coarse:block text-lg font-semibold tracking-tight">Add your photos</p>
                <span className="mt-2 inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-foreground text-background text-sm font-semibold shadow-sm">
                  <Plus size={15} strokeWidth={2.5} aria-hidden /> Choose photos
                </span>
                <p className="mt-5 text-xs text-muted-foreground max-w-md leading-relaxed">
                  <MapPin size={12} className="inline -mt-0.5 mr-1" aria-hidden />
                  Location, date and camera details are read from each photo automatically.
                </p>
                {QUICK_TIP[device] && (
                  <p className="mt-1 text-[11px] text-muted-foreground/80 max-w-md leading-relaxed">{QUICK_TIP[device]}</p>
                )}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setShowLocationHelp(true);
                  }}
                  onKeyDown={(e) => e.stopPropagation()}
                  className="mt-1 text-[11px] font-semibold text-foreground/75 underline underline-offset-2 hover:text-foreground"
                >
                  How to keep the location
                </button>
                <p className="mt-1.5 text-[11px] text-muted-foreground/80 max-w-md leading-relaxed">
                  JPG · HEIC · PNG · WebP · AVIF · TIFF · RAW (DNG, CR3, NEF, ARW, RAF and more)
                </p>
                {stripLocation && (
                  <p className="mt-1.5 text-[11px] text-muted-foreground/80 max-w-md leading-relaxed">
                    <ShieldCheck size={12} className="inline -mt-0.5 mr-1" aria-hidden />
                    The location is kept for your map but removed from the photo files.
                  </p>
                )}
              </div>
            </div>
          ) : selectedItem ? (
            // Minimal Configuration View
            <div className="p-5 md:p-8 flex flex-col md:flex-row gap-6 md:gap-8 lg:gap-12 animate-fade-in">
              <div className="w-full md:w-1/2 flex flex-col items-center justify-start gap-4">
                <div className="relative w-full aspect-[4/3] md:aspect-square max-w-sm max-h-[30dvh] md:max-h-none rounded-lg overflow-hidden border border-border bg-muted/20">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={selectedItem.previewUrl} alt={selectedItem.name} className="w-full h-full object-contain" />
                </div>
              </div>
              
              <div className="w-full md:w-1/2 flex flex-col gap-8 max-w-md">
                <div className="space-y-6">
                  {selectedItem.status === 'error' && selectedItem.errorMessage && (
                    <div role="alert" className="flex gap-2 p-3 rounded-lg bg-destructive/10 border border-destructive/20 text-destructive text-xs font-medium">
                      <AlertCircle size={14} className="shrink-0 mt-px" />
                      <span>{selectedItem.errorMessage} Press Done, then Try again.</span>
                    </div>
                  )}
                  {selectedItem.note && (
                    <div className="flex gap-2 p-3 rounded-lg bg-muted/60 border border-border text-xs text-muted-foreground">
                      <Info size={14} className="shrink-0 mt-px" aria-hidden />
                      <span>{selectedItem.note}</span>
                    </div>
                  )}
                  {/* Camera details read from the file (editable later, in the photo's details) */}
                  <p className="flex items-start gap-2 text-xs text-muted-foreground">
                    <Camera size={14} className="shrink-0 mt-px" aria-hidden />
                    <span>{cameraSummary(selectedItem.meta) || "No camera details in this file."}</span>
                  </p>
                  {/* Title */}
                  <div className="space-y-1">
                    <label htmlFor="upload-title" className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Title</label>
                    <input 
                      id="upload-title"
                      type="text" 
                      value={selectedItem.name}
                      disabled={isUploadingGlobal}
                      onChange={(e) => updateItem(selectedItem.id, 'name', e.target.value)}
                      className="w-full bg-transparent border-b border-border px-0 py-2 outline-none focus:border-foreground transition-colors text-base font-medium disabled:opacity-50" 
                      placeholder="Add a title"
                      maxLength={100}
                    />
                  </div>

                  {/* Collection: with the others (unless "Different collection"), or its own */}
                  {oneCollection ? (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-4">
                        <div className="min-w-0">
                          <p id="upload-own-collection-label" className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Different collection</p>
                          {!selectedItem.ownCollection && (
                            <p className="text-[11px] text-muted-foreground mt-0.5 truncate">
                              Goes to {batchCollection.trim() || 'Unsorted'} with the others
                            </p>
                          )}
                        </div>
                        <Switch
                          checked={Boolean(selectedItem.ownCollection)}
                          onChange={(on) => updateItem(selectedItem.id, 'ownCollection', on)}
                          labelledBy="upload-own-collection-label"
                          disabled={isUploadingGlobal}
                        />
                      </div>
                      {selectedItem.ownCollection && (
                        <div>
                          <label htmlFor="upload-collection" className="sr-only">Collection for this photo</label>
                          <CollectionPicker
                            id="upload-collection"
                            value={selectedItem.collection || ""}
                            onChange={(value) => updateItem(selectedItem.id, 'collection', value)}
                            options={collectionOptions}
                            placeholder="Choose or type a collection"
                            disabled={isUploadingGlobal}
                          />
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-1">
                      <label htmlFor="upload-collection" className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Collection</label>
                      <CollectionPicker
                        id="upload-collection"
                        value={selectedItem.collection || ""}
                        onChange={(value) => updateItem(selectedItem.id, 'collection', value)}
                        options={collectionOptions}
                        placeholder={fallbackCollection}
                        disabled={isUploadingGlobal}
                      />
                    </div>
                  )}
                  
                  {/* Custom Date Picker */}
                  <div className="space-y-1 relative">
                    <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Date</label>
                    <div 
                      className="w-full border-b border-border px-0 py-2 cursor-pointer flex items-center gap-2 hover:border-foreground transition-colors group"
                      onClick={() => !isUploadingGlobal && setIsCalendarOpen(!isCalendarOpen)}
                    >
                      <Calendar size={16} className="text-muted-foreground group-hover:text-foreground transition-colors" />
                      <span className="text-base font-medium">
                        {selectedItem.date ? format(parseISO(selectedItem.date), 'MMMM do, yyyy') : <span className="text-muted-foreground">No date in this photo — add one</span>}
                      </span>
                    </div>
                    
                    {isCalendarOpen && (
                      <>
                        <div className="fixed inset-0 z-40" onClick={() => setIsCalendarOpen(false)} />
                        <div className="absolute top-full left-0 mt-2 z-50 bg-card border border-border rounded-xl shadow-xl p-3 animate-pop-in origin-top-left">
                          <style>{`
                            .rdp-root { 
                              --rdp-accent-color: var(--foreground) !important; 
                              --rdp-accent-background-color: var(--muted) !important;
                              --rdp-day-height: 32px !important;
                              --rdp-day-width: 32px !important;
                              --rdp-day_button-height: 28px !important;
                              --rdp-day_button-width: 28px !important;
                              --rdp-nav_button-height: 24px !important;
                              --rdp-nav_button-width: 24px !important;
                              margin: 0 !important; 
                              font-size: 0.75rem !important;
                            }
                            .rdp-root .rdp-day_button {
                              border-radius: 6px !important;
                            }
                            .rdp-root .rdp-selected .rdp-day_button {
                              background-color: var(--foreground) !important;
                              color: var(--background) !important;
                            }
                            .rdp-root .rdp-day_button:hover:not([disabled]):not(.rdp-selected .rdp-day_button) {
                              background-color: var(--muted) !important;
                              color: var(--foreground) !important;
                            }
                          `}</style>
                          <DayPicker
                            mode="single"
                            defaultMonth={selectedItem.date ? parseISO(selectedItem.date) : undefined}
                            selected={selectedItem.date ? parseISO(selectedItem.date) : undefined}
                            onSelect={(date) => {
                              if (date) {
                                updateItem(selectedItem.id, 'date', date.toISOString());
                                setIsCalendarOpen(false);
                              }
                            }}
                          />
                        </div>
                      </>
                    )}
                  </div>

                  {/* Location & Mini Map */}
                  <div className="space-y-3">
                    <label htmlFor="upload-location" className="text-xs font-semibold text-muted-foreground uppercase tracking-wider flex items-center justify-between">
                      Location
                      {selectedItem.coordinates
                        ? <span className="text-green-600 dark:text-green-400 flex items-center gap-1"><CheckCircle2 size={12}/> Set</span>
                        : <span className="text-destructive flex items-center gap-1"><AlertCircle size={12}/> Not set</span>}
                    </label>
                    
                    <input 
                      id="upload-location"
                      type="text" 
                      value={selectedItem.location}
                      disabled={isUploadingGlobal}
                      onChange={(e) => {
                        const val = e.target.value;
                        updateItem(selectedItem.id, 'location', val);
                        // The typed text decides: anything but valid coordinates means no location.
                        const [lat, lng, extra] = val.split(',').map(s => parseFloat(s.trim()));
                        const valid = extra === undefined && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
                        updateItem(selectedItem.id, 'coordinates', valid ? { lat, lng } : undefined);
                        setPendingSpot(null);
                        if (valid) setViewState(prev => ({ ...prev, latitude: lat, longitude: lng }));
                      }}
                      className="w-full bg-transparent border-b border-border px-0 py-2 outline-none focus:border-foreground transition-colors text-base disabled:opacity-50" 
                      placeholder="e.g. 35.6895, 139.6917"
                    />

                    <div className="w-full h-48 rounded-lg overflow-hidden border border-border shadow-inner relative group bg-muted/20">
                      <MapViewSwitch view={mapView} onChange={setMapView} className="absolute top-2 right-2" />

                      <Map
                        ref={miniMapRef}
                        {...viewState}
                        onMove={evt => setViewState(evt.viewState)}
                        // Zooming keeps the pin on its spot.
                        scrollZoom={{ around: 'center' }}
                        touchZoomRotate={{ around: 'center' }}
                        onMoveEnd={evt => {
                          // Only a move made by the user sets the location;
                          // the map re-centering itself must not invent one.
                          if (!evt.originalEvent) return;
                          const lat = evt.viewState.latitude;
                          const lng = evt.viewState.longitude;
                          const current = selectedItem.coordinates;
                          if (current && movable !== selectedItem.id) {
                            // It already has a location: ask first (unless the pin is still on it).
                            const from = evt.target.project([current.lng, current.lat]);
                            const to = evt.target.project([lng, lat]);
                            setPendingSpot(Math.hypot(from.x - to.x, from.y - to.y) < 2 ? null : { id: selectedItem.id, lat, lng });
                            return;
                          }
                          placeSelected(selectedItem.id, lat, lng);
                        }}
                        reuseMaps
                        mapStyle={mapStyle(mapView, isDark)}
                        styleDiffing={false}
                        mapboxAccessToken={process.env.NEXT_PUBLIC_MAPBOX_TOKEN}
                        renderWorldCopies={false}
                        projection="mercator"
                        onStyleData={() => {
                          const map = miniMapRef.current?.getMap();
                          if (map) applyMapLook(map, isDark);
                        }}
                        onLoad={(e) => {
                          // A reused map may come from the globe, which turns keyboard rotation off.
                          e.target.keyboard.enableRotation();
                          applyMapLook(e.target, isDark);
                        }}
                      />
                      
                      {/* Fixed Center Pin Overlay */}
                      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-[100%] pointer-events-none z-20 pb-0.5 text-destructive drop-shadow-md">
                        <MapPin size={28} fill="currentColor" stroke="white" strokeWidth={1.5} />
                      </div>

                      {pendingSpot?.id === selectedItem.id && selectedItem.coordinates && (
                        <div className="absolute inset-x-2 bottom-2 z-30 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-border bg-card px-3 py-2 shadow-lg animate-pop-in origin-bottom">
                          <p className="flex-1 min-w-[9rem] text-xs font-medium text-foreground">Move this photo&apos;s location here?</p>
                          <div className="ml-auto flex gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                const { lat, lng } = selectedItem.coordinates!;
                                setPendingSpot(null);
                                miniMapRef.current?.flyTo({ center: [lng, lat], duration: 600 });
                              }}
                              className="h-7 px-3 rounded-md border border-border text-xs font-semibold text-foreground/75 hover:text-foreground hover:border-foreground/50 transition-colors"
                            >
                              Keep
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                placeSelected(selectedItem.id, pendingSpot.lat, pendingSpot.lng);
                                setPendingSpot(null);
                              }}
                              className="h-7 px-3 rounded-md bg-foreground text-background text-xs font-semibold hover:opacity-90 transition-opacity"
                            >
                              Move here
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                    <p className="text-[11px] text-muted-foreground">Type coordinates, or move the map until the pin is on the spot.</p>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            // Minimal Dense Gallery
            <div className="p-4 sm:p-6">
              {/* Stays while uploading (disabled), so nothing jumps. */}
              <div className="mb-4 space-y-3">
                <div className="flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <p id="upload-one-collection-label" className="text-sm font-semibold">Upload into one collection</p>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      {oneCollection ? 'Every photo goes here. Open a photo to send it somewhere else.' : 'Open each photo to choose its collection.'}
                    </p>
                  </div>
                  <Switch checked={oneCollection} onChange={setOneCollection} labelledBy="upload-one-collection-label" disabled={isUploadingGlobal} />
                </div>
                {oneCollection && (
                  <div className="space-y-1">
                    <label htmlFor="upload-batch-collection" className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                      Collection
                    </label>
                    <CollectionPicker
                      id="upload-batch-collection"
                      value={batchCollection}
                      onChange={setBatchCollection}
                      options={collectionOptions}
                      placeholder="Unsorted"
                      disabled={isUploadingGlobal}
                    />
                  </div>
                )}
              </div>
              <p className="text-xs text-muted-foreground mb-3" aria-live="polite">
                {phase === 'uploading'
                  ? 'Uploading… keep this window open until it finishes.'
                  : phase === 'done'
                    ? 'All uploaded.'
                    : 'Select a photo to change its details.'}
                {phase === 'idle' && missingLocation.length > 0 && (
                  <>
                    {' '}
                    <button
                      type="button"
                      onClick={() => setShowLocationHelp(true)}
                      className="font-semibold text-foreground/75 underline underline-offset-2 hover:text-foreground"
                    >
                      No location? How to keep it
                    </button>
                  </>
                )}
              </p>
              <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-3 auto-rows-max">
                {items.map(item => (
                  <div 
                    key={item.id} 
                    className="group relative aspect-square rounded-md overflow-hidden bg-muted/20 border border-transparent hover:border-border cursor-pointer transition-all hover:shadow-md"
                    onClick={() => !isUploadingGlobal && selectItem(item)}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={item.previewUrl} alt={item.name} loading="lazy" decoding="async" className="w-full h-full object-cover" />
                    
                    {/* Uploading Real-Time Progress Overlay */}
                    {item.status === 'uploading' && (
                      <div className="absolute inset-0 bg-black/70 flex flex-col items-center justify-center p-2 z-20">
                        <Loader2 size={20} className="text-white animate-spin mb-1" />
                        <span className="text-white text-[10px] font-bold">{item.progress || 0}%</span>
                        <div className="w-4/5 h-1 bg-white/30 rounded-full mt-1.5 overflow-hidden">
                          <div 
                            className="h-full bg-white transition-all duration-150" 
                            style={{ width: `${item.progress || 0}%` }}
                          />
                        </div>
                      </div>
                    )}

                    {/* Success Overlay */}
                    {item.status === 'success' && (
                      <div className="absolute inset-0 bg-green-950/60 flex items-center justify-center z-20 animate-fade-in">
                        <CheckCircle2 size={24} className="text-green-400" />
                      </div>
                    )}

                    {/* Error Overlay */}
                    {item.status === 'error' && (
                      <div className="absolute inset-0 bg-destructive/90 flex flex-col items-center justify-center p-2 z-20 text-white text-center" title={item.errorMessage || 'Upload failed'}>
                        <AlertCircle size={18} className="mb-1 shrink-0" />
                        <span className="text-[10px] leading-tight font-medium line-clamp-3 px-1 mb-1">{item.errorMessage || 'Upload failed'}</span>
                        {(item.errorMessage?.includes('limit') || item.errorMessage?.includes('quota') || item.errorMessage?.includes('Quota')) && (
                          <button
                            onClick={(e) => { e.stopPropagation(); setIsPricingModalOpen(true); }}
                            className="mt-1 px-2 py-0.5 bg-white text-destructive rounded text-[9px] font-bold opacity-90 hover:opacity-100 transition-opacity flex items-center gap-1 shadow-sm"
                          >
                            <Zap size={10} /> Upgrade
                          </button>
                        )}
                      </div>
                    )}

                    {/* Hover Edit Overlay */}
                    {item.status === 'pending' && (
                      <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center backdrop-blur-[2px]">
                        <div className="flex items-center gap-1.5 text-white bg-black/50 px-2 py-1 rounded text-xs font-medium">
                          <Edit2 size={12} /> Edit
                        </div>
                      </div>
                    )}

                    {/* No location yet */}
                    {item.status === 'pending' && !item.coordinates && (
                      <span className="absolute bottom-1.5 left-1.5 inline-flex items-center gap-0.5 whitespace-nowrap rounded-full bg-background/90 px-1.5 py-0.5 text-[9px] font-semibold text-destructive shadow-sm">
                        <MapPin size={9} className="max-[400px]:hidden" aria-hidden /> No location
                      </span>
                    )}

                    {/* Small RAW preview, etc. */}
                    {item.status === 'pending' && item.note && (
                      <div className="absolute top-1.5 left-1.5 text-foreground bg-background shadow-sm rounded-full p-0.5" title={item.note}>
                        <Info size={14} aria-label={item.note} />
                      </div>
                    )}

                    {/* Delete */}
                    {!isUploadingGlobal && item.status !== 'uploading' && (
                      <button 
                        onClick={(e) => removeItem(item.id, e)}
                        aria-label={`Remove ${item.name || "photo"}`}
                        className="absolute top-1.5 right-1.5 p-1 bg-black/50 text-white/75 rounded hover:text-white transition-colors opacity-0 group-hover:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100 z-30"
                      >
                        <X size={14} />
                      </button>
                    )}
                  </div>
                ))}
                
                {/* Photos still being read / converted */}
                {Array.from({ length: preparing }, (_, i) => (
                  <div
                    key={`preparing-${i}`}
                    className="aspect-square rounded-md border border-dashed border-border flex flex-col items-center justify-center gap-1.5 text-muted-foreground"
                  >
                    <Loader2 size={18} className="animate-spin" />
                    <span className="text-[10px] font-medium">Preparing…</span>
                  </div>
                ))}

                {/* Add More Tile (its space kept while uploading, so the grid doesn't move) */}
                {isUploadingGlobal ? (
                  <div className="aspect-square" aria-hidden />
                ) : (
                  <div 
                    onClick={() => openPicker()}
                    role="button"
                    tabIndex={0}
                    aria-label="Add more photos"
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        openPicker();
                      }
                    }}
                    className="aspect-square rounded-md border border-dashed border-border flex flex-col items-center justify-center gap-1 text-muted-foreground hover:text-foreground hover:border-foreground/40 transition-colors cursor-pointer"
                  >
                    <Plus size={22} />
                    <span className="text-[10px] font-medium">Add more</span>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Minimal Footer - Only visible if items exist */}
        {items.length > 0 && (
          <div className="p-4 border-t border-border flex items-center justify-between gap-3 bg-muted/10 shrink-0">
            <div className="min-w-0 text-xs font-medium px-1 flex flex-col sm:flex-row sm:gap-4 gap-0.5">
              {!selectedItem && isUploadingGlobal ? (
                <span className="text-foreground whitespace-nowrap inline-flex items-center gap-1.5" aria-live="polite">
                  {phase === 'done' ? (
                    <>
                      <CheckCircle2 size={14} className="text-green-600 dark:text-green-400" aria-hidden />
                      {run.length === 1 ? 'Uploaded' : `All ${run.length} uploaded`}
                    </>
                  ) : (
                    `Uploading ${Math.min(finished + 1, run.length)} of ${run.length}`
                  )}
                </span>
              ) : !selectedItem ? (
                <span className="text-foreground whitespace-nowrap inline-flex items-center gap-1.5">
                  {items.length} photo{items.length !== 1 ? 's' : ''}
                  {failedCount > 0 && <span className="text-destructive">· {failedCount} failed</span>}
                  {missingLocation.length > 0 && (
                    // Marked "No location" on their tiles; this places them one by one.
                    <button
                      type="button"
                      onClick={startLocating}
                      title={`${missingLocation.length} without a location: add ${missingLocation.length === 1 ? "it" : "them"}`}
                      aria-label={`${missingLocation.length} without a location, add ${missingLocation.length === 1 ? "it" : "them"}`}
                      className="text-destructive hover:opacity-75 transition-opacity rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-destructive"
                    >
                      <AlertCircle size={15} aria-hidden />
                    </button>
                  )}
                </span>
              ) : (
                <span className="text-muted-foreground truncate">Editing {selectedItem.name || 'photo'}</span>
              )}
            </div>
            <div className="flex gap-2">
              {!selectedItem && isUploadingGlobal ? (
                // The whole upload, in place of the button (each photo shows its own on its tile).
                <div
                  role="progressbar"
                  aria-label="Upload progress"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={overall}
                  aria-valuetext={`${overall}%, ${finished} of ${run.length} photos done`}
                  className="h-9 w-40 sm:w-64 flex items-center gap-3"
                >
                  <div className="h-2 flex-1 rounded-full bg-muted overflow-hidden">
                    <div className="h-full rounded-full bg-foreground transition-[width] duration-300 ease-out" style={{ width: `${overall}%` }} />
                  </div>
                  <span className="w-9 text-right text-xs font-semibold tabular-nums">{overall}%</span>
                </div>
              ) : !selectedItem ? (
                <button 
                  disabled={items.length === 0 || preparing > 0}
                  onClick={handleUploadAttempt} 
                  className="shrink-0 whitespace-nowrap px-5 sm:px-6 py-2 text-sm font-semibold bg-foreground text-background rounded-lg hover:opacity-90 transition-opacity flex items-center gap-2 shadow-sm disabled:opacity-50"
                >
                  <Upload size={16} />
                  {/* "Upload All" kept for screen readers and tests; the visible text counts the photos. */}
                  <span className="sr-only">Upload All</span>
                  <span aria-hidden>
                    {failedCount > 0 && items.every((i) => i.status !== 'pending')
                      ? 'Try again'
                      : `Upload ${waiting} photo${waiting === 1 ? '' : 's'}`}
                  </span>
                </button>
              ) : (
                <button 
                  onClick={() => setSelectedId(null)} 
                  className="px-6 py-2 text-sm font-semibold bg-foreground text-background rounded-lg hover:opacity-90 transition-opacity"
                >
                  Done
                </button>
              )}
            </div>
          </div>
        )}
      </div>
      
      {/* Hidden File Input */}
      <input 
        type="file" 
        multiple 
        accept={ACCEPT_ATTRIBUTE} 
        className="hidden" 
        ref={fileInputRef}
        onChange={handleFileChange}
      />
      <PricingModal
        isOpen={isPricingModalOpen}
        onClose={() => setIsPricingModalOpen(false)}
        paymentsEnabled={paymentsEnabled}
      />
      {/* The photos without a location, placed one after another (each can be skipped) */}
      {locating && locatingItem && (
        <MapPickerModal
          isOpen
          initialLat={locatingStart?.lat}
          initialLng={locatingStart?.lng}
          photo={{ src: locatingItem.previewUrl, title: locatingItem.name }}
          step={{ index: locating.at, total: locating.ids.length, onSkip: () => nextToLocate() }}
          onClose={() => setLocating(null)}
          onSelectLocation={(lat, lng) => {
            updateItem(locatingItem.id, 'coordinates', { lat, lng });
            updateItem(locatingItem.id, 'location', `${lat.toFixed(4)}, ${lng.toFixed(4)}`);
            nextToLocate({ lat, lng });
          }}
        />
      )}
    </div>,
    document.body
  );
}
