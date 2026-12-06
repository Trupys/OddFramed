import { NextRequest } from 'next/server';
import { downloadZip } from 'client-zip';
import { errorMessage, getRequestUser, jsonError } from '@/lib/api';
import { DEFAULT_COLLECTION_SLUG, LEGACY_DEFAULT_SLUG, titleFromSlug } from '@/lib/slug';
import { getObject, isOwnKey } from '@/lib/r2';

type Context = { params: Promise<{ slug: string }> };

type Row = { id: string; r2_key: string | null; title: string | null; file_name: string | null; taken_at: string | null; created_at: string | null };

const PAGE_SIZE = 1000;

/** A file name that is safe in every system's zip tools. */
function safeName(name: string): string {
  const clean = name.replace(/[\u0000-\u001f\u007f/\\:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/^\.+/, '');
  return clean.slice(0, 120).trim() || 'photo';
}

/**
 * Downloads one of the user's collections as a .zip of the original photo
 * files (owner only). The zip is made while it downloads: each file is read
 * from storage and passed straight on, uncompressed (photos don't shrink), so
 * the server holds only a little of it at a time. Downloads don't count
 * against any plan limit.
 */
export async function GET(_req: NextRequest, context: Context) {
  try {
    const { slug: rawSlug } = await context.params;
    let slug: string;
    try {
      slug = decodeURIComponent(rawSlug);
    } catch {
      return jsonError(400, 'Invalid collection');
    }
    const { supabase, user } = await getRequestUser();
    if (!user) return jsonError(401, 'Unauthorized');

    const { data: collection, error: collectionError } = await supabase
      .from('collections')
      .select('title')
      .eq('user_id', user.id)
      .eq('slug', slug)
      .maybeSingle();
    if (collectionError) return jsonError(500, 'Failed to load the collection');

    // Unsorted also holds photos from before it was renamed (as the pages show them).
    const slugs = [slug];
    if (slug === DEFAULT_COLLECTION_SLUG) {
      const { data: legacy } = await supabase
        .from('collections')
        .select('id')
        .eq('user_id', user.id)
        .eq('slug', LEGACY_DEFAULT_SLUG)
        .maybeSingle();
      if (!legacy) slugs.push(LEGACY_DEFAULT_SLUG);
    }

    const rows: Row[] = [];
    for (;;) {
      const { data, error } = await supabase
        .from('photos')
        .select('id, r2_key, title, file_name, taken_at, created_at')
        .eq('user_id', user.id)
        .in('collection_slug', slugs)
        .order('taken_at', { ascending: true, nullsFirst: false })
        .order('id', { ascending: true })
        .range(rows.length, rows.length + PAGE_SIZE - 1);
      if (error) return jsonError(500, 'Failed to load the photos');
      rows.push(...((data ?? []) as Row[]));
      if (!data || data.length < PAGE_SIZE) break;
    }

    const photos = rows.filter((row): row is Row & { r2_key: string } => isOwnKey(row.r2_key, user.id));
    if (!collection && photos.length === 0) return jsonError(404, 'Collection not found');
    if (photos.length === 0) return jsonError(404, 'This collection has no photos to download');

    // One name per photo: its title (or file name), numbered when two match.
    const used = new Map<string, number>();
    const named = photos.map((photo) => {
      const extension = (photo.r2_key.split('.').pop() || 'jpg').toLowerCase();
      const base = safeName(photo.title || photo.file_name?.replace(/\.[^.]+$/, '') || 'photo');
      const key = `${base}.${extension}`.toLowerCase();
      const seen = (used.get(key) ?? 0) + 1;
      used.set(key, seen);
      return { ...photo, name: seen === 1 ? `${base}.${extension}` : `${base} (${seen}).${extension}` };
    });

    async function* files() {
      for (const photo of named) {
        // A file that can't be read is left out rather than breaking the whole download.
        const file = await getObject(photo.r2_key).catch((err) => {
          console.error('Collection download: could not read', photo.id, err);
          return null;
        });
        if (!file) continue;
        const date = photo.taken_at ?? photo.created_at;
        yield { name: photo.name, input: file, lastModified: date ? new Date(date) : undefined };
      }
    }

    const title = collection?.title?.trim() || titleFromSlug(slug);
    const zipName = `${safeName(title)}.zip`;
    const zip = downloadZip(files());
    return new Response(zip.body, {
      headers: {
        'Content-Type': 'application/zip',
        'Content-Disposition': `attachment; filename="${zipName.replace(/[^\w .()-]+/g, '_')}"; filename*=UTF-8''${encodeURIComponent(zipName)}`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (err) {
    console.error('Collection download error:', err);
    return jsonError(500, errorMessage(err, 'Failed to prepare the download'));
  }
}
