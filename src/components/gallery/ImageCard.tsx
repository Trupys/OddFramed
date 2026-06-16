"use client";

import { cn } from "@/lib/utils";
import { ImageMetadata } from "@/types";

interface ImageCardProps {
  id: string;
  src: string;
  alt: string;
  onClick: () => void;
}

export function ImageCard({ 
  id,
  src, 
  alt, 
  onClick 
}: ImageCardProps) {
  return (
    <div 
      id={id}
      data-image-card
      className="group relative cursor-zoom-in overflow-hidden shadow-sm hover:shadow-xl rounded-sm transition-all duration-700 ease-in-out"
      onClick={onClick}
    >
      <img
        src={src}
        alt={alt}
        className="w-full h-auto object-cover transition-transform duration-700 ease-out group-hover:scale-[1.03]"
        loading="lazy"
      />
      <div className="absolute inset-0 bg-black/0 group-hover:bg-black/10 transition-colors duration-500" />
    </div>
  );
}
