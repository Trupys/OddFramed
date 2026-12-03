import { NextRequest, NextResponse } from 'next/server';
import { errorMessage, getRequestUser, jsonError, readJson } from '@/lib/api';
import { deleteKeys, listKeys, pendingPrefix, userPrefix } from '@/lib/r2';
import { createAdminClient, hasAdminClient } from '@/lib/supabase/admin';
import { getSettingsRow } from '@/lib/settings';

/** "Download my data": everything stored about the user, as JSON. */
export async function GET() {
  try {
    const { supabase, user } = await getRequestUser();
    if (!user) return jsonError(401, 'Unauthorized');

    const [profile, collections, photos, settings] = await Promise.all([
      supabase.from('users').select('*').eq('id', user.id).maybeSingle(),
      supabase.from('collections').select('*').eq('user_id', user.id),
      supabase.from('photos').select('*').eq('user_id', user.id).order('created_at', { ascending: true }),
      getSettingsRow(supabase, user.id),
    ]);
    if (profile.error || collections.error || photos.error) return jsonError(500, 'Could not collect your data. Please try again.');

    const data = {
      exportedAt: new Date().toISOString(),
      account: { id: user.id, email: user.email, profile: profile.data },
      settings,
      collections: collections.data,
      // public_url is where each photo file can be downloaded.
      photos: photos.data,
    };
    const date = new Date().toISOString().slice(0, 10);
    return new NextResponse(JSON.stringify(data, null, 2), {
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': `attachment; filename="oddframed-data-${date}.json"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (err) {
    console.error('Export route error:', err);
    return jsonError(500, errorMessage(err, 'Could not collect your data'));
  }
}

/**
 * Deletes the account: every photo file, then the login itself, which removes
 * the profile, photos, collections and settings with it (database cascade).
 * Body: { confirm: "DELETE" }.
 */
export async function DELETE(req: NextRequest) {
  try {
    const { supabase, user } = await getRequestUser();
    if (!user) return jsonError(401, 'Unauthorized');
    const body = await readJson(req);
    if (body?.confirm !== 'DELETE') return jsonError(400, 'Type DELETE to confirm');
    if (!hasAdminClient()) return jsonError(503, "Deleting accounts isn't available yet. Please contact us instead.");

    // A paid subscription would keep billing after the account is gone.
    const { data: profile, error: profileError } = await supabase
      .from('users')
      .select('plan, stripe_subscription_id')
      .eq('id', user.id)
      .maybeSingle();
    if (profileError) return jsonError(500, 'Could not check your plan. Please try again.');
    if (profile?.stripe_subscription_id && profile.plan && profile.plan !== 'free') {
      return jsonError(409, 'Cancel your paid plan in the billing portal first, then delete the account.');
    }

    const keys = (await Promise.all([userPrefix(user.id), pendingPrefix(user.id), `avatars/${user.id}/`].map(listKeys))).flat();
    await deleteKeys(keys);

    const { error } = await createAdminClient().auth.admin.deleteUser(user.id);
    if (error) {
      console.error('Account deletion failed:', error);
      return jsonError(500, 'Your photos were removed, but the account could not be deleted. Please try again.');
    }
    return NextResponse.json({ success: true, deletedFiles: keys.length });
  } catch (err) {
    console.error('Delete account route error:', err);
    return jsonError(500, errorMessage(err, 'Could not delete the account'));
  }
}
