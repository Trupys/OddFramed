import { NextRequest, NextResponse } from 'next/server';
import { errorMessage, getRequestUser, jsonError, readJson } from '@/lib/api';
import { deleteR2Object, isOwnKey } from '@/lib/r2';
import { checkCollectionRoom, ensureCollection, friendlyLimit, isLimitError, withOptionalColumns } from '@/lib/photos';
import { createAdminClient, hasAdminClient } from '@/lib/supabase/admin';
import { validateCollectionTitle } from '@/lib/validations/collection';
import { validatePhotoInput } from '@/lib/validations/photo';
import { addGear } from '@/lib/settings';
import { slugify, titleFromSlug } from '@/lib/slug';

type Context = { params: Promise<{ id: string }> };

export async function DELETE(_req: NextRequest, context: Context) {
  try {
    const { id } = await context.params;
    const { supabase, user } = await getRequestUser();
    if (!user) return jsonError(401, 'Unauthorized');
    // Photo rows are removed only by the server, together with their files.
    if (!hasAdminClient()) return jsonError(503, "Deleting photos isn't available right now. Please try again later.");

    // Only the owner's own photo can be found here.
    const { data: photo, error: fetchError } = await supabase
      .from('photos')
      .select('*')
      .eq('id', id)
      .eq('user_id', user.id)
      .maybeSingle();

    if (fetchError) return jsonError(500, 'Failed to load photo');
    if (!photo) return jsonError(404, 'Photo not found');

    // Delete the record first: if that fails, the photo stays intact. The
    // server's own client skips Row Level Security, so the owner filter here
    // is what keeps it to this user's photo.
    const { error: deleteError } = await createAdminClient()
      .from('photos')
      .delete()
      .eq('id', id)
      .eq('user_id', user.id);

    if (deleteError) {
      return jsonError(500, 'Failed to delete photo from database');
    }

    // Storage used is recalculated by a database trigger.
    if (isOwnKey(photo.r2_key, user.id)) await deleteR2Object(photo.r2_key);
    if (isOwnKey(photo.thumb_key, user.id)) await deleteR2Object(photo.thumb_key);

    return NextResponse.json({ success: true, deletedId: id });
  } catch (err) {
    console.error('Delete photo route error:', err);
    return jsonError(500, errorMessage(err, 'Failed to delete photo'));
  }
}

export async function PATCH(req: NextRequest, context: Context) {
  try {
    const { id } = await context.params;
    const { supabase, user } = await getRequestUser();
    if (!user) return jsonError(401, 'Unauthorized');

    const body = await readJson(req);
    const validation = validatePhotoInput(body);
    if (!validation.success || !validation.data) {
      return jsonError(400, validation.error || 'Invalid photo metadata');
    }

    const {
      title,
      collectionSlug,
      latitude,
      longitude,
      takenAt,
      camera,
      lens,
      aperture,
      shutterSpeed,
      iso,
      focalLength,
      exposureBias,
      place,
      description,
    } = validation.data;

    // Only the owner's own photo, before anything is created for it.
    const { data: existing, error: findError } = await supabase
      .from('photos')
      .select('id')
      .eq('id', id)
      .eq('user_id', user.id)
      .maybeSingle();
    if (findError || !existing) return jsonError(404, 'Photo not found');

    // Moving the photo to a new collection needs room for one on the plan.
    // The collection is made first, so it keeps the typed name.
    const newSlug = slugify(collectionSlug);
    const room = await checkCollectionRoom(supabase, user.id, collectionSlug);
    if (!room.ok) return jsonError(room.status, room.error);
    const typed = validateCollectionTitle(collectionSlug);
    const refused = await ensureCollection(supabase, user.id, typed.success && typed.data ? typed.data : titleFromSlug(newSlug), newSlug);
    if (refused) return jsonError(refused.status, friendlyLimit(refused.error));

    const changes: Record<string, unknown> = {
      title,
      collection_slug: newSlug,
      latitude: latitude ?? null,
      longitude: longitude ?? null,
      taken_at: takenAt || null,
      camera: camera || null,
      lens: lens || null,
      aperture: aperture || null,
      shutter_speed: shutterSpeed || null,
      iso: iso || null,
      description: description || null,
    };
    // Newer fields: only touched when sent (older pages don't send them).
    if (body && 'focalLength' in body) changes.focal_length = focalLength || null;
    if (body && 'exposureBias' in body) changes.exposure_bias = exposureBias || null;
    if (body && 'place' in body) changes.place = place || null;

    const { data: photo, error: updateError } = await withOptionalColumns(changes, (row) =>
      supabase.from('photos').update(row).eq('id', id).eq('user_id', user.id).select().maybeSingle(),
    );

    if (updateError) {
      if (isLimitError(updateError)) return jsonError(403, friendlyLimit(updateError.message ?? ''));
      console.error('Failed to update photo metadata:', updateError);
      return jsonError(500, 'Failed to update photo parameters');
    }
    if (!photo) return jsonError(404, 'Photo not found');

    await addGear(supabase, user.id, { camera, lens });
    return NextResponse.json({ success: true, photo });
  } catch (err) {
    console.error('Update photo route error:', err);
    return jsonError(500, errorMessage(err, 'Failed to update photo parameters'));
  }
}
