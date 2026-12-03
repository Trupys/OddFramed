import { NextResponse } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { finishSignIn } from "@/lib/sign-in";

const EMAIL_LINK_TYPES: EmailOtpType[] = ["signup", "email", "recovery", "email_change"];

/**
 * Where Google (and other providers) and email links return to.
 *  - ?code=…: the default links, which finish in the browser that started them.
 *  - ?token_hash=…&type=…: email templates that link here directly, which
 *    also work when the email is opened on another device.
 */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const code = searchParams.get("code");
  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type") as EmailOtpType | null;
  const supabase = await createClient();

  const { data, error } = code
    ? await supabase.auth.exchangeCodeForSession(code)
    : tokenHash && type && EMAIL_LINK_TYPES.includes(type)
      ? await supabase.auth.verifyOtp({ token_hash: tokenHash, type })
      : { data: { user: null }, error: true };

  if (!error && data.user) {
    // A password-reset link opens Settings to choose the new password.
    const next = type === "recovery" ? "/settings?password=reset" : searchParams.get("next");
    return redirect(await finishSignIn(data.user, request, next));
  }

  // Back to the home page, which shows the sign-in card again.
  return redirect("/?auth_error=true");
}

/**
 * To a path on this site. Relative, so the visitor stays on the address they
 * used; only the path, query and hash are kept, percent-encoded (headers
 * can't carry letters like "š").
 */
function redirect(path: string) {
  const url = new URL(path, "http://localhost");
  return new NextResponse(null, { status: 307, headers: { Location: url.pathname + url.search + url.hash } });
}
