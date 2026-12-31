import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import SharedBookList from "@/components/SharedBookList";
import { getUser } from "@/lib/auth";
import { hasLibraryAccess } from "@/lib/members";
import { listSharedBooks } from "@/lib/queries";
import { findActiveShare, sharedHeading, siteOrigin } from "@/lib/share";

/**
 * Public view of someone's books. No sign-in needed to look: the proxy lets /s/* through and answers
 * 404 itself for unknown or switched-off links (so the status is a real 404); this page checks again.
 * A signed-in visitor the owner added also gets their own read marks.
 * Reads only the database: no AI, no catalogue lookups, covers are the URLs already stored.
 */
export async function generateMetadata(props: PageProps<"/s/[token]">): Promise<Metadata> {
  const { token } = await props.params;
  const share = await findActiveShare(token);
  const title = sharedHeading(share?.ownerName);
  const description = "Browse and search the books on these shelves: covers, titles, authors and details.";
  const image = { url: "/og-shared-library.png", width: 1200, height: 630, alt: "A row of books on a wooden shelf" };
  return {
    metadataBase: new URL(siteOrigin()),
    title,
    description,
    robots: { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false } },
    referrer: "no-referrer",
    openGraph: { type: "website", siteName: "Home Library", title, description, url: `/s/${token}`, images: [image] },
    twitter: { card: "summary_large_image", title, description, images: [image] },
  };
}

export default function SharedLibraryPage(props: PageProps<"/s/[token]">) {
  return (
    <Suspense fallback={<div className="card text-sm text-muted">Loading books…</div>}>
      <SharedLibrary params={props.params} />
    </Suspense>
  );
}

async function SharedLibrary({ params }: { params: PageProps<"/s/[token]">["params"] }) {
  const { token } = await params;
  const share = await findActiveShare(token);
  if (!share) notFound();
  const user = await getUser();
  const canMark = user != null && (await hasLibraryAccess(user.id, share.ownerId));
  const { books, truncated } = await listSharedBooks(share.ownerId, canMark ? user.id : null);
  return (
    <div className="space-y-4">
      <header>
        <h1 className="text-2xl font-semibold">{sharedHeading(share.ownerName)}</h1>
        {truncated && <p className="text-sm text-muted">Showing the first {books.length.toLocaleString()} books.</p>}
        {!user && (
          <p className="text-sm text-muted">
            {/* "expired" makes the proxy drop a dead session cookie instead of bouncing to the home page. */}
            <Link href={`/login?expired=1&next=/s/${token}`} className="underline">
              Sign in
            </Link>{" "}
            to mark the books you have read.
          </p>
        )}
        {user && !canMark && <p className="text-sm text-muted">To mark books as read here, ask the owner to add your account.</p>}
      </header>
      <SharedBookList books={books} canMark={canMark} />
    </div>
  );
}
