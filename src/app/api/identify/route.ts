import { NextRequest } from "next/server";
import { identifyBooks } from "@/lib/ai/identify-books";
import { describeApiError, hasAnthropicKey, type ImageInput } from "@/lib/ai/client";
import { limitResponse, reserveAi } from "@/lib/ai/budget";
import { sanitizeOverride, summarize } from "@/lib/ai/usage";
import { isAdmin, requireUserApi } from "@/lib/auth";

export const maxDuration = 120;

export async function POST(req: NextRequest) {
  const user = await requireUserApi();
  if (user instanceof Response) return user;
  if (!hasAnthropicKey()) {
    return Response.json({ error: "ANTHROPIC_API_KEY is not set. Add it to .env.local to enable photo identification." }, { status: 503 });
  }
  const body = (await req.json()) as { images?: ImageInput[]; ai?: unknown; verbose?: boolean; enrich?: boolean };
  const images = (body.images ?? []).filter((i) => i?.base64 && i?.mediaType).slice(0, 6);
  if (!images.length) return Response.json({ error: "No images provided" }, { status: 400 });
  // Model choice is the server's. Only admins may override it, for scripts/eval-scan.mjs.
  const config = isAdmin(user) ? sanitizeOverride(body.ai) : null;
  const budget = await reserveAi(user, "identify", images.length);
  if (!budget.ok) return limitResponse(budget.error);
  try {
    const result = await identifyBooks(images, { config, verbose: body.verbose, enrich: body.enrich });
    await budget.commit(result.usage);
    return Response.json({ ...result, cost: summarize(result.usage) });
  } catch (err) {
    await budget.release(err);
    return Response.json({ error: describeApiError(err) }, { status: 502 });
  }
}
