#!/usr/bin/env node
/**
 * Move wall photos uploaded before Nov 2026 off their guessable public paths
 * (walls/u{user}/w{wall}-{timestamp}.jpg). Each photo is copied to a new pathname with a random
 * suffix, or into the private store when PRIVATE_BLOB_READ_WRITE_TOKEN is set; the wall row is
 * updated, then the old blob is deleted.
 *
 *   node --env-file=.env.local scripts/migrate-wall-photos.mjs           # dry run: lists what would move
 *   node --env-file=.env.local scripts/migrate-wall-photos.mjs --apply   # does it
 *
 * Needs DATABASE_URL and BLOB_READ_WRITE_TOKEN (plus PRIVATE_BLOB_READ_WRITE_TOKEN for the
 * private store). Deleted public blobs can stay in Vercel's CDN cache for a while after deletion.
 */
import postgres from "postgres";
import { del, put } from "@vercel/blob";

const apply = process.argv.includes("--apply");
const privateToken = process.env.PRIVATE_BLOB_READ_WRITE_TOKEN || undefined;
if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not set");
if (!process.env.BLOB_READ_WRITE_TOKEN && !privateToken) throw new Error("BLOB_READ_WRITE_TOKEN is not set");

const sql = postgres(process.env.DATABASE_URL, { prepare: false, max: 1 });
const rows = await sql`
  select w.id, w.photo_url, l.owner_id
  from walls w join libraries l on l.id = w.library_id
  where w.photo_url like '%.public.blob.vercel-storage.com/%'
  order by w.id`;

const guessable = (url) => /\/w\d+-\d{13}\.jpg$/.test(new URL(url).pathname);
const todo = rows.filter((r) => privateToken || guessable(r.photo_url));
console.log(`${rows.length} public wall photo(s), ${todo.length} to move ${privateToken ? "into the private store" : "to random pathnames"}.`);

for (const r of todo) {
  console.log(`wall ${r.id}: ${new URL(r.photo_url).pathname}`);
  if (!apply) continue;
  const res = await fetch(r.photo_url);
  if (!res.ok) {
    console.log(`  skipped: fetch returned ${res.status}`);
    continue;
  }
  const bytes = Buffer.from(await res.arrayBuffer());
  const contentType = res.headers.get("content-type") ?? "image/jpeg";
  const pathname = `walls/u${r.owner_id}/w${r.id}.jpg`;
  const blob = privateToken
    ? await put(pathname, bytes, { access: "private", token: privateToken, contentType, addRandomSuffix: true })
    : await put(pathname, bytes, { access: "public", contentType, addRandomSuffix: true, cacheControlMaxAge: 60 });
  await sql`update walls set photo_url = ${blob.url} where id = ${r.id} and photo_url = ${r.photo_url}`;
  await del(r.photo_url);
  console.log(`  moved (${bytes.length} bytes)`);
}
if (!apply && todo.length) console.log("Dry run. Re-run with --apply to move them.");
await sql.end();
