export interface ImageMetadata {
  camera: string;
  aperture: string;
  shutterSpeed: string;
  iso: string;
  lens?: string;
  focalLength?: string;
}

export interface ImageData {
  id: string;
  title: string;
  description: string;
  about?: string;
  src: string;
  width: number;
  height: number;
  blurDataURL?: string;
  metadata: ImageMetadata;
  location?: {
    lat: number;
    lng: number;
    name: string;
  };
  collectionSlug?: string;
}

export interface Collection {
  id: string;
  title: string;
  slug: string;
  description: string;
  images: ImageData[];
}
