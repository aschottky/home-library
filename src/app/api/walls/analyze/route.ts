import { NextRequest } from "next/server";
import { analyzeWall } from "@/lib/ai/analyze-wall";
import { describeApiError, hasAnthropicKey, type ImageInput } from "@/lib/ai/client";
import { limitResponse, reserveAi } from "@/lib/ai/budget";
import { sanitizeOverride, summarize } from "@/lib/ai/usage";
import { isAdmin, requireUserApi } from "@/lib/auth";

export const maxDuration = 120;

export async function POST(req: NextRequest) {
  const user = await requireUserApi();
  if (user instanceof Response) return user;
  if (!hasAnthropicKey()) {
    return Response.json({ error: "ANTHROPIC_API_KEY is not set. Add it to .env.local to enable wall scanning." }, { status: 503 });
  }
  const body = (await req.json()) as { image?: ImageInput; knownWidthMm?: number | null; ai?: unknown };
  if (!body.image?.base64) return Response.json({ error: "No image provided" }, { status: 400 });
  // Model choice is the server's. Only admins may override it, for scripts/eval-scan.mjs.
  const config = isAdmin(user) ? sanitizeOverride(body.ai) : null;
  const budget = await reserveAi(user, "wall");
  if (!budget.ok) return limitResponse(budget.error);
  try {
    const { analysis, usage } = await analyzeWall(body.image, body.knownWidthMm ?? null, config);
    await budget.commit([usage]);
    return Response.json({ ...analysis, usage: [usage], cost: summarize([usage]) });
  } catch (err) {
    await budget.release(err);
    return Response.json({ error: describeApiError(err) }, { status: 502 });
  }
}
