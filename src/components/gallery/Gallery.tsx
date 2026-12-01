"use client";

import { useEffect, useState } from "react";
import { ImageCard } from "./ImageCard";
import { ViewerModal } from "../viewer/ViewerModal";
import { CollectionOption, ImageData } from "@/types";

export function Gallery({ images, collections }: { images: ImageData[]; collections: CollectionOption[] }) {
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);

  // Arriving from a map pin (/collections/<slug>#<photo id>): scroll to that photo.
  useEffect(() => {
    const hash = window.location.hash;
    if (hash) {
      let id = hash.substring(1);
      try {
        id = decodeURIComponent(id);
      } catch {
        // keep the raw hash
      }
      const element = document.getElementById(id);
      if (element) {
        setTimeout(() => {
          element.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }, 100);
      }
    }
  }, []);

  // A photo can disappear after an edit (moved to another collection) or a
  // delete; never point the viewer past the end of the list.
  const current = selectedIndex !== null && selectedIndex < images.length ? images[selectedIndex] : null;

  const openModal = (index: number) => setSelectedIndex(index);
  const closeModal = () => setSelectedIndex(null);

  const nextImage = () => {
    if (selectedIndex !== null && images.length > 0) {
      setSelectedIndex((selectedIndex + 1) % images.length);
    }
  };

  const prevImage = () => {
    if (selectedIndex !== null && images.length > 0) {
      setSelectedIndex((selectedIndex - 1 + images.length) % images.length);
    }
  };

  return (
    <div className="relative">

      <div className="columns-1 md:columns-2 xl:columns-3 gap-6 px-4 md:px-8 max-w-7xl mx-auto">
        {images.map((image, index) => (
          <div key={image.id} className="break-inside-avoid mb-6">
            <ImageCard
              id={image.id}
              src={image.src}
              alt={image.title}
              width={image.width}
              height={image.height}
              onClick={() => openModal(index)}
            />
          </div>
        ))}
      </div>

      <ViewerModal
        image={current}
        isOpen={current !== null}
        collections={collections}
        onClose={closeModal}
        onNext={nextImage}
        onPrev={prevImage}
      />
    </div>
  );
}
