import Anthropic from "@anthropic-ai/sdk";
import { eq, sql } from "drizzle-orm";
import { aiUsage, db, dbReady, type User } from "@/lib/db";
import { isAdmin } from "@/lib/auth";
import type { AiUsage, Feature } from "./usage";

/**
 * Spend limits for Claude calls, checked against the ai_usage table before every call.
 *
 * Defaults sit well above real household use (busiest day so far: 95 calls, $0.47; busiest
 * 30 days: $1.20) and can be changed with env vars. Admins (ADMIN_EMAILS) skip the per-user
 * limits; the site-wide daily limit applies to everyone, so many accounts cannot add up to
 * an open-ended bill.
 */
function envNumber(name: string, fallback: number): number {
  const v = Number(process.env[name]);
  return Number.isFinite(v) && v >= 0 && process.env[name] !== "" ? v : fallback;
}

export function aiLimits() {
  return {
    userDailyUsd: envNumber("AI_USER_DAILY_USD", 2),
    userMonthlyUsd: envNumber("AI_USER_MONTHLY_USD", 10),
    userDailyCalls: envNumber("AI_USER_DAILY_CALLS", 300),
    globalDailyUsd: envNumber("AI_GLOBAL_DAILY_USD", 10),
    /** Requests one user may have running at the same moment. */
    maxInFlight: envNumber("AI_MAX_IN_FLIGHT", 4),
  };
}

/** Held against the limits while a call runs. Sonnet 5.5 at low effort has cost at most $0.02 per call so far. */
const ESTIMATE_PER_CALL_USD = 0.03;
/** A reservation is a placeholder ai_usage row with this duration until the real usage replaces it. */
const PENDING_MS = -1;
/** Serializes the check-and-reserve step so parallel requests cannot all pass the same check. */
const LOCK_KEY = 7_311_204;

export type Reservation =
  | {
      ok: true;
      /** Replace the placeholder with the real usage rows. Never throws. */
      commit: (rows: (AiUsage | null | undefined)[]) => Promise<void>;
      /**
       * After a failed call. A request the API rejected was not billed, so its placeholder goes.
       * Any other failure (a refusal, unparseable output, a timeout) may have been billed, so the
       * estimate stays on the books. Never throws.
       */
      release: (err?: unknown) => Promise<void>;
    }
  | { ok: false; error: string };

const usd = (n: number) => `$${n.toFixed(2)}`;

/**
 * Check the limits and, if there is room, reserve an estimated cost for `calls` Claude calls.
 * Fails closed: a database error rejects instead of letting the call through.
 */
export async function reserveAi(user: Pick<User, "id" | "email">, feature: Feature, calls = 1): Promise<Reservation> {
  await dbReady;
  const limits = aiLimits();
  const admin = isAdmin(user);
  const estimate = ESTIMATE_PER_CALL_USD * Math.max(1, calls);

  const result = await db.transaction(async (tx): Promise<{ error: string } | { id: number }> => {
    await tx.execute(sql`select pg_advisory_xact_lock(${sql.raw(String(LOCK_KEY))})`);
    const [s] = await tx
      .select({
        userDayUsd: sql<number>`coalesce(sum(${aiUsage.costUsd}) filter (where ${aiUsage.userId} = ${user.id} and ${aiUsage.createdAt} > now() - interval '1 day'), 0)::float`,
        userMonthUsd: sql<number>`coalesce(sum(${aiUsage.costUsd}) filter (where ${aiUsage.userId} = ${user.id}), 0)::float`,
        userDayCalls: sql<number>`(count(*) filter (where ${aiUsage.userId} = ${user.id} and ${aiUsage.createdAt} > now() - interval '1 day'))::int`,
        userInFlight: sql<number>`(count(*) filter (where ${aiUsage.userId} = ${user.id} and ${aiUsage.durationMs} = ${PENDING_MS} and ${aiUsage.createdAt} > now() - interval '5 minutes'))::int`,
        globalDayUsd: sql<number>`coalesce(sum(${aiUsage.costUsd}) filter (where ${aiUsage.createdAt} > now() - interval '1 day'), 0)::float`,
      })
      .from(aiUsage)
      .where(sql`${aiUsage.createdAt} > now() - interval '30 days'`);

    if (s.globalDayUsd + estimate > limits.globalDailyUsd) {
      return { error: "AI features are paused for today: the site-wide daily limit was reached. Try again tomorrow." };
    }
    if (!admin) {
      if (s.userInFlight >= limits.maxInFlight) return { error: "Too many AI requests at once. Wait for the current ones to finish." };
      if (s.userDayCalls + calls > limits.userDailyCalls) return { error: `You've reached the limit of ${limits.userDailyCalls} AI calls in 24 hours. Try again later.` };
      if (s.userDayUsd + estimate > limits.userDailyUsd) return { error: `You've reached the AI limit of ${usd(limits.userDailyUsd)} in 24 hours. Try again later.` };
      if (s.userMonthUsd + estimate > limits.userMonthlyUsd) return { error: `You've reached the AI limit of ${usd(limits.userMonthlyUsd)} in 30 days.` };
    }

    const [row] = await tx
      .insert(aiUsage)
      .values({
        userId: user.id,
        feature,
        model: "pending",
        effort: null,
        inputTokens: 0,
        outputTokens: 0,
        costUsd: estimate,
        durationMs: PENDING_MS,
        items: Math.max(1, calls),
      })
      .returning({ id: aiUsage.id });
    return { id: row.id };
  });

  if ("error" in result) return { ok: false, error: result.error };
  const id = result.id;

  return {
    ok: true,
    async commit(rows) {
      const list = rows.filter((r): r is AiUsage => Boolean(r));
      try {
        await db.transaction(async (tx) => {
          await tx.delete(aiUsage).where(eq(aiUsage.id, id));
          if (list.length) await tx.insert(aiUsage).values(list.map((r) => ({ ...r, userId: user.id })));
        });
      } catch (err) {
        // The placeholder stays and keeps counting its estimate: errs on the side of less spend.
        console.error("usage logging failed", err);
      }
    },
    async release(err) {
      try {
        if (err instanceof Anthropic.APIError && err.status !== undefined) await db.delete(aiUsage).where(eq(aiUsage.id, id));
        else await db.update(aiUsage).set({ model: "failed", durationMs: 0 }).where(eq(aiUsage.id, id));
      } catch (e) {
        console.error("releasing AI reservation failed", e);
      }
    },
  };
}

/** For route handlers: the JSON error to send when the limits say no. */
export function limitResponse(error: string): Response {
  return Response.json({ error, limited: true }, { status: 429 });
}
