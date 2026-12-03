import { z } from "zod";

const optionalText = (max: number, label: string) =>
  z
    .string()
    .trim()
    .max(max, { message: `${label} cannot exceed ${max} characters` })
    .nullable()
    .optional();

const coordinate = (limit: number, label: string) =>
  z
    .union([z.number(), z.string().transform((v) => (v.trim() === "" ? null : Number(v)))])
    .nullable()
    .optional()
    .refine((val) => val === null || val === undefined || (Number.isFinite(val) && Math.abs(val) <= limit), {
      message: `${label} must be between -${limit} and ${limit} degrees`,
    });

// Zod schema for Photo Upload & Editing
export const photoSchema = z.object({
  title: z
    .string({ message: "Title is required" })
    .trim()
    .min(1, { message: "Title cannot be blank" })
    .max(100, { message: "Title cannot exceed 100 characters" }),

  // A collection slug, or (on upload) the collection name the user typed.
  collectionSlug: z
    .string()
    .trim()
    .nullable()
    .optional()
    .transform((val) => val || "unsorted")
    .pipe(
      z
        .string()
        .min(1, { message: "Collection name cannot be empty" })
        .max(60, { message: "Collection name cannot exceed 60 characters" })
    ),

  latitude: coordinate(90, "Latitude"),
  longitude: coordinate(180, "Longitude"),

  takenAt: z
    .string()
    .trim()
    .nullable()
    .optional()
    .refine((val) => !val || !Number.isNaN(Date.parse(val)), { message: "Date taken is not a valid date" })
    .transform((val) => (val ? new Date(val).toISOString() : null)),
  camera: optionalText(60, "Camera name"),
  lens: optionalText(60, "Lens name"),
  aperture: optionalText(20, "Aperture value"),
  shutterSpeed: optionalText(20, "Shutter speed value"),
  iso: optionalText(20, "ISO value"),
  focalLength: optionalText(20, "Focal length"),
  exposureBias: optionalText(20, "Exposure compensation"),
  place: optionalText(160, "Place name"),
  description: optionalText(500, "Description"),
});

export type PhotoInput = z.infer<typeof photoSchema>;

export function validatePhotoInput(data: unknown): { success: boolean; data?: PhotoInput; error?: string } {
  const result = photoSchema.safeParse(data);
  if (!result.success) {
    return {
      success: false,
      error: result.error.issues[0]?.message || "Invalid photo metadata input",
    };
  }
  return { success: true, data: result.data };
}
