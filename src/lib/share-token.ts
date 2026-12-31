import { randomBytes } from "node:crypto";

/**
 * Share-link tokens: 18 bytes (144 bits) from the OS CSPRNG, base64url encoded, so 24 URL-safe
 * characters with no padding. Kept free of database imports so the proxy and tests can use it.
 */
const TOKEN_BYTES = 18;
const TOKEN_RE = /^[A-Za-z0-9_-]{24}$/;

export function newShareToken(): string {
  return randomBytes(TOKEN_BYTES).toString("base64url");
}

/** Cheap shape check before touching the database: anything else is a 404. */
export function isShareToken(s: string | null | undefined): s is string {
  return typeof s === "string" && TOKEN_RE.test(s);
}
