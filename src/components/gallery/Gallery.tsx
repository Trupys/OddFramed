"use client";

import { useEffect, useState } from "react";
import { ImageCard } from "./ImageCard";
import { ViewerModal } from "../viewer/ViewerModal";
import { ImageData } from "@/types";

export function Gallery({ images, startAtTop }: { images: ImageData[], startAtTop?: boolean }) {
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);

  useEffect(() => {
    const hash = window.location.hash;
    if (hash) {
      const id = hash.substring(1);
      const element = document.getElementById(id);
      if (element) {
        setTimeout(() => {
          element.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }, 100);
      }
    }
  }, []);

  const openModal = (index: number) => setSelectedIndex(index);
  const closeModal = () => setSelectedIndex(null);

  const nextImage = () => {
    if (selectedIndex !== null) {
      setSelectedIndex((selectedIndex + 1) % images.length);
    }
  };

  const prevImage = () => {
    if (selectedIndex !== null) {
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
              onClick={() => openModal(index)}
            />
          </div>
        ))}
      </div>

      <ViewerModal
        image={selectedIndex !== null ? images[selectedIndex] : null}
        isOpen={selectedIndex !== null}
        onClose={closeModal}
        onNext={nextImage}
        onPrev={prevImage}
      />
    </div>
  );
}

