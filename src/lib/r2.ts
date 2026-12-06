import "server-only";
import {
  S3Client,
  PutObjectCommand,
  DeleteObjectCommand,
  HeadObjectCommand,
  CopyObjectCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  DeleteObjectsCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { ALLOWED_IMAGE_TYPES } from "@/lib/constants";
import { env } from "@/lib/env";

/**
 * Cloudflare R2 access (S3-compatible API).
 *
 * Required: R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY,
 * R2_BUCKET_NAME and NEXT_PUBLIC_R2_PUBLIC_URL (the public bucket domain,
 * e.g. https://photos.oddframed.com).
 * Optional: R2_ENDPOINT, to point at a local S3-compatible server in tests.
 */
function config() {
  const accountId = env("R2_ACCOUNT_ID");
  const accessKeyId = env("R2_ACCESS_KEY_ID");
  const secretAccessKey = env("R2_SECRET_ACCESS_KEY");
  const bucket = env("R2_BUCKET_NAME");
  const publicUrl = env("NEXT_PUBLIC_R2_PUBLIC_URL");
  if (!accountId || !accessKeyId || !secretAccessKey || !bucket || !publicUrl) {
    throw new Error(
      "Photo storage is not configured. Set R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET_NAME and NEXT_PUBLIC_R2_PUBLIC_URL.",
    );
  }
  return {
    accountId,
    accessKeyId,
    secretAccessKey,
    bucket,
    publicUrl: publicUrl.replace(/\/+$/, ""),
    endpoint: env("R2_ENDPOINT") || `https://${accountId}.r2.cloudflarestorage.com`,
  };
}

let client: S3Client | null = null;

export function getR2Client(): S3Client {
  if (client) return client;
  const { accessKeyId, secretAccessKey, endpoint } = config();
  client = new S3Client({
    region: "auto",
    endpoint,
    credentials: { accessKeyId, secretAccessKey },
    forcePathStyle: Boolean(env("R2_ENDPOINT")),
    // R2 does not support the SDK's default CRC32 checksums on uploads;
    // Cloudflare recommends only sending them when an operation requires it.
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
  });
  return client;
}

/**
 * Saved photos live in photos/<user>/. Direct browser uploads first land in
 * uploads/<user>/ and are only moved to photos/ once the commit step has
 * checked them. Anything left in uploads/ (abandoned or rejected uploads) is
 * removed by an R2 lifecycle rule, so it can't be used as free storage.
 */
export function userPrefix(userId: string): string {
  return `photos/${userId}/`;
}

export function pendingPrefix(userId: string): string {
  return `uploads/${userId}/`;
}

const SAFE_KEY = /^[A-Za-z0-9/_.-]+$/;

/** True only for keys inside this user's saved-photos folder (no path tricks). */
export function isOwnKey(key: unknown, userId: string): key is string {
  return typeof key === "string" && key.startsWith(userPrefix(userId)) && !key.includes("..") && SAFE_KEY.test(key);
}

/** True only for keys inside this user's pending-uploads folder. */
export function isOwnPendingKey(key: unknown, userId: string): key is string {
  return typeof key === "string" && key.startsWith(pendingPrefix(userId)) && !key.includes("..") && SAFE_KEY.test(key);
}

function uniqueName(fileName: string): string {
  const safeName = fileName.replace(/[^a-zA-Z0-9.-]/g, "_").slice(-100) || "photo";
  return `${Date.now()}_${crypto.randomUUID().slice(0, 8)}_${safeName}`;
}

/** A new key in the user's saved-photos folder (server-side uploads). */
export function newObjectKey(userId: string, fileName: string): string {
  return `${userPrefix(userId)}${uniqueName(fileName)}`;
}

/** A new key in the user's pending-uploads folder (direct browser uploads). */
export function newPendingKey(userId: string, fileName: string): string {
  return `${pendingPrefix(userId)}${uniqueName(fileName)}`;
}

/** The small preview that goes with a photo key (pending or final). */
export function thumbKeyFor(key: string): string {
  return `${key}.thumb.jpg`;
}

/** Largest accepted small preview (they're ~800 px JPEGs, usually under 200 KB). */
export const MAX_THUMB_BYTES = 2 * 1024 * 1024;

/** Short-lived download link that saves the file under `fileName`. */
export async function presignDownload(key: string, fileName: string, expiresIn = 300) {
  const safe = fileName.replace(/[^\w .()-]+/g, "_").slice(0, 120) || "photo";
  const command = new GetObjectCommand({
    Bucket: config().bucket,
    Key: key,
    ResponseContentDisposition: `attachment; filename="${safe}"; filename*=UTF-8''${encodeURIComponent(fileName.slice(0, 120))}`,
  });
  return getSignedUrl(getR2Client(), command, { expiresIn });
}

/**
 * Reads a stored file, as a response whose body streams it. Callers must
 * check ownership with isOwnKey() first. Throws if it can't be read.
 */
export async function getObject(key: string): Promise<Response> {
  const command = new GetObjectCommand({ Bucket: config().bucket, Key: key });
  const url = await getSignedUrl(getR2Client(), command, { expiresIn: 300 });
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok || !res.body) throw new Error(`Storage answered ${res.status}`);
  return res;
}

