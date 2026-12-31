import { NextRequest } from "next/server";
import { readIsbnFromImage } from "@/lib/ai/read-isbn";
import { describeApiError, hasAnthropicKey, type ImageInput } from "@/lib/ai/client";
import { limitResponse, reserveAi } from "@/lib/ai/budget";
import { summarize } from "@/lib/ai/usage";
import { requireUserApi } from "@/lib/auth";
import { lookupIsbn, searchByTitleAuthor, type BookMetadata } from "@/lib/books/metadata";

export const maxDuration = 60;

/** Reads a printed ISBN (and title) off a camera frame, then looks it up. For books whose barcode is a UPC. */
export async function POST(req: NextRequest) {
  const user = await requireUserApi();
  if (user instanceof Response) return user;
  if (!hasAnthropicKey()) return Response.json({ error: "ANTHROPIC_API_KEY is not set." }, { status: 503 });
  const body = (await req.json()) as { image?: ImageInput };
  if (!body.image?.base64) return Response.json({ error: "No image provided" }, { status: 400 });
  const budget = await reserveAi(user, "identify");
  if (!budget.ok) return limitResponse(budget.error);
  let read: Awaited<ReturnType<typeof readIsbnFromImage>>;
  try {
    read = await readIsbnFromImage(body.image);
  } catch (err) {
    await budget.release(err);
    return Response.json({ error: describeApiError(err) }, { status: 502 });
  }
  await budget.commit([read.usage]);
  try {
    let metadata: BookMetadata | null = null;
    for (const isbn of read.isbns) {
      metadata = await lookupIsbn(isbn);
      if (metadata) break;
    }
    if (!metadata && read.title) metadata = await searchByTitleAuthor(read.title, read.authors[0] ?? null);
    return Response.json({ isbns: read.isbns, title: read.title, authors: read.authors, metadata, usage: [read.usage], cost: summarize([read.usage]) });
  } catch (err) {
    return Response.json({ error: describeApiError(err) }, { status: 502 });
  }
}
