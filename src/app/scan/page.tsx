import { Suspense } from "react";
import Scanner from "@/components/Scanner";
import { requireLibrary } from "@/lib/auth";

export default function ScanPage(props: PageProps<"/scan">) {
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">Scan books</h1>
      <Suspense fallback={<div className="card text-sm text-muted">Loading…</div>}>
        <ScanBody searchParams={props.searchParams} />
      </Suspense>
    </div>
  );
}

async function ScanBody({ searchParams }: { searchParams: PageProps<"/scan">["searchParams"] }) {
  const [{ library }, sp] = await Promise.all([requireLibrary(), searchParams]);
  const mode = sp.mode === "manual" || sp.mode === "photo" ? sp.mode : "barcode";
  return <Scanner libraryName={library.name} initialTarget={sp.to === "wishlist" ? "wishlist" : "library"} initialMode={mode} />;
}
