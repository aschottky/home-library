import Link from "next/link";
import { Suspense } from "react";
import { moveToLibrary } from "@/lib/actions";
import { getCurrentLibrary, requireUser } from "@/lib/auth";
import { listWishlist } from "@/lib/queries";
import FlagBadges from "@/components/FlagBadges";

export default function WishlistPage(props: PageProps<"/wishlist">) {
  return (
    <div className="space-y-4">
      <header className="flex items-end justify-between">
        <h1 className="text-2xl font-semibold">Wishlist</h1>
        <Link href="/scan?to=wishlist" className="btn">
          + Scan to wishlist
        </Link>
      </header>
      <p className="text-sm text-muted">Books you want. Scan them in a store to check content and keep the details; once bought, move them into a library.</p>
      <Suspense fallback={<div className="card text-sm text-muted">Loading…</div>}>
        <List searchParams={props.searchParams} />
      </Suspense>
    </div>
  );
}

async function List({ searchParams }: { searchParams: PageProps<"/wishlist">["searchParams"] }) {
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q : "";
  const user = await requireUser();
  const [rows, current] = await Promise.all([listWishlist(user.id, q || undefined), getCurrentLibrary(user)]);
  return (
    <div className="space-y-3">
      <form className="flex gap-2">
        <input name="q" defaultValue={q} placeholder="Search wishlist" className="input" />
        <button className="btn">Search</button>
      </form>
      {rows.length === 0 ? (
        <div className="card text-sm text-muted">{q ? "Nothing matches." : "Your wishlist is empty."}</div>
      ) : (
        <ul className="space-y-2">
          {rows.map((book) => (
            <li key={book.id} className="card flex gap-3">
              <Link href={`/books/${book.id}`} className="flex min-w-0 flex-1 gap-3">
                {book.coverUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={book.coverUrl} alt="" className="h-20 w-14 flex-none rounded bg-border object-cover" />
                ) : (
                  <div className="h-20 w-14 flex-none rounded bg-border" />
                )}
                <div className="min-w-0">
                  <div className="truncate font-medium">{book.title}</div>
                  <div className="truncate text-sm text-muted">{book.authors || "Unknown author"}</div>
                  <FlagBadges results={book.contentFlags} />
                </div>
              </Link>
              <form action={moveToLibrary.bind(null, book.id, current.id)} className="flex-none self-center">
                <button className="btn btn-primary text-xs" title={`Move to ${current.name}`}>
                  Bought ✓
                </button>
              </form>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
