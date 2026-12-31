import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import SharedBookList from "@/components/SharedBookList";
import { requireUser } from "@/lib/auth";
import { findLibraryFor } from "@/lib/members";
import { listSharedBooks } from "@/lib/queries";
import { sharedHeading } from "@/lib/share";

/** Someone else's books, for a signed-in person they added. Works whether or not the share link is on. */
export const metadata: Metadata = { title: "Shared with you", robots: { index: false, follow: false } };

export default function MemberLibraryPage(props: PageProps<"/shared/[ownerId]">) {
  return (
    <Suspense fallback={<div className="card text-sm text-muted">Loading books…</div>}>
      <MemberLibrary params={props.params} />
    </Suspense>
  );
}

async function MemberLibrary({ params }: { params: PageProps<"/shared/[ownerId]">["params"] }) {
  const { ownerId } = await params;
  const user = await requireUser();
  const library = /^\d{1,9}$/.test(ownerId) ? await findLibraryFor(user.id, Number(ownerId)) : null;
  if (!library) notFound();
  const { books, truncated } = await listSharedBooks(library.ownerId, user.id);
  return (
    <div className="space-y-4">
      <header>
        <Link href="/libraries" className="text-sm text-muted">
          ← Libraries
        </Link>
        <h1 className="text-2xl font-semibold">{sharedHeading(library.ownerName)}</h1>
        {truncated && <p className="text-sm text-muted">Showing the first {books.length.toLocaleString()} books.</p>}
      </header>
      <SharedBookList books={books} canMark />
    </div>
  );
}
