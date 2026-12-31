import Link from "next/link";
import { Suspense } from "react";
import { createWall } from "@/lib/actions";
import { listWalls } from "@/lib/queries";
import { requireLibrary } from "@/lib/auth";
import { fmtFtIn } from "@/lib/units";
import { wallPhotoSrc } from "@/lib/wall-photo";

export default function WallsPage() {
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">Walls</h1>
      <p className="text-sm text-muted">
        Each wall holds stacks of shelves. Add a wall with its layout and the shelves are created for you; or add it empty and scan it with the camera or enter shelves by hand.
      </p>
      <Suspense fallback={<div className="card text-sm text-muted">Loading…</div>}>
        <WallList />
      </Suspense>
      <form action={createWall} className="card space-y-3">
        <h2 className="font-medium">New wall</h2>
        <div>
          <label className="label">Name</label>
          <input name="name" required placeholder="e.g. North wall" className="input" />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label">Width (inches)</label>
            <input name="widthIn" type="number" step="0.5" inputMode="decimal" placeholder="144" className="input" />
          </div>
          <div>
            <label className="label">Height (inches)</label>
            <input name="heightIn" type="number" step="0.5" inputMode="decimal" placeholder="96" className="input" />
          </div>
        </div>
        <div>
          <label className="label">Notes</label>
          <input name="description" placeholder="Window on the left, radiator below" className="input" />
        </div>
        <fieldset className="space-y-2 rounded-lg border border-border p-3">
          <legend className="px-1 text-sm font-medium">Layout (optional)</legend>
          <p className="text-xs text-muted">
            For a wall built as a grid: how many stacks side by side, how many shelves in each stack, and how wide one shelf is. Every shelf is created at once, so books can go on them while the wall is still being filled.
          </p>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="label">Stacks</label>
              <input name="columns" type="number" min="1" max="50" inputMode="numeric" placeholder="7" className="input" />
            </div>
            <div>
              <label className="label">Shelves per stack</label>
              <input name="rows" type="number" min="1" max="50" inputMode="numeric" placeholder="7" className="input" />
            </div>
            <div>
              <label className="label">Shelf width (in)</label>
              <input name="shelfWidthIn" type="number" step="0.1" inputMode="decimal" placeholder="29" className="input" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">Clearance (in, optional)</label>
              <input name="clearanceIn" type="number" step="0.1" inputMode="decimal" placeholder="12" className="input" />
            </div>
            <div>
              <label className="label">Depth (in, optional)</label>
              <input name="depthIn" type="number" step="0.1" inputMode="decimal" placeholder="11" className="input" />
            </div>
          </div>
        </fieldset>
        <button className="btn btn-primary w-full">Add wall</button>
      </form>
    </div>
  );
}

async function WallList() {
  const { library } = await requireLibrary();
  const ws = await listWalls(library.id);
  if (!ws.length) return <div className="card text-sm text-muted">No walls yet.</div>;
  return (
    <ul className="space-y-2">
      {ws.map((w) => (
        <li key={w.id}>
          <Link href={`/walls/${w.id}`} className="card flex gap-3 hover:border-accent">
            {w.photoUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={wallPhotoSrc(w) ?? undefined} alt="" className="h-20 w-20 flex-none rounded-lg bg-border object-cover" />
            )}
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-baseline justify-between gap-x-2">
                <span className="font-medium">{w.name}</span>
                <span className="text-xs text-muted">
                  {w.shelfCount} shelves · {fmtFtIn(w.widthMm)} of shelf · {w.bookCount} books
                </span>
              </div>
              {w.description && <p className="text-sm text-muted">{w.description}</p>}
              <WallSketch shelves={w.shelves} />
            </div>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** A small sketch of the wall: one column per stack, one bar per shelf, top row first. */
function WallSketch({ shelves }: { shelves: { id: number; rowIndex: number; colIndex: number; widthMm: number }[] }) {
  if (!shelves.length) return null;
  const cols = new Map<number, typeof shelves>();
  for (const s of shelves) cols.set(s.colIndex, [...(cols.get(s.colIndex) ?? []), s]);
  const total = [...cols.values()].reduce((a, ss) => a + Math.max(...ss.map((s) => s.widthMm)), 0) || 1;
  return (
    <div className="mt-2 flex items-start gap-1">
      {[...cols.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([col, ss]) => (
          <div key={col} className="space-y-1" style={{ width: `${(Math.max(...ss.map((s) => s.widthMm)) / total) * 100}%` }}>
            {[...ss]
              .sort((a, b) => a.rowIndex - b.rowIndex)
              .map((s) => (
                <div key={s.id} className="h-1.5 rounded bg-border" />
              ))}
          </div>
        ))}
    </div>
  );
}
