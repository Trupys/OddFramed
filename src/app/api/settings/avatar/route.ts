import { NextRequest, NextResponse } from 'next/server';
import { errorMessage, getRequestUser, jsonError } from '@/lib/api';
import { deleteR2Object, putObject } from '@/lib/r2';
import { getSettingsRow, saveSettings, toSettings } from '@/lib/settings';
import { sniffPhoto, WEB_READY } from '@/lib/photo-format';

/** Profile photos are resized in the browser to 512 px, so they are small. */
const MAX_AVATAR_BYTES = 2 * 1024 * 1024;

function ownAvatarKey(key: string | null | undefined, userId: string): key is string {
  return !!key && key.startsWith(`avatars/${userId}/`) && !key.includes('..');
}

/** Uploads a new profile photo (raw image body) and makes it the current one. */
export async function POST(req: NextRequest) {
  const { supabase, user } = await getRequestUser();
  if (!user) return jsonError(401, 'Unauthorized');

  // Refuse big bodies before reading them into memory.
  if (Number(req.headers.get('content-length')) > MAX_AVATAR_BYTES) {
    return jsonError(400, 'Profile photos must be smaller than 2 MB');
  }

  let newKey: string | null = null;
  try {
    const bytes = new Uint8Array(await req.arrayBuffer());
    if (bytes.length === 0 || bytes.length > MAX_AVATAR_BYTES) {
      return jsonError(400, 'Profile photos must be smaller than 2 MB');
    }
    // Judge the file by its content, never by what the browser says it is.
    const kind = sniffPhoto(bytes);
    const type = kind === 'jpeg' || kind === 'png' || kind === 'webp' ? WEB_READY[kind] : undefined;
    if (!type) return jsonError(400, 'Use a JPG, PNG or WebP image');

    const previous = await getSettingsRow(supabase, user.id);
    newKey = `avatars/${user.id}/${Date.now()}_${crypto.randomUUID().slice(0, 8)}.${type.ext}`;
    await putObject(newKey, bytes, type.mime);
    const row = await saveSettings(supabase, user.id, { avatar_key: newKey });

    if (ownAvatarKey(previous?.avatar_key, user.id) && previous.avatar_key !== newKey) {
      await deleteR2Object(previous.avatar_key);
    }
    return NextResponse.json({ success: true, settings: toSettings(row) });
  } catch (err) {
    console.error('Avatar upload error:', err);
    if (newKey) await deleteR2Object(newKey);
    return jsonError(500, errorMessage(err, 'Could not save the profile photo'));
  }
}

/** Removes the custom profile photo (the Google picture is shown again). */
export async function DELETE() {
  try {
    const { supabase, user } = await getRequestUser();
    if (!user) return jsonError(401, 'Unauthorized');
    const previous = await getSettingsRow(supabase, user.id);
    const row = await saveSettings(supabase, user.id, { avatar_key: null });
    if (ownAvatarKey(previous?.avatar_key, user.id)) await deleteR2Object(previous.avatar_key);
    return NextResponse.json({ success: true, settings: toSettings(row) });
  } catch (err) {
    console.error('Avatar delete error:', err);
    return jsonError(500, errorMessage(err, 'Could not remove the profile photo'));
  }
}
