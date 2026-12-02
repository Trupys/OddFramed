import "server-only";
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export function jsonError(status: number, error: string, extra?: Record<string, unknown>) {
  return NextResponse.json({ error, ...extra }, { status });
}

/** The Supabase client for this request and the signed-in user (or null). */
export async function getRequestUser() {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getUser();
  return { supabase, user: error ? null : data.user };
}

/** Request body as an object, or null if it isn't valid JSON. */
export async function readJson(req: Request): Promise<Record<string, unknown> | null> {
  try {
    const body = await req.json();
    return body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** R2 errors that mean the server's storage keys are wrong, not the photo. */
const STORAGE_KEY_ERRORS = new Set(["SignatureDoesNotMatch", "InvalidAccessKeyId", "AccessDenied", "InvalidArgument", "Unauthorized"]);

export function errorMessage(err: unknown, fallback: string): string {
  const name = (err as { name?: string; $metadata?: unknown } | null)?.name;
  if (err && typeof err === "object" && "$metadata" in err && name && STORAGE_KEY_ERRORS.has(name)) {
    // The details stay in the server log; the person uploading can't fix this.
    console.error("Photo storage rejected the server's access key:", name);
    return "Photo storage is temporarily unavailable, so the photo wasn't saved. Please try again later.";
  }
  return err instanceof Error && err.message ? err.message : fallback;
}
