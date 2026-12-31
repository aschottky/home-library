import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import path from "node:path";
import * as schema from "./schema";

/**
 * Postgres via postgres.js. Works with Neon (use the pooled connection string on
 * Vercel) and with a local Postgres for development. DATABASE_URL is required.
 *
 * Migrations: `npm run build` runs `drizzle-kit migrate` before `next build`, so a
 * Vercel deploy migrates the Neon database. In development they also run on first use.
 */
function open() {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error("DATABASE_URL is not set. Point it at a Neon (or local) Postgres database, see .env.example.");
  }
  const client = postgres(url, { prepare: false, max: process.env.NODE_ENV === "production" ? 1 : 5 });
  const db = drizzle(client, { schema });
  const ready =
    process.env.NODE_ENV === "production"
      ? Promise.resolve()
      : migrate(db, { migrationsFolder: path.join(process.cwd(), "drizzle") });
  return { db, ready };
}

const globalForDb = globalThis as unknown as { __libraryDb?: ReturnType<typeof open> };
const conn = globalForDb.__libraryDb ?? open();
if (process.env.NODE_ENV !== "production") globalForDb.__libraryDb = conn;

export const db = conn.db;
/** Resolves once development migrations have run. Awaited by queries and actions. */
export const dbReady = conn.ready;

export * from "./schema";
