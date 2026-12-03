import { NextResponse } from "next/server";
import { getRequestUser, jsonError } from "@/lib/api";
import { finishSignIn } from "@/lib/sign-in";

/**
 * Password sign-ins happen in the browser; the form calls this right after,
 * so they get the same last step as /auth/callback.
 */
export async function POST(request: Request) {
  const { user } = await getRequestUser();
  if (!user) return jsonError(401, "Not signed in");
  return NextResponse.json({ next: await finishSignIn(user, request) });
}
