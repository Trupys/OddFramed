/** Camera settings shown in the viewer. Empty string means "not recorded". */
export interface ImageMetadata {
  camera: string;
  lens: string;
  /** f-number without the "f/" prefix, e.g. "2.8" */
  aperture: string;
  /** exposure time without the trailing "s", e.g. "1/500" */
  shutterSpeed: string;
  iso: string;
  /** "16.9 mm" */
  focalLength: string;
  /** "+0.7 EV" */
  exposureBias: string;
}

export interface ImageData {
  id: string;
  title: string;
  description: string;
  /** Full-size image URL (Cloudflare R2). */
  src: string;
  /** Small preview (about 800 px) for grids and the map, when one exists. */
  thumb?: string;
  /** Place name looked up from the location, e.g. "Glenfinnan, United Kingdom". */
  place?: string;
  /** Pixel size, when known. Used to reserve space before the image loads. */
  width?: number;
  height?: number;
  /** Size of the stored file in bytes. */
  fileSize: number;
  metadata: ImageMetadata;
  /** Only present when the photo has valid coordinates. */
  location?: {
    lat: number;
    lng: number;
  };
  collectionSlug: string;
  /** When the photo was taken (ISO timestamp), if known. */
  takenAt?: string;
  /** When the photo was uploaded (ISO timestamp). */
  createdAt: string;
}

export interface Collection {
  id: string;
  title: string;
  slug: string;
  description: string;
  images: ImageData[];
  totalBytes: number;
  photoCount: number;
  createdAt: string;
  /** Latest activity: the newest photo, or when the collection was created. */
  updatedAt: string;
}

/** Minimal collection info for menus and pickers. */
export interface CollectionOption {
  slug: string;
  title: string;
}

/** The signed-in user as shown in the header menu. */
export interface AccountSummary {
  id: string;
  name: string;
  email: string;
  image: string | null;
  plan: string;
  storageUsed: number;
  photoCount: number;
}
