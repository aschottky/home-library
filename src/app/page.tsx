import Link from "next/link";
import { Suspense } from "react";
import { libraryStats, listBooks, readBookIds } from "@/lib/queries";
import { requireLibrary } from "@/lib/auth";
import { fmtFtIn } from "@/lib/units";
import LibraryBookList, { type LibraryRow } from "@/components/LibraryBookList";

export default function HomePage(props: PageProps<"/">) {
  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-2">
        <h1 className="text-2xl font-semibold">Library</h1>
        <div className="flex flex-wrap justify-end gap-2">
          <Link href="/settings#share" className="btn" title="Share a read-only list of your books">
            Share
          </Link>
          <Link href="/scan?mode=manual" className="btn">
            + Add by hand
          </Link>
          <Link href="/scan" className="btn btn-primary">
            + Scan books
          </Link>
        </div>
      </header>
      <Suspense fallback={<div className="card text-sm text-muted">Loading…</div>}>
        <Stats />
      </Suspense>
      <Suspense fallback={<div className="card text-sm text-muted">Loading books…</div>}>
        <BookList searchParams={props.searchParams} />
      </Suspense>
    </div>
  );
}

async function Stats() {
  const { user, library } = await requireLibrary();
  const s = await libraryStats(user.id, library.id);
  return (
    <div className="grid grid-cols-2 gap-2 text-center">
      <div className="card py-3">
        <div className="text-2xl font-semibold">{s.total}</div>
        <div className="text-xs text-muted">books</div>
      </div>
      <div className="card py-3">
        <div className="text-2xl font-semibold">{s.unshelved}</div>
        <div className="text-xs text-muted">unshelved</div>
      </div>
      <Link href="/wishlist" className="card py-3 hover:border-accent">
        <div className="text-2xl font-semibold">{s.wishlist}</div>
        <div className="text-xs text-muted">wishlist</div>
      </Link>
      <Link href="/walls" className="card py-3 hover:border-accent">
        <div className="text-2xl font-semibold">{fmtFtIn(s.shelfWidthMm)}</div>
        <div className="text-xs text-muted">
          shelf · {s.walls} wall{s.walls === 1 ? "" : "s"}
        </div>
        {s.shelfWidthMm > 0 && (
          <div className="mt-1 text-[11px] leading-tight text-muted/80">
            ≈ {s.capacityBooks.toLocaleString()} books fit
            <br />
            {s.spareBooks >= 0 ? `≈ ${s.spareBooks.toLocaleString()} spaces left` : `≈ ${(-s.spareBooks).toLocaleString()} books short of space`}
          </div>
        )}
      </Link>
    </div>
  );
}

async function BookList({ searchParams }: { searchParams: PageProps<"/">["searchParams"] }) {
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q : "";
  const { user, library } = await requireLibrary();
  // Load the whole library once; the search box filters it in the browser as you type.
  const [all, read] = await Promise.all([listBooks(library.id), readBookIds(user.id)]);
  const rows: LibraryRow[] = all.map(({ book: b, shelfLabel, wallName }) => ({
    id: b.id,
    title: b.title,
    subtitle: b.subtitle,
    authors: b.authors,
    illustrator: b.illustrator,
    isbn13: b.isbn13,
    isbn10: b.isbn10,
    genre: b.genre,
    category: b.category,
    coverUrl: b.coverUrl,
    status: b.status,
    contentFlags: b.contentFlags,
    shelfLabel,
    wallName,
    read: read.has(b.id),
  }));
  return <LibraryBookList rows={rows} libraryName={library.name} initialQuery={q} />;
}
