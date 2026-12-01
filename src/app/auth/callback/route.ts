import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { recordSignup } from '@/lib/signup-guard';

/** Only same-site paths like "/collections"; never "//evil.com" or "@evil.com". */
function safeNextPath(value: string | null): string {
  if (!value || !value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\')) return '/';
  return value;
}

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get('code');
  const next = safeNextPath(searchParams.get('next'));

  if (code) {
    const supabase = await createClient();
    const { data, error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      if (data.user) {
        // Never let the free-account check break signing in.
        try {
          await recordSignup(data.user, request.headers);
        } catch (err) {
          console.error('Sign-up network check failed:', err);
        }
      }
      return NextResponse.redirect(new URL(next, origin));
    }
  }

  // Return the user to the home page, which shows the sign-in card again.
  return NextResponse.redirect(new URL('/?auth_error=true', origin));
}
