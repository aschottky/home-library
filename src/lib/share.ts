import { and, eq } from "drizzle-orm";
import { db, dbReady, shareLinks, users } from "./db";
import { isShareToken } from "./share-token";

/**
 * The owner behind an active share link, or null. Unknown, malformed and switched-off tokens all
 * return null, so callers answer 404 the same way and nothing hints whether a token ever existed.
 * Used by the proxy (for a real 404 status) and by the public page.
 */
export async function findActiveShare(token: string | null | undefined): Promise<{ ownerId: number; ownerName: string } | null> {
  if (!isShareToken(token)) return null;
  await dbReady;
  const [row] = await db
    .select({ ownerId: shareLinks.userId, ownerName: users.name })
    .from(shareLinks)
    .innerJoin(users, eq(shareLinks.userId, users.id))
    .where(and(eq(shareLinks.token, token), eq(shareLinks.enabled, true)));
  return row ?? null;
}

/**
 * The heading for a shared library: the owner's first name when they set a display name, never
 * their email (an email-like name counts as no name).
 */
export function sharedHeading(name: string | null | undefined): string {
  const first = (name ?? "").trim().split(/\s+/)[0] ?? "";
  if (!first || first.includes("@")) return "A shared library";
  return `${first}'s library`;
}

/** The signed-in user's own link for the share controls: null until they first switch sharing on. */
export async function getOwnShareLink(userId: number): Promise<{ token: string; enabled: boolean } | null> {
  await dbReady;
  const [row] = await db.select({ token: shareLinks.token, enabled: shareLinks.enabled }).from(shareLinks).where(eq(shareLinks.userId, userId));
  return row ?? null;
}

/** Absolute address of this deployment, for link previews: a preview deploy points at itself. */
export function siteOrigin(): string {
  const host = process.env.VERCEL_ENV === "production" ? process.env.VERCEL_PROJECT_PRODUCTION_URL : process.env.VERCEL_URL;
  return host ? `https://${host}` : "http://localhost:3000";
}
