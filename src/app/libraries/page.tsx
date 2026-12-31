import Link from "next/link";
import { Suspense } from "react";
import { createLibrary, deleteLibrary, switchLibrary, updateLibrary } from "@/lib/actions";
import { getCurrentLibrary, listLibraries, requireUser } from "@/lib/auth";
import { db, dbReady, books } from "@/lib/db";
import { listSharedWithMe } from "@/lib/members";
import { sharedHeading } from "@/lib/share";
import { eq, sql } from "drizzle-orm";

export default function LibrariesPage() {
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">Your libraries</h1>
      <p className="text-sm text-muted">Each library has its own walls, shelves and books. Switch to work in a different one.</p>
      <Suspense fallback={<div className="card text-sm text-muted">Loading…</div>}>
        <LibraryList />
      </Suspense>
      <Suspense fallback={null}>
        <SharedWithMe />
      </Suspense>
      <form action={createLibrary} className="card space-y-2">
        <h2 className="font-medium">New library</h2>
        <label>
          <span className="label">Name</span>
          <input name="name" required placeholder="e.g. Cabin" className="input" />
        </label>
        <label>
          <span className="label">Notes</span>
          <input name="description" className="input" />
        </label>
        <button className="btn btn-primary w-full">Create and switch</button>
      </form>
    </div>
  );
}

async function SharedWithMe() {
  const user = await requireUser();
  const owners = await listSharedWithMe(user.id);
  if (!owners.length) return null;
  return (
    <section className="space-y-2">
      <h2 className="font-medium">Shared with you</h2>
      <ul className="space-y-2">
        {owners.map((o) => (
          <li key={o.id}>
            <Link href={`/shared/${o.id}`} className="card block hover:border-accent">
              <span className="font-medium">{sharedHeading(o.name)}</span>
              <span className="block text-xs text-muted">Browse the books and mark the ones you have read</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

async function LibraryList() {
  const user = await requireUser();
  const [current, mine] = await Promise.all([getCurrentLibrary(user), listLibraries(user.id)]);
  await dbReady;
  const counts = await db
    .select({ libraryId: books.libraryId, n: sql<number>`count(*)::int` })
    .from(books)
    .where(eq(books.userId, user.id))
    .groupBy(books.libraryId);
  const countMap = new Map(counts.map((c) => [c.libraryId, c.n]));
  return (
    <ul className="space-y-2">
      {mine.map((l) => (
        <li key={l.id} className={`card ${l.id === current.id ? "border-accent" : ""}`}>
          <details>
            <summary className="flex cursor-pointer items-center justify-between gap-2">
              <span>
                <span className="font-medium">{l.name}</span>
                {l.id === current.id && <span className="badge ml-2 border-accent text-accent">current</span>}
                <span className="block text-xs text-muted">
                  {countMap.get(l.id) ?? 0} books{l.description ? ` · ${l.description}` : ""}
                </span>
              </span>
              {l.id !== current.id && (
                <form action={switchLibrary.bind(null, l.id)}>
                  <button className="btn">Switch</button>
                </form>
              )}
            </summary>
            <form action={updateLibrary.bind(null, l.id)} className="mt-3 space-y-2">
              <input name="name" defaultValue={l.name} className="input" required />
              <input name="description" defaultValue={l.description ?? ""} className="input" placeholder="Notes" />
              <div className="flex gap-2">
                <button className="btn flex-1">Save</button>
                {mine.length > 1 && (
                  <button className="btn btn-danger" formAction={deleteLibrary.bind(null, l.id)}>
                    Delete with its books
                  </button>
                )}
              </div>
            </form>
          </details>
        </li>
      ))}
    </ul>
  );
}
