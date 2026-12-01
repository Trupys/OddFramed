import { z } from "zod";

// Zod Schema for Collection Title Validation.
// Letters from any language are allowed (e.g. "Kelionė į Paryžių").
export const collectionTitleSchema = z
  .string({ message: "Collection title is required" })
  .trim()
  .min(2, { message: "Collection title must be at least 2 characters long" })
  .max(50, { message: "Collection title cannot exceed 50 characters" })
  .regex(/^[\p{L}\p{M}\p{N}\s\-._,&'()]+$/u, {
    message: "Title contains invalid characters (slashes, brackets, or symbols are not allowed)",
  });

export function validateCollectionTitle(newTitle: string, currentTitle?: string): { success: boolean; error?: string; data?: string } {
  const result = collectionTitleSchema.safeParse(newTitle);

  if (!result.success) {
    return { success: false, error: result.error.issues[0]?.message || "Invalid collection title" };
  }

  if (currentTitle && result.data.toLowerCase() === currentTitle.trim().toLowerCase()) {
    return { success: false, error: "New title must be different from the current name" };
  }

  return { success: true, data: result.data };
}
