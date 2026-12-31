import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { and, asc, eq, gt, sql } from "drizzle-orm";
import { db, dbReady, libraries, sessions, users, type Library, type User } from "./db";

const scrypt = promisify(scryptCb);
export const SESSION_COOKIE = "lib_session";
export const LIBRARY_COOKIE = "lib_current";
const SESSION_DAYS = 30;

// ---------- Passwords ----------

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16).toString("hex");
  const key = (await scrypt(password, salt, 64)) as Buffer;
  return `scrypt:${salt}:${key.toString("hex")}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [algo, salt, hash] = stored.split(":");
  if (algo !== "scrypt" || !salt || !hash) return false;
  const key = (await scrypt(password, salt, 64)) as Buffer;
  const expected = Buffer.from(hash, "hex");
  return key.length === expected.length && timingSafeEqual(key, expected);
}

// ---------- Sessions ----------

export async function createSession(userId: number) {
  await dbReady;
  const id = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 86_400_000);
  await db.insert(sessions).values({ id, userId, expiresAt });
  const jar = await cookies();
  jar.set(SESSION_COOKIE, id, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", expires: expiresAt, path: "/" });
}

export async function destroySession() {
  const jar = await cookies();
  const id = jar.get(SESSION_COOKIE)?.value;
  if (id) {
    await dbReady;
    await db.delete(sessions).where(eq(sessions.id, id));
  }
  jar.delete(SESSION_COOKIE);
  jar.delete(LIBRARY_COOKIE);
}

/** The signed-in user for this request, or null. Cached per request. */
export const getUser = cache(async (): Promise<User | null> => {
  const jar = await cookies();
  const id = jar.get(SESSION_COOKIE)?.value;
  if (!id) return null;
  await dbReady;
  const rows = await db
    .select({ user: users })
    .from(sessions)
    .innerJoin(users, eq(sessions.userId, users.id))
    .where(and(eq(sessions.id, id), gt(sessions.expiresAt, sql`now()`))); // SQL time: safe during prerender
  return rows[0]?.user ?? null;
});

/** For pages: redirect to login when signed out. */
export async function requireUser(): Promise<User> {
  const user = await getUser();
  if (!user) {
    // A cookie for a session that no longer exists would bounce between "/" and "/login" forever:
    // the proxy lets /login?expired through and clears the cookie.
    const jar = await cookies();
    redirect(jar.get(SESSION_COOKIE)?.value ? "/login?expired=1" : "/login");
  }
  return user;
}

/** For route handlers: a 401 response when signed out. */
export async function requireUserApi(): Promise<User | Response> {
  const user = await getUser();
  return user ?? Response.json({ error: "Sign in required" }, { status: 401 });
}

/**
 * Admins are listed by email in ADMIN_EMAILS (comma separated). Only admins may pick the AI model
 * per request (scripts/eval-scan.mjs) and they skip the per-user AI limits. Unset means nobody is.
 */
export function isAdmin(user: Pick<User, "email">): boolean {
  const list = (process.env.ADMIN_EMAILS ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  return list.includes(user.email.toLowerCase());
}

// ---------- Signup gate ----------

/** Signup needs SIGNUP_INVITE_CODE. Unset means signup is closed. */
export function signupOpen(): boolean {
  return Boolean(process.env.SIGNUP_INVITE_CODE?.trim());
}

export function inviteCodeMatches(given: string | null | undefined): boolean {
  const code = process.env.SIGNUP_INVITE_CODE?.trim();
  if (!code || !given) return false;
  // Hash both so the comparison takes the same time whatever the input length.
  const digest = (s: string) => createHash("sha256").update(s.trim()).digest();
  return timingSafeEqual(digest(given), digest(code));
}

// ---------- Libraries ----------

export async function listLibraries(userId: number): Promise<Library[]> {
  await dbReady;
  return db.select().from(libraries).where(eq(libraries.ownerId, userId)).orderBy(asc(libraries.sortOrder), asc(libraries.id));
}

/** The library the user is currently working in: the cookie's choice if it's theirs, else their first. */
export const getCurrentLibrary = cache(async (user: User): Promise<Library> => {
  const jar = await cookies();
  const wanted = Number(jar.get(LIBRARY_COOKIE)?.value);
  const mine = await listLibraries(user.id);
  const chosen = mine.find((l) => l.id === wanted) ?? mine[0];
  if (chosen) return chosen;
  const [created] = await db.insert(libraries).values({ ownerId: user.id, name: "My library" }).returning();
  return created;
});

export async function requireLibrary(): Promise<{ user: User; library: Library }> {
  const user = await requireUser();
  const library = await getCurrentLibrary(user);
  return { user, library };
}
