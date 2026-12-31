import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { addShelfForm, addShelfGrid, deleteShelf, deleteWall, updateShelf, updateWall } from "@/lib/actions";
import { CATEGORIES, categoryFromSection, categoryOf } from "@/lib/categories";
import { effectiveSpineWidth, shelfCapacityMm } from "@/lib/books/dimensions";
import { getWall } from "@/lib/queries";
import { requireLibrary } from "@/lib/auth";
import { fmtIn, inValue } from "@/lib/units";
import DeleteStackButton from "@/components/DeleteStackButton";
import WallPhoto from "@/components/WallPhoto";
import WallScanner from "@/components/WallScanner";
import { wallPhotoSrc } from "@/lib/wall-photo";

export default function WallPage(props: PageProps<"/walls/[id]">) {
  return (
    <Suspense fallback={<div className="card text-sm text-muted">Loading…</div>}>
      <WallDetail params={props.params} />
    </Suspense>
  );
}

async function WallDetail({ params }: { params: PageProps<"/walls/[id]">["params"] }) {
  const { id } = await params;
  const wallId = Number(id);
  if (!Number.isFinite(wallId)) notFound();
  const { library } = await requireLibrary();
  const wall = await getWall(library.id, wallId);
  if (!wall) notFound();

  const update = updateWall.bind(null, wall.id);
  const remove = deleteWall.bind(null, wall.id);
  const addShelf = addShelfForm.bind(null, wall.id);
  const addGrid = addShelfGrid.bind(null, wall.id);

  // Group the shelves by stack (column) so a wall of 7 × 7 reads the way it is built.
  const stacks = new Map<number, typeof wall.shelves>();
  for (const s of wall.shelves) stacks.set(s.colIndex, [...(stacks.get(s.colIndex) ?? []), s]);
  const stackList = [...stacks.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([col, ss]) => ({ col, shelves: [...ss].sort((a, b) => a.rowIndex - b.rowIndex || a.sortOrder - b.sortOrder) }));
  const maxCol = wall.shelves.length ? Math.max(...wall.shelves.map((s) => s.colIndex)) : -1;

  return (
    <div className="space-y-4">
      <Link href="/walls" className="text-sm text-muted">
        ← Walls
      </Link>
      <h1 className="text-2xl font-semibold">{wall.name}</h1>
      {wall.description && <p className="text-sm text-muted">{wall.description}</p>}
      <WallPhoto wallId={wall.id} src={wallPhotoSrc(wall)} name={wall.name} />

      <section className="space-y-2">
        <h2 className="font-medium">
          Shelves{" "}
          <span className="text-sm font-normal text-muted">
            {wall.shelves.length}
            {stackList.length > 1 ? ` in ${stackList.length} stacks` : ""}
          </span>
        </h2>
        {wall.shelves.length === 0 && <div className="card text-sm text-muted">No shelves yet. Set up the grid below, scan the wall, or add shelves by hand.</div>}
        {stackList.length > 1 && (
          <p className="text-xs text-muted">
            Stacks are numbered from the left and shelves from the top: stack 1 is the left-most stack, shelf 1 the top full-height shelf of its stack. A low top cubby above it holds books lying flat.
          </p>
        )}
        {stackList.map((stack, si) => {
          const side = si === 0 ? "left" : si === stackList.length - 1 ? "right" : null;
          const stackBooks = stack.shelves.reduce((a, s) => a + s.books.length, 0);
          const cards = stack.shelves.map((s, i) => {
          const used = s.books.reduce((a, b) => a + effectiveSpineWidth(b) + 1, 0);
          const cap = shelfCapacityMm(s);
          const pct = cap ? Math.min(100, Math.round((used / cap) * 100)) : 0;
          const flat = s.orientation === "flat";
          const noBooks = s.orientation === "none";
          const place = stack.shelves.length > 1 ? (i === 0 ? "top" : i === stack.shelves.length - 1 ? "bottom" : null) : null;
          return (
            <details key={s.id} className="card">
              <summary className="cursor-pointer">
                <div className="flex items-baseline justify-between">
                  <span className="font-medium">
                    {s.label} {place && <span className="badge ml-1">{place}</span>} {flat && <span className="badge ml-1">lie flat</span>}
                    {noBooks && <span className="badge ml-1">not for books</span>} {s.section && <span className="badge ml-1">only {categoryFromSection(s.section)?.label ?? s.section}</span>}
                    <span className="block text-xs font-normal text-muted">
                      {[...new Set(s.books.map((b) => categoryOf(b.category)?.label).filter(Boolean))].join(" + ")}
                    </span>
                  </span>
                  <span className="text-xs text-muted">
                    {noBooks ? "kept out of the plan" : `${s.books.length} books · ${flat && !cap ? "enter the height to see room" : `${fmtIn(used, "")}/${fmtIn(cap)} used`}`}
                  </span>
                </div>
                {!noBooks && (
                  <div className="mt-2 h-2 w-full overflow-hidden rounded bg-border">
                    <div className={`h-full ${pct > 90 ? "bg-red-500" : "bg-accent"}`} style={{ width: `${pct}%` }} />
                  </div>
                )}
              </summary>
              <div className="mt-3 space-y-3">
                {s.books.length > 0 && (
                  <ol className="flex flex-wrap gap-1">
                    {s.books.map((b) => (
                      <li key={b.id}>
                        <Link href={`/books/${b.id}`} className="badge hover:border-accent" title={b.authors}>
                          {b.title}
                        </Link>
                      </li>
                    ))}
                  </ol>
                )}
                <form action={updateShelf.bind(null, s.id)} className="grid grid-cols-3 gap-2 text-sm">
                  <label className="col-span-3">
                    <span className="label">Label</span>
                    <input name="label" defaultValue={s.label} className="input" />
                  </label>
                  <label>
                    <span className="label">Position from top</span>
                    <input name="shelfNo" type="number" min="1" defaultValue={s.rowIndex + 1} className="input" />
                  </label>
                  <label>
                    <span className="label">Stack</span>
                    <input name="stackNo" type="number" min="1" defaultValue={s.colIndex + 1} className="input" />
                  </label>
                  <label>
                    <span className="label">Order</span>
                    <input name="sortOrder" type="number" defaultValue={s.sortOrder} className="input" />
                  </label>
                  <label>
                    <span className="label">Width in</span>
                    <input name="widthIn" type="number" step="0.1" inputMode="decimal" defaultValue={inValue(s.widthMm)} className="input" required />
                  </label>
                  <label>
                    <span className="label">Clearance in</span>
                    <input name="clearanceIn" type="number" step="0.1" inputMode="decimal" defaultValue={inValue(s.clearanceMm)} className="input" />
                  </label>
                  <label>
                    <span className="label">Depth in</span>
                    <input name="depthIn" type="number" step="0.1" inputMode="decimal" defaultValue={inValue(s.depthMm)} className="input" />
                  </label>
                  <label className="col-span-3">
                    <span className="label">Books on this shelf</span>
                    <select name="orientation" defaultValue={s.orientation} className="input">
                      <option value="upright">stand upright, side by side</option>
                      <option value="flat">lie flat in piles (low cubby; room = piles × clearance)</option>
                      <option value="none">none — not for books (countertop, cabinet, display)</option>
                    </select>
                  </label>
                  <label className="col-span-3">
                    <span className="label">Only for this category (optional)</span>
                    <select name="section" defaultValue={categoryFromSection(s.section)?.key ?? s.section ?? ""} className="input">
                      <option value="">Any: the plan decides</option>
                      {s.section && !categoryFromSection(s.section) && <option value={s.section}>{s.section}</option>}
                      {CATEGORIES.map((c) => (
                        <option key={c.key} value={c.key}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button className="btn btn-primary col-span-2">Save shelf</button>
                  <button className="btn btn-danger" formAction={deleteShelf.bind(null, s.id)}>
                    Delete
                  </button>
                </form>
              </div>
            </details>
          );
          });
          if (stackList.length === 1) return <div key={stack.col} className="space-y-2">{cards}</div>;
          return (
            <details key={stack.col} className="card" open={stackList.length <= 2}>
              <summary className="cursor-pointer">
                <div className="flex items-baseline justify-between">
                  <span className="font-medium">
                    Stack {stack.col + 1} {side && <span className="badge ml-1">{side}</span>}
                  </span>
                  <span className="text-xs text-muted">
                    {stack.shelves.length} shelves · {stackBooks} books
                  </span>
                </div>
              </summary>
              <div className="mt-3 space-y-2">
                {cards}
                <div className="flex justify-end pt-1">
                  <DeleteStackButton wallId={wall.id} colIndex={stack.col} shelfCount={stack.shelves.length} bookCount={stackBooks} />
                </div>
              </div>
            </details>
          );
        })}
      </section>

      <form action={addGrid} className="card space-y-2">
        <h2 className="font-medium">Set up as a grid</h2>
        <p className="text-sm text-muted">
          A wall built as stacks of equal shelves: say how many stacks, how many shelves in each, and the shelf width. All of them are created at once, numbered from the top left
          {maxCol >= 0 ? `, starting at stack ${maxCol + 2} to the right of the ones you already have` : ""}.
        </p>
        <div className="grid grid-cols-3 gap-2">
          <label>
            <span className="label">Stacks</span>
            <input name="columns" type="number" min="1" max="50" inputMode="numeric" required placeholder="7" className="input" />
          </label>
          <label>
            <span className="label">Shelves per stack</span>
            <input name="rows" type="number" min="1" max="50" inputMode="numeric" required placeholder="7" className="input" />
          </label>
          <label>
            <span className="label">Shelf width in</span>
            <input name="shelfWidthIn" type="number" step="0.1" inputMode="decimal" required placeholder="29" className="input" />
          </label>
          <label>
            <span className="label">Clearance in</span>
            <input name="clearanceIn" type="number" step="0.1" inputMode="decimal" placeholder="12" className="input" />
          </label>
          <label>
            <span className="label">Depth in</span>
            <input name="depthIn" type="number" step="0.1" inputMode="decimal" placeholder="11" className="input" />
          </label>
        </div>
        <button className="btn btn-primary w-full">Create shelves</button>
      </form>

      <WallScanner wallId={wall.id} wallWidthMm={wall.widthMm} existingRows={wall.shelves.length} />

      <form action={addShelf} className="card space-y-2">
        <h2 className="font-medium">Add a shelf by hand</h2>
        <div className="grid grid-cols-3 gap-2">
          <label className="col-span-3">
            <span className="label">Label</span>
            <input name="label" placeholder={`Stack ${maxCol + 2} · Shelf 1`} className="input" />
          </label>
          <label>
            <span className="label">Position from top</span>
            <input name="shelfNo" type="number" min="1" defaultValue={1} className="input" />
          </label>
          <label>
            <span className="label">Stack</span>
            <input name="stackNo" type="number" min="1" defaultValue={maxCol + 2} className="input" />
          </label>
          <label>
            <span className="label">Width in</span>
            <input name="widthIn" type="number" step="0.1" inputMode="decimal" required placeholder={wall.widthMm ? inValue(wall.widthMm) : "36"} className="input" />
          </label>
          <label>
            <span className="label">Clearance in</span>
            <input name="clearanceIn" type="number" step="0.1" inputMode="decimal" placeholder="12" className="input" />
          </label>
          <label className="col-span-2">
            <span className="label">Books on this shelf</span>
            <select name="orientation" defaultValue="upright" className="input">
              <option value="upright">stand upright, side by side</option>
              <option value="flat">lie flat in piles (low cubby)</option>
              <option value="none">none — not for books (countertop, cabinet, display)</option>
            </select>
          </label>
        </div>
        <button className="btn w-full">Add shelf</button>
      </form>

      <form action={update} className="card space-y-2">
        <h2 className="font-medium">Wall details</h2>
        <label>
          <span className="label">Name</span>
          <input name="name" defaultValue={wall.name} className="input" required />
        </label>
        <div className="grid grid-cols-3 gap-2">
          <label>
            <span className="label">Width in</span>
            <input name="widthIn" type="number" step="0.5" inputMode="decimal" defaultValue={inValue(wall.widthMm)} className="input" />
          </label>
          <label>
            <span className="label">Height in</span>
            <input name="heightIn" type="number" step="0.5" inputMode="decimal" defaultValue={inValue(wall.heightMm)} className="input" />
          </label>
          <label>
            <span className="label">Order</span>
            <input name="sortOrder" type="number" defaultValue={wall.sortOrder} className="input" />
          </label>
        </div>
        <label>
          <span className="label">Notes</span>
          <input name="description" defaultValue={wall.description ?? ""} className="input" />
        </label>
        <div className="flex gap-2">
          <button className="btn btn-primary flex-1">Save wall</button>
          <button className="btn btn-danger" formAction={remove}>
            Delete wall
          </button>
        </div>
      </form>
    </div>
  );
}
