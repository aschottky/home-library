import { NextRequest } from "next/server";
import { put, del } from "@vercel/blob";
import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db, dbReady, books, now } from "@/lib/db";
import { requireUserApi } from "@/lib/auth";

/** Upload a cover photo (JPEG base64 from the browser) to Vercel Blob and attach it to the book. */
export async function POST(req: NextRequest, ctx: RouteContext<"/api/books/[id]/cover">) {
  const user = await requireUserApi();
  if (user instanceof Response) return user;
  if (!process.env.BLOB_READ_WRITE_TOKEN) {
    return Response.json({ error: "Image storage is not configured (BLOB_READ_WRITE_TOKEN). Paste an image URL instead." }, { status: 503 });
  }
  const { id } = await ctx.params;
  const bookId = Number(id);
  await dbReady;
  const [book] = await db.select({ id: books.id, coverUrl: books.coverUrl }).from(books).where(and(eq(books.id, bookId), eq(books.userId, user.id)));
  if (!book) return Response.json({ error: "Book not found" }, { status: 404 });

  const body = (await req.json()) as { base64?: string; mediaType?: string };
  if (!body.base64) return Response.json({ error: "No image" }, { status: 400 });
  const bytes = Buffer.from(body.base64, "base64");
  if (bytes.length > 3_000_000) return Response.json({ error: "Image too large" }, { status: 413 });

  const blob = await put(`covers/u${user.id}/b${book.id}-${Date.now()}.jpg`, bytes, {
    access: "public",
    contentType: body.mediaType ?? "image/jpeg",
    addRandomSuffix: false,
  });
  // Drop the previous upload if it lived in our store.
  if (book.coverUrl?.includes(".public.blob.vercel-storage.com/")) {
    try {
      await del(book.coverUrl);
    } catch {}
  }
  await db.update(books).set({ coverUrl: blob.url, updatedAt: now }).where(eq(books.id, book.id));
  revalidatePath("/", "layout");
  return Response.json({ coverUrl: blob.url });
}
