import { NextRequest, NextResponse } from 'next/server';
import { errorMessage, getRequestUser, jsonError, readJson } from '@/lib/api';
import { validateCollectionTitle } from '@/lib/validations/collection';
import { slugify } from '@/lib/slug';
import { checkCollectionRoom, friendlyLimit, isLimitError } from '@/lib/photos';

export async function POST(req: NextRequest) {
  try {
    const { supabase, user } = await getRequestUser();
    if (!user) return jsonError(401, 'Unauthorized');

    const body = await readJson(req);
    const validation = validateCollectionTitle(typeof body?.title === 'string' ? body.title : '');
    if (!validation.success || !validation.data) {
      return jsonError(400, validation.error || 'Invalid collection name');
    }

    const title = validation.data;
    const slug = slugify(title);

    // Names are unique per user, including collections that only exist on photos.
    const [{ data: existing }, { count: photosWithSlug }] = await Promise.all([
      supabase.from('collections').select('id').eq('user_id', user.id).eq('slug', slug).maybeSingle(),
      supabase.from('photos').select('id', { count: 'exact', head: true }).eq('user_id', user.id).eq('collection_slug', slug),
    ]);
    if (existing || (photosWithSlug ?? 0) > 0) {
      return jsonError(400, 'A collection with this name already exists');
    }
    const room = await checkCollectionRoom(supabase, user.id, title);
    if (!room.ok) return jsonError(room.status, room.error);

    const { data: collection, error: dbError } = await supabase
      .from('collections')
      .insert({ user_id: user.id, title, slug, description: `Collection: ${title}` })
      .select()
      .single();

    if (dbError) {
      if (dbError.code === '23505') return jsonError(400, 'A collection with this name already exists');
      if (isLimitError(dbError)) return jsonError(403, friendlyLimit(dbError.message ?? ''));
      console.error('Failed to create collection:', dbError);
      return jsonError(500, 'Failed to create collection');
    }

    return NextResponse.json({ success: true, collection });
  } catch (err) {
    console.error('Create collection route error:', err);
    return jsonError(500, errorMessage(err, 'Failed to create collection'));
  }
}
