// Reads a photo's embedded metadata in the browser before upload.
// exifr is loaded on demand so it only downloads when someone uploads.

export interface PhotoMetadata {
  lat?: number;
  lng?: number;
  /** ISO timestamp of when the photo was taken. */
  takenAt?: string;
  camera?: string;
  lens?: string;
  aperture?: string;
  shutterSpeed?: string;
  iso?: string;
  width?: number;
  height?: number;
}

interface ExifTags {
  latitude?: number;
  longitude?: number;
  DateTimeOriginal?: Date;
  CreateDate?: Date;
  Make?: string;
  Model?: string;
  LensModel?: string;
  FNumber?: number;
  ExposureTime?: number;
  ISO?: number;
}

export async function readPhotoMetadata(file: File): Promise<PhotoMetadata> {
  const result: PhotoMetadata = {};

  try {
    const exifr = (await import("exifr")).default;
    const tags = (await exifr.parse(file, {
      tiff: true,
      exif: true,
      gps: true,
      ifd1: false,
      xmp: false,
      icc: false,
      iptc: false,
      jfif: false,
      ihdr: false,
    })) as ExifTags | undefined;

    if (tags) {
      const { latitude, longitude } = tags;
      if (isFiniteNumber(latitude) && isFiniteNumber(longitude) && Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180 && !(latitude === 0 && longitude === 0)) {
        result.lat = latitude;
        result.lng = longitude;
      }

      const taken = tags.DateTimeOriginal ?? tags.CreateDate;
      if (taken instanceof Date && !isNaN(taken.getTime())) result.takenAt = taken.toISOString();

      const make = tags.Make?.trim() ?? "";
      const model = tags.Model?.trim() ?? "";
      const camera = model.toLowerCase().startsWith(make.toLowerCase()) ? model : `${make} ${model}`.trim();
      if (camera) result.camera = camera;
      if (tags.LensModel?.trim()) result.lens = tags.LensModel.trim();
      if (isFiniteNumber(tags.FNumber) && tags.FNumber > 0) result.aperture = String(Math.round(tags.FNumber * 10) / 10);
      if (isFiniteNumber(tags.ExposureTime) && tags.ExposureTime > 0) result.shutterSpeed = formatExposure(tags.ExposureTime);
      if (isFiniteNumber(tags.ISO) && tags.ISO > 0) result.iso = String(tags.ISO);
    }
  } catch (error) {
    console.warn("Could not read photo metadata:", error);
  }

  try {
    const bitmap = await createImageBitmap(file);
    result.width = bitmap.width;
    result.height = bitmap.height;
    bitmap.close();
  } catch {
    // Not decodable here; dimensions stay unknown.
  }

  return result;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

/** 0.002 -> "1/500", 0.5 -> "1/2", 2 -> "2" (seconds). */
function formatExposure(seconds: number): string {
  if (seconds >= 1) return String(Math.round(seconds * 10) / 10);
  return `1/${Math.round(1 / seconds)}`;
}
