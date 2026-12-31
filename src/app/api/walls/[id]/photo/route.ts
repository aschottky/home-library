import { NextRequest } from "next/server";
import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db, dbReady, libraries, walls, type User } from "@/lib/db";
import { requireUserApi } from "@/lib/auth";
import { deleteWallPhoto, isBlobUrl, readWallPhoto, storeWallPhoto, wallPhotoStorageConfigured } from "@/lib/wall-photo";

async function ownWall(user: User, id: string) {
  const wallId = Number(id);
  if (!Number.isInteger(wallId)) return null;
  await dbReady;
  const [wall] = await db
    .select({ id: walls.id, photoUrl: walls.photoUrl })
    .from(walls)
    .innerJoin(libraries, eq(walls.libraryId, libraries.id))
    .where(and(eq(walls.id, wallId), eq(libraries.ownerId, user.id)));
  return wall ?? null;
}

/** The wall's photo, for its owner only. The storage URL never reaches the browser. */
export async function GET(req: NextRequest, ctx: RouteContext<"/api/walls/[id]/photo">) {
  const user = await requireUserApi();
  if (user instanceof Response) return user;
  const wall = await ownWall(user, (await ctx.params).id);
  if (!wall?.photoUrl || !isBlobUrl(wall.photoUrl)) return new Response("Not found", { status: 404 });

  const cache = { "Cache-Control": "private, no-cache", Vary: "Cookie" };
  const result = await readWallPhoto(wall.photoUrl, req.headers.get("if-none-match") ?? undefined);
  if (!result) return new Response("Not found", { status: 404 });
  if (result.statusCode === 304) return new Response(null, { status: 304, headers: { ETag: result.blob.etag, ...cache } });
  return new Response(result.stream, {
    headers: {
      "Content-Type": result.blob.contentType,
      "X-Content-Type-Options": "nosniff",
      ETag: result.blob.etag,
      ...cache,
    },
  });
}

/** Upload a photo of the wall (JPEG base64 from the browser) and attach it to the wall. */
export async function POST(req: NextRequest, ctx: RouteContext<"/api/walls/[id]/photo">) {
  const user = await requireUserApi();
  if (user instanceof Response) return user;
  if (!wallPhotoStorageConfigured()) {
    return Response.json({ error: "Image storage is not configured (BLOB_READ_WRITE_TOKEN)." }, { status: 503 });
  }
  const wall = await ownWall(user, (await ctx.params).id);
  if (!wall) return Response.json({ error: "Wall not found" }, { status: 404 });

  const body = (await req.json()) as { base64?: string; mediaType?: string };
  if (!body.base64) return Response.json({ error: "No image" }, { status: 400 });
  const bytes = Buffer.from(body.base64, "base64");
  if (bytes.length > 3_000_000) return Response.json({ error: "Image too large" }, { status: 413 });
  const contentType = ["image/jpeg", "image/png", "image/webp"].includes(body.mediaType ?? "") ? body.mediaType! : "image/jpeg";

  const url = await storeWallPhoto(user.id, wall.id, bytes, contentType);
  await db.update(walls).set({ photoUrl: url }).where(eq(walls.id, wall.id));
  await deleteWallPhoto(wall.photoUrl);
  revalidatePath("/", "layout");
  return Response.json({ ok: true });
}
