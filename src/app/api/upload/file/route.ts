import { NextRequest, NextResponse } from 'next/server';
import { errorMessage, getRequestUser, jsonError } from '@/lib/api';
import { allowedMimeType, deleteR2Object, newObjectKey, publicUrlFor, putObject, thumbKeyFor, MAX_THUMB_BYTES } from '@/lib/r2';
import { sniffPhoto, WEB_READY } from '@/lib/photo-format';
import { checkCollectionRoom, checkQuota, describeInsertError, insertPhoto } from '@/lib/photos';
import { createAdminClient, hasAdminClient } from '@/lib/supabase/admin';
import { validatePhotoInput } from '@/lib/validations/photo';
import { MAX_FILE_BYTES, SERVER_UPLOAD_LIMIT, formatBytes } from '@/lib/constants';
import { addGear } from '@/lib/settings';

/**
 * Fallback upload through the server, used when the browser can't PUT
 * directly to R2 (e.g. the bucket's CORS settings don't allow this site).
 * The browser only uses this for photos up to SERVER_UPLOAD_LIMIT
 * (src/lib/constants.ts), which keeps each request small.
 */
export async function POST(req: NextRequest) {
  const { supabase, user } = await getRequestUser();
  if (!user) return jsonError(401, 'Unauthorized');
  // Photo rows are added only by the server (users can't add them directly).
  if (!hasAdminClient()) return jsonError(503, "Uploads aren't available right now: the server isn't fully set up. Please try again later.");

  // The browser only sends small photos this way; refuse big bodies before reading them.
  if (Number(req.headers.get('content-length')) > SERVER_UPLOAD_LIMIT + MAX_THUMB_BYTES + 256 * 1024) {
    return jsonError(413, `Photos over ${formatBytes(SERVER_UPLOAD_LIMIT)} can't be sent this way.`);
  }

  let uploadedKey: string | null = null;
  try {
    const formData = await req.formData();
    const file = formData.get('file');
    if (!(file instanceof File)) return jsonError(400, 'No file provided');

    if (file.size <= 0 || file.size > MAX_FILE_BYTES) {
      return jsonError(400, `File is empty or too large (max ${formatBytes(MAX_FILE_BYTES)} per photo)`);
    }
    const mimeType = allowedMimeType(file.name, file.type);
    if (!mimeType) return jsonError(400, 'Unsupported file type. Use JPG, PNG, WEBP, AVIF or GIF.');
    const bytes = new Uint8Array(await file.arrayBuffer());
    // Judge the file by its content too, never only by its name and type.
    if (WEB_READY[sniffPhoto(bytes)]?.mime !== mimeType) {
      return jsonError(400, "This file isn't a JPG, PNG, WEBP, AVIF or GIF photo.");
    }

    const field = (name: string) => {
      const value = formData.get(name);
      return typeof value === 'string' && value !== '' ? value : null;
    };

    const validation = validatePhotoInput({
      title: field('title') || file.name,
      collectionSlug: field('collectionSlug'),
      latitude: field('latitude'),
      longitude: field('longitude'),
      takenAt: field('takenAt'),
      camera: field('camera'),
      lens: field('lens'),
      aperture: field('aperture'),
      shutterSpeed: field('shutterSpeed'),
      iso: field('iso'),
      focalLength: field('focalLength'),
      exposureBias: field('exposureBias'),
      place: field('place'),
      description: field('description'),
    });
    if (!validation.success || !validation.data) {
      return jsonError(400, validation.error || 'Invalid metadata input');
    }

    const quota = await checkQuota(supabase, user.id, file.size);
    if (!quota.ok) return jsonError(quota.status, quota.details || quota.error);
    const room = await checkCollectionRoom(supabase, user.id, validation.data.collectionSlug);
    if (!room.ok) return jsonError(room.status, room.error);

    const key = newObjectKey(user.id, file.name);
    await putObject(key, bytes, mimeType);
    uploadedKey = key;

    // Optional small preview: must really be a small JPEG.
    let thumbKey: string | null = null;
    const thumb = formData.get('thumb');
    if (thumb instanceof File && thumb.size > 0 && thumb.size <= MAX_THUMB_BYTES) {
      const bytes = new Uint8Array(await thumb.arrayBuffer());
      if (sniffPhoto(bytes) === 'jpeg') {
        thumbKey = thumbKeyFor(key);
        await putObject(thumbKey, bytes, 'image/jpeg');
      }
    }

    const { data: photo, error } = await insertPhoto(createAdminClient(), {
      userId: user.id,
      key,
      publicUrl: publicUrlFor(key),
      fileName: file.name,
      fileSize: file.size,
      width: Number(field('width')) || null,
      height: Number(field('height')) || null,
      thumbKey,
      input: validation.data,
    });

    if (error) {
      console.error('Supabase DB Insert Error:', error);
      await deleteR2Object(key);
      if (thumbKey) await deleteR2Object(thumbKey);
      const described = describeInsertError(error);
      return jsonError(described.status, described.error);
    }

    await addGear(supabase, user.id, { camera: validation.data.camera, lens: validation.data.lens });
    return NextResponse.json({ success: true, photo });
  } catch (err) {
    console.error('Server-side R2 upload error:', err);
    if (uploadedKey) await deleteR2Object(uploadedKey);
    return jsonError(500, errorMessage(err, 'Server upload failed'));
  }
}