/**
 * The first bytes of a stored file (enough to tell what kind of file it really
 * is), without downloading the rest. Callers check ownership first.
 */
export async function readObjectStart(key: string, length = 256): Promise<Uint8Array> {
  const command = new GetObjectCommand({ Bucket: config().bucket, Key: key });
  const url = await getSignedUrl(getR2Client(), command, { expiresIn: 60 });
  const res = await fetch(url, { headers: { Range: `bytes=0-${length - 1}` }, cache: "no-store" });
  if (!res.ok) throw new Error(`Storage answered ${res.status}`);
  return new Uint8Array(await res.arrayBuffer()).slice(0, length);
}

/** Every key under a prefix (the caller checks the prefix is the user's own). */
export async function listKeys(prefix: string): Promise<string[]> {
  const keys: string[] = [];
  let token: string | undefined;
  do {
    const page = await getR2Client().send(new ListObjectsV2Command({ Bucket: config().bucket, Prefix: prefix, ContinuationToken: token }));
    for (const item of page.Contents ?? []) if (item.Key) keys.push(item.Key);
    token = page.IsTruncated ? page.NextContinuationToken : undefined;
  } while (token);
  return keys;
}

/** Deletes many objects (1000 per request). Callers check ownership first. */
export async function deleteKeys(keys: string[]) {
  for (let i = 0; i < keys.length; i += 1000) {
    const batch = keys.slice(i, i + 1000);
    await getR2Client().send(new DeleteObjectsCommand({ Bucket: config().bucket, Delete: { Objects: batch.map((Key) => ({ Key })), Quiet: true } }));
  }
}

/** Where a pending upload goes once committed. */
export function finalKeyFor(pendingKey: string, userId: string): string {
  return userPrefix(userId) + pendingKey.slice(pendingPrefix(userId).length);
}

/** Server-side copy inside the bucket (no download/upload through us). */
export async function copyObject(fromKey: string, toKey: string) {
  const { bucket } = config();
  await getR2Client().send(new CopyObjectCommand({ Bucket: bucket, Key: toKey, CopySource: `${bucket}/${fromKey}` }));
}

/** Public URL of an object, built on the server (never trusted from the client). */
export function publicUrlFor(key: string): string {
  return `${config().publicUrl}/${key}`;
}

/**
 * The MIME type for an upload, or null if the file type is not allowed.
 * Both the extension and the browser-reported type must agree.
 */
export function allowedMimeType(fileName: string, reportedType?: string | null): string | null {
  const ext = fileName.toLowerCase().split(".").pop() ?? "";
  const match = Object.entries(ALLOWED_IMAGE_TYPES).find(([, exts]) => exts.includes(ext));
  if (!match) return null;
  const [mime] = match;
  if (reportedType && reportedType !== mime && !(mime === "image/jpeg" && reportedType === "image/jpg")) return null;
  return mime;
}

/**
 * Short-lived URL for the browser to PUT one file. The size is not signed:
 * the commit step reads the stored object's real size and rejects or deletes
 * anything over the limits.
 */
export async function generatePresignedUploadUrl(key: string, contentType: string, expiresIn = 600) {
  const { bucket } = config();
  const command = new PutObjectCommand({
    Bucket: bucket,
    Key: key,
    ContentType: contentType,
  });
  const uploadUrl = await getSignedUrl(getR2Client(), command, { expiresIn });
  return { uploadUrl, publicUrl: publicUrlFor(key), key };
}

export async function putObject(key: string, body: Uint8Array, contentType: string) {
  await getR2Client().send(
    new PutObjectCommand({ Bucket: config().bucket, Key: key, Body: body, ContentType: contentType }),
  );
}

/** Size and type of a stored object, or null if it doesn't exist. */
export async function headObject(key: string): Promise<{ size: number; contentType: string | null } | null> {
  try {
    const head = await getR2Client().send(new HeadObjectCommand({ Bucket: config().bucket, Key: key }));
    return { size: Number(head.ContentLength ?? 0), contentType: head.ContentType ?? null };
  } catch (error) {
    const status = (error as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode;
    if (status === 404) return null;
    throw error;
  }
}

/** Deletes an object. Callers must check ownership with isOwnKey() first. */
export async function deleteR2Object(key: string) {
  try {
    await getR2Client().send(new DeleteObjectCommand({ Bucket: config().bucket, Key: key }));
  } catch (error) {
    console.error(`Failed to delete R2 object (${key}):`, error);
  }
}
