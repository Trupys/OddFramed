import { NextRequest, NextResponse } from 'next/server';
import { errorMessage, getRequestUser, jsonError, readJson } from '@/lib/api';
import {
  allowedMimeType,
  copyObject,
  deleteR2Object,
  finalKeyFor,
  headObject,
  isOwnPendingKey,
  publicUrlFor,
  readObjectStart,
  thumbKeyFor,
  MAX_THUMB_BYTES,
} from '@/lib/r2';
import { sniffPhoto, WEB_READY } from '@/lib/photo-format';
import { checkCollectionRoom, checkQuota, describeInsertError, insertPhoto } from '@/lib/photos';
import { createAdminClient, hasAdminClient } from '@/lib/supabase/admin';
import { validatePhotoInput } from '@/lib/validations/photo';
import { MAX_FILE_BYTES } from '@/lib/constants';
import { addGear } from '@/lib/settings';

/**
 * Step 2 of a direct upload: records the photo after the browser has PUT the
 * file into the user's pending folder (uploads/<user>/). Nothing about the
 * file is taken on trust: the key must be the user's own pending key, and the
 * size and type are read back from R2. Only then is the file moved into
 * photos/<user>/ and saved. Rejected files stay in uploads/, which an R2
 * lifecycle rule empties, and are deleted right away where possible.
 */
export async function POST(req: NextRequest) {
  const { supabase, user } = await getRequestUser();
  if (!user) return jsonError(401, 'Unauthorized');
  // Photo rows are added only by the server (users can't add them directly).
  if (!hasAdminClient()) return jsonError(503, "Uploads aren't available right now: the server isn't fully set up. Please try again later.");

  const body = await readJson(req);
  const pendingKey = body?.r2Key;

  // Never touch (or delete) a key outside this user's own pending folder.
  if (!isOwnPendingKey(pendingKey, user.id)) {
    return jsonError(400, 'Invalid upload key');
  }
  const finalKey = finalKeyFor(pendingKey, user.id);

  try {
    // Repeated commit (double click, network retry): the photo is already
    // saved, so return it and never delete its file.
    const { data: existing } = await supabase
      .from('photos')
      .select('*')
      .eq('user_id', user.id)
      .eq('r2_key', finalKey)
      .maybeSingle();
    if (existing) return NextResponse.json({ success: true, photo: existing });

    const stored = await headObject(pendingKey);
    if (!stored) return jsonError(400, 'Uploaded file not found. Please try again.');

    const fileName = typeof body?.fileName === 'string' && body.fileName ? body.fileName : pendingKey.split('/').pop()!;
    const reject = async (status: number, error: string, extra?: Record<string, unknown>) => {
      await deleteR2Object(pendingKey);
      return jsonError(status, error, extra);
    };

    if (stored.size <= 0 || stored.size > MAX_FILE_BYTES) return reject(400, 'File is empty or too large');
    const mimeType = allowedMimeType(pendingKey, stored.contentType);
    if (!mimeType) return reject(400, 'Unsupported file type. Use JPG, PNG, WEBP, AVIF or GIF.');
    // Judge the file by its content too, never only by its name and the type
    // the browser claimed: only real photos are kept.
    if (WEB_READY[sniffPhoto(await readObjectStart(pendingKey))]?.mime !== mimeType) {
      return reject(400, "This file isn't a JPG, PNG, WEBP, AVIF or GIF photo.");
    }

    const validation = validatePhotoInput({
      title: body?.title || fileName,
      collectionSlug: body?.collectionSlug,
      latitude: body?.latitude ?? null,
      longitude: body?.longitude ?? null,
      takenAt: body?.takenAt ?? null,
      camera: body?.camera ?? null,
      lens: body?.lens ?? null,
      aperture: body?.aperture ?? null,
      shutterSpeed: body?.shutterSpeed ?? null,
      iso: body?.iso ?? null,
      focalLength: body?.focalLength ?? null,
      exposureBias: body?.exposureBias ?? null,
      place: body?.place ?? null,
      description: body?.description ?? null,
    });
    if (!validation.success || !validation.data) return reject(400, validation.error || 'Invalid metadata input');

    // Re-check limits with the real file size (the presign step only saw the
    // size the browser claimed).
    const quota = await checkQuota(supabase, user.id, stored.size);
    if (!quota.ok) return reject(quota.status, quota.error, quota.details ? { details: quota.details } : undefined);
    const room = await checkCollectionRoom(supabase, user.id, validation.data.collectionSlug);
    if (!room.ok) return reject(room.status, room.error, room.details ? { details: room.details } : undefined);

    // Move the checked file to its permanent place.
    await copyObject(pendingKey, finalKey);
    await deleteR2Object(pendingKey);

    // Its small preview, if the browser sent one. The key is derived here,
    // never taken from the request; anything odd is simply dropped.
    let thumbKey: string | null = null;
    const pendingThumb = thumbKeyFor(pendingKey);
    const thumb = await headObject(pendingThumb).catch(() => null);
    if (thumb) {
      const isJpeg = thumb.size > 0 && thumb.size <= MAX_THUMB_BYTES && thumb.contentType === 'image/jpeg' &&
        sniffPhoto(await readObjectStart(pendingThumb)) === 'jpeg';
      if (isJpeg) {
        thumbKey = thumbKeyFor(finalKey);
        await copyObject(pendingThumb, thumbKey);
      }
      await deleteR2Object(pendingThumb);
    }

    const { data: photo, error } = await insertPhoto(createAdminClient(), {
      userId: user.id,
      key: finalKey,
      publicUrl: publicUrlFor(finalKey),
      fileName,
      fileSize: stored.size,
      width: Number(body?.width) || null,
      height: Number(body?.height) || null,
      thumbKey,
      input: validation.data,
    });

    if (error) {
      console.error('Supabase photo insert error:', error);
      const described = describeInsertError(error);
      // 23505: a concurrent request saved this same file first; keep it.
      if (error.code !== '23505') {
        await deleteR2Object(finalKey);
        if (thumbKey) await deleteR2Object(thumbKey);
      }
      return jsonError(described.status, described.error, described.status === 403 ? { details: described.error } : undefined);
    }

    // New camera or lens? Add it to the user's camera bag.
    await addGear(supabase, user.id, { camera: validation.data.camera, lens: validation.data.lens });
    return NextResponse.json({ success: true, photo });
  } catch (err) {
    // Unexpected failure (e.g. R2 unreachable). The pending file is left for
    // the lifecycle rule rather than risk deleting a file another request
    // has already saved.
    console.error('Upload commit route error:', err);
    return jsonError(500, errorMessage(err, 'An error occurred while saving photo metadata'));
  }
}
