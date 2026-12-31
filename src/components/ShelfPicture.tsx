import { categoryOf } from "@/lib/categories";
import type { AllocationPlan, LayoutShelf, ShelfPlan } from "@/lib/allocation";

/** Shown when a shelf has no height entered. */
const DEFAULT_HEIGHT_MM = 280;
const FRAME = 24;

type Box = { shelf: LayoutShelf; x: number; y: number; w: number; h: number };

const heightOf = (s: LayoutShelf) => s.clearanceMm ?? DEFAULT_HEIGHT_MM;
const colorOf = (key: string | null) => categoryOf(key)?.color ?? "#9ca3af";

/** Lay the shelves of one stack out top to bottom; narrow ones (bench cubbies) stand side by side. */
export function stackBoxes(shelves: LayoutShelf[]): { boxes: Box[]; w: number; h: number } {
  const w = Math.max(...shelves.map((s) => s.widthMm));
  const boxes: Box[] = [];
  let x = 0;
  let y = 0;
  let rowH = 0;
  for (const s of [...shelves].sort((a, b) => a.rowIndex - b.rowIndex)) {
    const narrow = s.widthMm <= w / 2;
    if (rowH && (!narrow || x + s.widthMm > w)) {
      y += rowH + FRAME;
      x = 0;
      rowH = 0;
    }
    boxes.push({ shelf: s, x, y, w: s.widthMm, h: heightOf(s) });
    x = narrow ? x + s.widthMm + FRAME : w;
    rowH = Math.max(rowH, heightOf(s));
  }
  return { boxes, w, h: y + rowH };
}

/** The stack a shelf belongs to, drawn from its real widths, with that shelf highlighted. */
export function StackPicture({ plan, shelfId, detailed = false, className }: { plan: AllocationPlan; shelfId: number; detailed?: boolean; className?: string }) {
  const me = plan.layout.find((s) => s.id === shelfId);
  if (!me) return null;
  const { boxes, w, h } = stackBoxes(plan.layout.filter((s) => s.wallId === me.wallId && s.colIndex === me.colIndex));
  const plans = new Map(plan.shelves.map((s) => [s.shelfId, s]));
  return (
    <svg
      viewBox={`${-FRAME * 2} ${-FRAME * 2} ${w + FRAME * 4} ${h + FRAME * 4}`}
      className={className}
      role="img"
      aria-label={`Drawing of stack ${me.colIndex + 1} with ${me.label} highlighted`}
    >
      <rect x={-FRAME} y={-FRAME} width={w + FRAME * 2} height={h + FRAME * 2} rx={12} fill="#b08968" />
      {boxes.map((b) => (
        <g key={b.shelf.id} opacity={b.shelf.id === shelfId ? 1 : 0.4}>
          <rect x={b.x} y={b.y} width={b.w} height={b.h} fill={b.shelf.orientation === "none" ? "#d6cfc4" : "#fffdf8"} />
          <Books box={b} plan={plans.get(b.shelf.id)} detailed={detailed} />
        </g>
      ))}
      {boxes
        .filter((b) => b.shelf.id === shelfId)
        .map((b) => (
          <rect key="on" x={b.x - FRAME / 2} y={b.y - FRAME / 2} width={b.w + FRAME} height={b.h + FRAME} rx={8} fill="none" stroke="#dc2626" strokeWidth={detailed ? 26 : 56} />
        ))}
    </svg>
  );
}

function Books({ box, plan, detailed }: { box: Box; plan: ShelfPlan | undefined; detailed: boolean }) {
  if (!plan || !plan.books.length || !plan.widthMm) return null;
  const scale = box.w / plan.widthMm;
  const top = box.y + box.h * 0.15;
  const height = box.h * 0.85;
  if (!detailed) {
    // One block in the category's colour is enough at thumbnail size.
    return <rect x={box.x} y={top} width={Math.min(box.w, plan.usedMm * scale)} height={height} fill={colorOf(plan.books[0].category)} />;
  }
  const starts = plan.books.reduce<number[]>((a, _, i) => [...a, i ? a[i - 1] + plan.books[i - 1].widthMm * scale : box.x], []);
  return (
    <>
      {plan.books.map((b, i) => (
        <rect key={b.id} x={starts[i]} y={top} width={b.widthMm * scale} height={height} fill={colorOf(b.category)} opacity={i % 2 ? 0.7 : 1} />
      ))}
    </>
  );
}

/** The whole wall in outline, with this shelf's stack filled in. Nothing for a wall of one stack. */
export function WallStrip({ plan, shelfId }: { plan: AllocationPlan; shelfId: number }) {
  const me = plan.layout.find((s) => s.id === shelfId);
  if (!me) return null;
  const cols = [...new Set(plan.layout.filter((s) => s.wallId === me.wallId).map((s) => s.colIndex))].sort((a, b) => a - b);
  if (cols.length < 2) return null;
  return (
    <div>
      <div className="flex gap-1" aria-hidden>
        {cols.map((c) => (
          <div
            key={c}
            className={`flex h-9 items-center justify-center rounded border text-xs ${c === me.colIndex ? "border-red-600 bg-red-600 font-semibold text-white" : "border-border text-muted"}`}
            style={{ flex: `${Math.max(...plan.layout.filter((s) => s.wallId === me.wallId && s.colIndex === c).map((s) => s.widthMm))} 1 0` }}
          >
            {c + 1}
          </div>
        ))}
      </div>
      <p className="mt-1 text-center text-xs text-muted">
        {me.wallName}: stack {me.colIndex + 1} of {cols.length}, counted from the left
      </p>
    </div>
  );
}
