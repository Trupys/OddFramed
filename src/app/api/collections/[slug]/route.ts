import { NextRequest, NextResponse } from 'next/server';
import { errorMessage, getRequestUser, jsonError, readJson } from '@/lib/api';
import { validateCollectionTitle } from '@/lib/validations/collection';
import { slugify } from '@/lib/slug';

/**
 * Renames one of the user's collections: updates its row in `collections`
 * (creating it if the collection only existed on photos) and moves the
 * user's photos to the new slug.
 */
export async function PATCH(req: NextRequest, context: { params: Promise<{ slug: string }> }) {
  try {
    const { slug: rawSlug } = await context.params;
    let slug = rawSlug;
    try {
      slug = decodeURIComponent(rawSlug);
    } catch {
      return jsonError(400, 'Invalid collection');
    }
    const { supabase, user } = await getRequestUser();
    if (!user) return jsonError(401, 'Unauthorized');

    const body = await readJson(req);
    const validation = validateCollectionTitle(typeof body?.newTitle === 'string' ? body.newTitle : '');
    if (!validation.success || !validation.data) {
      return jsonError(400, validation.error || 'Invalid collection title');
    }

    const newTitle = validation.data;
    const newSlug = slugify(newTitle);

    const [{ data: row }, { count: photoCount }] = await Promise.all([
      supabase.from('collections').select('id').eq('user_id', user.id).eq('slug', slug).maybeSingle(),
      supabase.from('photos').select('id', { count: 'exact', head: true }).eq('user_id', user.id).eq('collection_slug', slug),
    ]);
    if (!row && !photoCount) return jsonError(404, 'Collection not found');

    if (newSlug !== slug) {
      const [{ data: clash }, { count: clashPhotos }] = await Promise.all([
        supabase.from('collections').select('id').eq('user_id', user.id).eq('slug', newSlug).maybeSingle(),
        supabase.from('photos').select('id', { count: 'exact', head: true }).eq('user_id', user.id).eq('collection_slug', newSlug),
      ]);
      if (clash || (clashPhotos ?? 0) > 0) {
        return jsonError(400, 'A collection with this name already exists');
      }
    }

    // 1. The collection row: rename it, or create it for a photo-only collection.
    const rowResult = row
      ? await supabase
          .from('collections')
          .update({ title: newTitle, slug: newSlug })
          .eq('id', row.id)
          .eq('user_id', user.id)
      : await supabase
          .from('collections')
          .insert({ user_id: user.id, title: newTitle, slug: newSlug, description: `Collection: ${newTitle}` });

    if (rowResult.error) {
      console.error('Failed to rename collection row:', rowResult.error);
      return jsonError(500, 'Failed to update collection name');
    }

    // 2. Move the photos.
    if (newSlug !== slug) {
      const { error: photosError } = await supabase
        .from('photos')
        .update({ collection_slug: newSlug })
        .eq('user_id', user.id)
        .eq('collection_slug', slug);

      if (photosError) {
        console.error('Failed to move photos to renamed collection:', photosError);
        // Undo step 1 so the collection and its photos stay together.
        if (row) {
          await supabase.from('collections').update({ slug }).eq('id', row.id).eq('user_id', user.id);
        } else {
          await supabase.from('collections').delete().eq('user_id', user.id).eq('slug', newSlug);
        }
        return jsonError(500, 'Failed to update collection name');
      }
    }

    return NextResponse.json({ success: true, oldSlug: slug, newSlug, newTitle });
  } catch (err) {
    console.error('Rename collection route error:', err);
    return jsonError(500, errorMessage(err, 'Failed to rename collection'));
  }
}
