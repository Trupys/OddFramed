import { NextRequest, NextResponse } from 'next/server';
import { errorMessage, getRequestUser, jsonError, readJson } from '@/lib/api';
import { validateCollectionTitle } from '@/lib/validations/collection';
import { DEFAULT_COLLECTION_SLUG, isDefaultCollection, slugify } from '@/lib/slug';
import { deleteKeys, isOwnKey } from '@/lib/r2';
import { friendlyLimit, isLimitError } from '@/lib/photos';
import { createAdminClient, hasAdminClient } from '@/lib/supabase/admin';

const PAGE_SIZE = 1000;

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
      if (isLimitError(rowResult.error)) return jsonError(403, friendlyLimit(rowResult.error.message ?? ''));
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

/**
 * Deletes one of the user's collections. Body: { photos: "keep" | "delete" }.
 * "keep" moves its photos to Unsorted; "delete" removes the photos and their
 * files too.
 */
export async function DELETE(req: NextRequest, context: { params: Promise<{ slug: string }> }) {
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
    const mode = body?.photos === 'delete' ? 'delete' : 'keep';
    // Photo rows are removed only by the server, together with their files.
    if (mode === 'delete' && !hasAdminClient()) {
      return jsonError(503, "Deleting photos isn't available right now. Please try again later.");
    }

    const { data: row } = await supabase.from('collections').select('id').eq('user_id', user.id).eq('slug', slug).maybeSingle();
    // Every photo, page by page (the database returns at most 1000 rows at a
    // time): each file must be found, or it would outlive its row.
    const photos: { id: string; r2_key: string | null; thumb_key?: string | null }[] = [];
    for (;;) {
      const { data, error: photosError } = await supabase
        .from('photos')
        .select('*')
        .eq('user_id', user.id)
        .eq('collection_slug', slug)
        .order('id', { ascending: true })
        .range(photos.length, photos.length + PAGE_SIZE - 1);
      if (photosError) return jsonError(500, 'Failed to load the collection');
      photos.push(...(data ?? []));
      if (!data || data.length < PAGE_SIZE) break;
    }
    if (!row && !photos?.length) return jsonError(404, 'Collection not found');

    if (photos?.length) {
      if (mode === 'keep') {
        if (!isDefaultCollection(slug)) {
          const { error } = await supabase
            .from('photos')
            .update({ collection_slug: DEFAULT_COLLECTION_SLUG })
            .eq('user_id', user.id)
            .eq('collection_slug', slug);
          if (error) return jsonError(500, 'Failed to move the photos to Unsorted');
        }
      } else {
        // The server's own client skips Row Level Security: the owner filter
        // here keeps it to this user's photos.
        const { error } = await createAdminClient().from('photos').delete().eq('user_id', user.id).eq('collection_slug', slug);
        if (error) return jsonError(500, 'Failed to delete the photos');
        const keys = photos
          .flatMap((p) => [p.r2_key, p.thumb_key])
          .filter((key): key is string => isOwnKey(key, user.id));
        await deleteKeys(keys).catch((err) => console.error('Some photo files could not be deleted:', err));
      }
    }

    if (row) {
      const { error } = await supabase.from('collections').delete().eq('id', row.id).eq('user_id', user.id);
      if (error) return jsonError(500, 'Failed to delete the collection');
    }
    return NextResponse.json({ success: true, deletedPhotos: mode === 'delete' ? photos?.length ?? 0 : 0 });
  } catch (err) {
    console.error('Delete collection route error:', err);
    return jsonError(500, errorMessage(err, 'Failed to delete the collection'));
  }
}
