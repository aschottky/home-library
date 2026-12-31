import { createHash } from "node:crypto";
import { del, get, put } from "@vercel/blob";

/**
 * Wall photos show the inside of someone's home, so the browser never gets a storage URL.
 * Pages point at /api/walls/[id]/photo, which checks the wall belongs to the signed-in user and
 * streams the image.
 *
 * Storage: with PRIVATE_BLOB_READ_WRITE_TOKEN set (a private Vercel Blob store), uploads are
 * private and unreadable without the token. Without it they go to the public store under a
 * random, unguessable pathname. Covers stay public in the public store.
 */
const privateToken = () => process.env.PRIVATE_BLOB_READ_WRITE_TOKEN || undefined;

const isPrivateUrl = (url: string) => url.includes(".private.blob.vercel-storage.com/");
export const isBlobUrl = (url: string) => /\.(public|private)\.blob\.vercel-storage\.com\//.test(url);

export function wallPhotoStorageConfigured(): boolean {
  return Boolean(privateToken() || process.env.BLOB_READ_WRITE_TOKEN);
}

export async function storeWallPhoto(userId: number, wallId: number, bytes: Buffer, contentType: string): Promise<string> {
  const token = privateToken();
  const pathname = `walls/u${userId}/w${wallId}.jpg`;
  const blob = token
    ? await put(pathname, bytes, { access: "private", token, contentType, addRandomSuffix: true })
    : // Short CDN lifetime: a deleted public blob is otherwise served from cache for up to a month.
      await put(pathname, bytes, { access: "public", contentType, addRandomSuffix: true, cacheControlMaxAge: 60 });
  return blob.url;
}

/** Best effort: a leftover blob is not worth failing the user's action over. */
export async function deleteWallPhoto(url: string | null | undefined) {
  if (!url || !isBlobUrl(url)) return;
  try {
    await del(url, isPrivateUrl(url) ? { token: privateToken() } : undefined);
  } catch (err) {
    console.error("deleting wall photo failed", err);
  }
}

export async function readWallPhoto(url: string, ifNoneMatch?: string) {
  return isPrivateUrl(url)
    ? get(url, { access: "private", token: privateToken(), ifNoneMatch })
    : get(url, { access: "public", ifNoneMatch });
}

/**
 * The <img src> for a wall's photo: the authenticated route, with a short hash of the stored URL
 * so a new photo is not shown from the browser cache. The hash does not reveal the URL.
 */
export function wallPhotoSrc(wall: { id: number; photoUrl: string | null }): string | null {
  if (!wall.photoUrl) return null;
  const v = createHash("sha256").update(wall.photoUrl).digest("base64url").slice(0, 12);
  return `/api/walls/${wall.id}/photo?v=${v}`;
}
