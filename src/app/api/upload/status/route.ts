import { NextResponse } from 'next/server';
import { getRequestUser, jsonError } from '@/lib/api';
import { headObject } from '@/lib/r2';

/**
 * Tells the upload window why a direct upload failed: whether photo storage
 * accepts the server's keys at all. Reads one (missing) object in the
 * user's own folder; nothing is written.
 */
export async function GET() {
  const { user } = await getRequestUser();
  if (!user) return jsonError(401, 'Unauthorized');
  try {
    await headObject(`photos/${user.id}/.storage-check`);
    return NextResponse.json({ storage: 'ok' });
  } catch (err) {
    const name = (err as { name?: string } | null)?.name ?? 'Error';
    console.error('Photo storage check failed:', name);
    return NextResponse.json({ storage: 'unavailable' });
  }
}
