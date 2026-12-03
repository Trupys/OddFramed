"use client";

import { imageSrcSet, imageUrl } from "@/lib/images";

interface ImageCardProps {
  id: string;
  src: string;
  /** Small preview saved at upload (used when resizing isn't on). */
  thumb?: string;
  alt: string;
  /** Known pixel size lets the browser reserve the right space before loading. */
  width?: number;
  height?: number;
  onClick: () => void;
}

// One column on phones, two from 768px, three (max ~400px each) from 1280px.
const GRID_SIZES = "(min-width: 1280px) 400px, (min-width: 768px) 50vw, 100vw";
const GRID_WIDTHS = [400, 640, 960, 1280, 1920] as const;

export function ImageCard({
  id,
  src,
  thumb,
  alt,
  width,
  height,
  onClick
}: ImageCardProps) {
  const srcSet = imageSrcSet(src, GRID_WIDTHS);

  return (
    <div
      id={id}
      data-image-card
      className="group relative cursor-zoom-in overflow-hidden shadow-sm hover:shadow-xl rounded-sm transition-all duration-700 ease-in-out"
      onClick={onClick}
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- resized by Cloudflare, see lib/images.ts */}
      <img
        src={srcSet ? imageUrl(src, { width: 960 }) : thumb ?? src}
        srcSet={srcSet}
        sizes={srcSet ? GRID_SIZES : undefined}
        width={width}
        height={height}
        alt={alt}
        className="w-full h-auto object-cover transition-transform duration-700 ease-out group-hover:scale-[1.03]"
        loading="lazy"
        decoding="async"
      />
      <div className="absolute inset-0 bg-black/0 group-hover:bg-black/10 transition-colors duration-500" />
    </div>
  );
}
