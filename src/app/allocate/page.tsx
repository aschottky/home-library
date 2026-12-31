import { Suspense } from "react";
import AllocationPlanner from "@/components/AllocationPlanner";
import { requireLibrary } from "@/lib/auth";
import { countUnsorted } from "@/lib/queries";

export default function AllocatePage() {
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">Plan shelf space</h1>
      <p className="text-sm text-muted">
        Gives each category its own block of shelves: children&apos;s books on the lower shelves of your biggest wall, romance on top shelves, the rest
        stack by stack. Space comes from each book&apos;s spine width, measured or estimated. To keep a shelf for one category, set that on the wall&apos;s page.
      </p>
      <Suspense fallback={<div className="card text-sm text-muted">Loading…</div>}>
        <Planner />
      </Suspense>
    </div>
  );
}

async function Planner() {
  const { library } = await requireLibrary();
  return <AllocationPlanner unsorted={await countUnsorted(library.id)} />;
}
