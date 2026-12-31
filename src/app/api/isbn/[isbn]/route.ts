import { NextRequest } from "next/server";
import { lookupIsbn, normalizeIsbn } from "@/lib/books/metadata";
import { FREE } from "@/lib/ai/usage";
import { requireUserApi } from "@/lib/auth";

export async function GET(_req: NextRequest, ctx: RouteContext<"/api/isbn/[isbn]">) {
  const user = await requireUserApi();
  if (user instanceof Response) return user;
  const { isbn } = await ctx.params;
  const clean = normalizeIsbn(isbn);
  if (!clean) return Response.json({ error: "Not a valid ISBN" }, { status: 400 });
  const meta = await lookupIsbn(clean);
  if (!meta) return Response.json({ error: `No record found for ISBN ${clean}`, isbn: clean }, { status: 404 });
  return Response.json({ ...meta, usage: [], cost: FREE });
}
