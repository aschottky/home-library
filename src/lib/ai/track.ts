import { and, eq, gte, sql } from "drizzle-orm";
import { db, dbReady, aiUsage } from "@/lib/db";

export async function spendSummary(userId: number) {
  await dbReady;
  const mine = eq(aiUsage.userId, userId);
  // Windows are computed in SQL so this stays prerender-safe (no Date.now() during render).
  const since = (days: number) => and(mine, gte(aiUsage.createdAt, sql`now() - make_interval(days => ${days})`));
  const agg = (where: ReturnType<typeof and>) =>
    db
      .select({
        calls: sql<number>`count(*)::int`,
        usd: sql<number>`coalesce(sum(${aiUsage.costUsd}),0)::float`,
      })
      .from(aiUsage)
      .where(where);
  const [today, month, all] = await Promise.all([agg(since(1)), agg(since(30)), agg(mine)]);
  const byFeature = await db
    .select({
      feature: aiUsage.feature,
      model: aiUsage.model,
      calls: sql<number>`count(*)::int`,
      usd: sql<number>`coalesce(sum(${aiUsage.costUsd}),0)::float`,
      avgUsd: sql<number>`coalesce(avg(${aiUsage.costUsd}),0)::float`,
    })
    .from(aiUsage)
    .where(mine)
    .groupBy(aiUsage.feature, aiUsage.model)
    .orderBy(sql`sum(${aiUsage.costUsd}) desc`);
  return { today: today[0], month: month[0], all: all[0], byFeature };
}
