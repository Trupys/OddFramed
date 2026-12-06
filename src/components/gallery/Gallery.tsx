"use client";

import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { ImageCard } from "./ImageCard";
import { ViewerModal } from "../viewer/ViewerModal";
import { CollectionOption, ImageData } from "@/types";

// Columns: 1 on phones, 2 from 768px, 3 from 1280px (same breakpoints as before).
const TWO_COLUMNS = "(min-width: 768px)";
const THREE_COLUMNS = "(min-width: 1280px)";

function subscribeToWidth(onChange: () => void) {
  const queries = [window.matchMedia(TWO_COLUMNS), window.matchMedia(THREE_COLUMNS)];
  queries.forEach((q) => q.addEventListener("change", onChange));
  return () => queries.forEach((q) => q.removeEventListener("change", onChange));
}

function columnCount(): number {
  if (window.matchMedia(THREE_COLUMNS).matches) return 3;
  return window.matchMedia(TWO_COLUMNS).matches ? 2 : 1;
}

/**
 * Masonry in reading order: each photo goes to the currently shortest column,
 * so the first photos of the sort order fill the top row from left to right.
 * (CSS multi-column filled top-to-bottom instead, and Safari mis-draws hover
 * effects and spacing inside multi-column layouts.)
 */
function toColumns(images: ImageData[], count: number) {
  const columns = Array.from({ length: count }, () => ({ height: 0, items: [] as { image: ImageData; index: number }[] }));
  images.forEach((image, index) => {
    const ratio = image.width && image.height ? image.height / image.width : 0.75;
    const shortest = columns.reduce((min, col) => (col.height < min.height - 1e-6 ? col : min), columns[0]);
    shortest.items.push({ image, index });
    shortest.height += ratio + 0.06; // + the gap below each photo, relative to its width
  });
  return columns.map((col) => col.items);
}

export function Gallery({
  images,
  collections,
  gear,
}: {
  images: ImageData[];
  collections: CollectionOption[];
  /** Camera bag from Settings, for the photo editor. */
  gear?: { cameras: string[]; lenses: string[] };
}) {
  // The open photo, by id: its place in the list can change while it's open
  // (an edited date re-sorts the photos).
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // null while rendering on the server (screen width unknown).
  const columns = useSyncExternalStore(subscribeToWidth, columnCount, () => null);
  const layout = useMemo(() => (columns ? toColumns(images, columns) : null), [images, columns]);

  // The open photo is in the address (?photo=<id>): a link opens it, and the
  // browser's Back button closes it. Older links used #<id>.
  const ready = layout !== null;
  const indexOf = useCallback((id: string | null) => (id ? images.findIndex((image) => image.id === id) : -1), [images]);
  useEffect(() => {
    if (!ready) return;
    const url = new URL(window.location.href);
    let id = url.searchParams.get("photo");
    if (!id && url.hash) {
      try {
        id = decodeURIComponent(url.hash.slice(1));
      } catch {
        id = url.hash.slice(1);
      }
    }
    const index = indexOf(id);
    if (index < 0) return;
    const open = url.searchParams.has("photo");
    const timer = setTimeout(() => {
      document.getElementById(images[index].id)?.scrollIntoView({ behavior: "smooth", block: "center" });
      if (open) setSelectedId(images[index].id);
    }, 100);
    return () => clearTimeout(timer);
    // Run once the columns exist; later changes come from clicks and history.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);

  useEffect(() => {
    const onPop = () => {
      const index = indexOf(new URL(window.location.href).searchParams.get("photo"));
      setSelectedId(index >= 0 ? images[index].id : null);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [indexOf, images]);

  // A photo can disappear after a delete (or a move to another collection):
  // then the viewer closes.
  const selectedIndex = indexOf(selectedId);
  const current = selectedIndex >= 0 ? images[selectedIndex] : null;

  const photoUrl = (id: string | null) => {
    const url = new URL(window.location.href);
    if (id) url.searchParams.set("photo", id);
    else url.searchParams.delete("photo");
    url.hash = "";
    return url.toString();
  };

  // History entries get only our own state: Next.js adds its own and then
  // keeps the new address (copying its state in would make it ignore the
  // change, and its next refresh would put the old address back).
  const openModal = (index: number) => {
    setSelectedId(images[index].id);
    window.history.pushState({ oddframedViewer: true }, "", photoUrl(images[index].id));
  };
  const closeModal = () => {
    // Opened by a click here: step back, so Back/Forward stay natural.
    if (window.history.state?.oddframedViewer) window.history.back();
    else {
      setSelectedId(null);
      window.history.replaceState({ oddframedViewer: window.history.state?.oddframedViewer }, "", photoUrl(null));
    }
  };
  const show = (index: number) => {
    setSelectedId(images[index].id);
    window.history.replaceState({ oddframedViewer: window.history.state?.oddframedViewer }, "", photoUrl(images[index].id));
  };

  const nextImage = () => {
    if (selectedIndex >= 0 && images.length > 0) show((selectedIndex + 1) % images.length);
  };

  const prevImage = () => {
    if (selectedIndex >= 0 && images.length > 0) show((selectedIndex - 1 + images.length) % images.length);
  };

  return (
    <div className="relative">

      {layout ? (
        <div className="flex items-start gap-6 px-4 md:px-8 max-w-7xl mx-auto">
          {layout.map((column, c) => (
            <div key={c} className="flex-1 min-w-0 flex flex-col gap-6">
              {column.map(({ image, index }) => (
                <ImageCard
                  key={image.id}
                  id={image.id}
                  src={image.src}
                  thumb={image.thumb}
                  alt={image.title}
                  width={image.width}
                  height={image.height}
                  onClick={() => openModal(index)}
                />
              ))}
            </div>
          ))}
        </div>
      ) : (
        // Server render: the same grid, kept invisible for the moment until
        // the browser knows the screen width (avoids photos jumping columns).
        <div className="columns-1 md:columns-2 xl:columns-3 gap-6 px-4 md:px-8 max-w-7xl mx-auto invisible" aria-hidden>
          {images.map((image) => (
            <div key={image.id} className="break-inside-avoid pb-6">
              {/* eslint-disable-next-line @next/next/no-img-element -- placeholder box only */}
              <img alt="" width={image.width || 4} height={image.height || 3} className="w-full h-auto" />
            </div>
          ))}
        </div>
      )}

      <ViewerModal
        image={current}
        isOpen={current !== null}
        collections={collections}
        gear={gear}
        position={current ? { index: selectedIndex, total: images.length } : undefined}
        onClose={closeModal}
        onNext={nextImage}
        onPrev={prevImage}
      />
    </div>
  );
}
