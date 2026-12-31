import { NextRequest } from "next/server";
import { assessContent, type BookToAssess } from "@/lib/ai/assess-content";
import { describeApiError, hasAnthropicKey } from "@/lib/ai/client";
import { limitResponse, reserveAi } from "@/lib/ai/budget";
import { FREE, sanitizeOverride, summarize } from "@/lib/ai/usage";
import { enabledFlags, listFlags } from "@/lib/queries";
import { isAdmin, requireUserApi } from "@/lib/auth";

export const maxDuration = 120;

export async function POST(req: NextRequest) {
  const user = await requireUserApi();
  if (user instanceof Response) return user;
  const body = (await req.json()) as { books?: BookToAssess[]; ai?: unknown; flagKeys?: string[] };
  let flags = await enabledFlags(user.id);
  // Experiments may name flags explicitly so results don't depend on what's switched on.
  if (body.flagKeys?.length) {
    const all = await listFlags(user.id);
    flags = all.filter((f) => body.flagKeys!.includes(f.key));
  }
  if (!flags.length) return Response.json({ assessments: [], flagsEnabled: 0, usage: [], cost: FREE });
  if (!hasAnthropicKey()) {
    return Response.json({ error: "ANTHROPIC_API_KEY is not set. Content checks need it." }, { status: 503 });
  }
  const books = (body.books ?? []).filter((b) => b?.title).slice(0, 12);
  if (!books.length) return Response.json({ error: "No books provided" }, { status: 400 });
  // Model choice is the server's. Only admins may override it, for scripts/eval-scan.mjs.
  const config = isAdmin(user) ? sanitizeOverride(body.ai) : null;
  const budget = await reserveAi(user, "assess");
  if (!budget.ok) return limitResponse(budget.error);
  try {
    const { assessments, usage } = await assessContent(books, flags, config);
    await budget.commit([usage]);
    const list = usage ? [usage] : [];
    return Response.json({ assessments, flagsEnabled: flags.length, usage: list, cost: summarize(list) });
  } catch (err) {
    await budget.release(err);
    return Response.json({ error: describeApiError(err) }, { status: 502 });
  }
}
