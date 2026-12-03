import { NextRequest, NextResponse } from 'next/server';
import { errorMessage, getRequestUser, jsonError, readJson } from '@/lib/api';
import { allowedMimeType, generatePresignedUploadUrl, newPendingKey, thumbKeyFor } from '@/lib/r2';
import { checkQuota } from '@/lib/photos';
import { MAX_FILE_BYTES, formatBytes } from '@/lib/constants';

/**
 * Step 1 of a direct upload: checks the user's limits and returns a
 * short-lived URL that lets the browser PUT one file straight into R2.
 */
export async function POST(req: NextRequest) {
  try {
    const { supabase, user } = await getRequestUser();
    if (!user) return jsonError(401, 'Unauthorized');

    const body = await readJson(req);
    const fileName = typeof body?.fileName === 'string' ? body.fileName : '';
    const fileSize = Number(body?.fileSize);
    const contentType = typeof body?.contentType === 'string' ? body.contentType : null;

    if (!fileName || !Number.isInteger(fileSize) || fileSize <= 0) {
      return jsonError(400, 'Invalid file parameter');
    }
    if (fileSize > MAX_FILE_BYTES) {
      return jsonError(400, `File is too large (max ${formatBytes(MAX_FILE_BYTES)} per photo)`);
    }

    const mimeType = allowedMimeType(fileName, contentType);
    if (!mimeType) {
      return jsonError(400, 'Unsupported file type. Use JPG, PNG, WEBP, AVIF or GIF.');
    }

    const quota = await checkQuota(supabase, user.id, fileSize);
    if (!quota.ok) return jsonError(quota.status, quota.error, quota.details ? { details: quota.details } : undefined);

    const key = newPendingKey(user.id, fileName);
    const presigned = await generatePresignedUploadUrl(key, mimeType);
    // A small preview for galleries and the map (optional; always JPEG).
    const thumb = body?.thumb === true ? await generatePresignedUploadUrl(thumbKeyFor(key), 'image/jpeg') : null;

    return NextResponse.json({
      uploadUrl: presigned.uploadUrl,
      r2Key: presigned.key,
      contentType: mimeType,
      thumbUploadUrl: thumb?.uploadUrl ?? null,
    });
  } catch (err) {
    console.error('Presign route error:', err);
    return jsonError(500, errorMessage(err, 'Failed to generate presigned upload URL'));
  }
}
