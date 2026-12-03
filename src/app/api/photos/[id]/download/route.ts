import { NextRequest, NextResponse } from 'next/server';
import { errorMessage, getRequestUser, jsonError } from '@/lib/api';
import { isOwnKey, presignDownload } from '@/lib/r2';

type Context = { params: Promise<{ id: string }> };

/** Downloads the photo file under its title (owner only; a short-lived link). */
export async function GET(_req: NextRequest, context: Context) {
  try {
    const { id } = await context.params;
    const { supabase, user } = await getRequestUser();
    if (!user) return jsonError(401, 'Unauthorized');

    const { data: photo, error } = await supabase
      .from('photos')
      .select('r2_key, title, file_name')
      .eq('id', id)
      .eq('user_id', user.id)
      .maybeSingle();
    if (error) return jsonError(500, 'Failed to load photo');
    if (!photo || !isOwnKey(photo.r2_key, user.id)) return jsonError(404, 'Photo not found');

    const extension = String(photo.r2_key).split('.').pop() || 'jpg';
    const name = `${String(photo.title || photo.file_name || 'photo').trim()}.${extension}`;
    const url = await presignDownload(photo.r2_key, name);
    return NextResponse.redirect(url, { status: 302, headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    console.error('Download route error:', err);
    return jsonError(500, errorMessage(err, 'Failed to prepare the download'));
  }
}
