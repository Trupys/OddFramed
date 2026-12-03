import { NextRequest, NextResponse } from 'next/server';
import { errorMessage, getRequestUser, jsonError, readJson } from '@/lib/api';
import { deleteR2Object, isOwnKey } from '@/lib/r2';
import { withOptionalColumns } from '@/lib/photos';
import { validatePhotoInput } from '@/lib/validations/photo';
import { addGear } from '@/lib/settings';
import { slugify } from '@/lib/slug';

type Context = { params: Promise<{ id: string }> };

export async function DELETE(_req: NextRequest, context: Context) {
  try {
    const { id } = await context.params;
    const { supabase, user } = await getRequestUser();
    if (!user) return jsonError(401, 'Unauthorized');

    // Only the owner's own photo can be found here.
    const { data: photo, error: fetchError } = await supabase
      .from('photos')
      .select('*')
      .eq('id', id)
      .eq('user_id', user.id)
      .maybeSingle();

    if (fetchError) return jsonError(500, 'Failed to load photo');
    if (!photo) return jsonError(404, 'Photo not found');

    // Delete the record first: if that fails, the photo stays intact.
    const { error: deleteError } = await supabase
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

    const changes: Record<string, unknown> = {
      title,
      collection_slug: slugify(collectionSlug),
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
