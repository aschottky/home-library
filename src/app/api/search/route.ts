import { NextRequest } from "next/server";
import { searchByTitleAuthor } from "@/lib/books/metadata";
import { FREE } from "@/lib/ai/usage";
import { requireUserApi } from "@/lib/auth";

export async function GET(req: NextRequest) {
  const user = await requireUserApi();
  if (user instanceof Response) return user;
  const title = req.nextUrl.searchParams.get("title")?.trim();
  const author = req.nextUrl.searchParams.get("author")?.trim() || null;
  if (!title) return Response.json({ error: "title is required" }, { status: 400 });
  const meta = await searchByTitleAuthor(title, author);
  if (!meta) return Response.json({ error: "No match found" }, { status: 404 });
  return Response.json({ ...meta, usage: [], cost: FREE });
}
