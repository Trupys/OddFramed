export interface CameraLimits {
  iso: { min: number; max: number };
  aperture: { min: number; max: number };
  shutterSpeed: { min: number; max: number };
}

export const CANON_R50_LIMITS: CameraLimits = {
  iso: { min: 100, max: 32000 },
  aperture: { min: 1.2, max: 32 },
  shutterSpeed: { min: 1 / 8000, max: 30 },
};

export function normalizeISO(value: number, limits: CameraLimits): number {
  return (Math.log2(value) - Math.log2(limits.iso.min)) / (Math.log2(limits.iso.max) - Math.log2(limits.iso.min));
}

export function normalizeAperture(value: number, limits: CameraLimits): number {
  return (Math.log2(value) - Math.log2(limits.aperture.min)) / (Math.log2(limits.aperture.max) - Math.log2(limits.aperture.min));
}

export function normalizeShutterSpeed(value: number, limits: CameraLimits): number {
  return (Math.log2(value) - Math.log2(limits.shutterSpeed.min)) / (Math.log2(limits.shutterSpeed.max) - Math.log2(limits.shutterSpeed.min));
}

export function parseShutterSpeed(shutter: string): number {
  if (shutter.includes("/")) {
    const [num, den] = shutter.split("/").map(Number);
    return num / den;
  }
  if (shutter.endsWith("s")) {
    return Number(shutter.replace("s", ""));
  }
  return Number(shutter);
}

export function parseAperture(aperture: string): number {
  return Number(aperture.replace("f/", ""));
}

export function parseISO(iso: string): number {
  return Number(iso);
}
