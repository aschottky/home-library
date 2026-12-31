import { categoryFromSection, CATEGORIES, categoryOf, type CategoryKey } from "./categories";
import { effectiveHeight, effectiveSpineWidth, shelfCapacityMm } from "./books/dimensions";

export type AllocBook = {
  id: number;
  title: string;
  authors: string;
  category: string | null;
  format: string;
  pageCount: number | null;
  spineWidthMm: number | null;
  dimensionsSource: string;
  heightMm: number | null;
  shelfId: number | null;
};

export type AllocShelf = {
  id: number;
  wallId: number;
  wallName: string;
  wallOrder: number;
  label: string;
  rowIndex: number;
  colIndex: number;
  widthMm: number;
  clearanceMm: number | null;
  /** upright | flat | none */
  orientation: string;
  /** Reserved for one category (see categoryFromSection); null means the planner decides. */
  section: string | null;
  sortOrder: number;
};

export type Strategy = "category" | "author" | "title" | "size";

export type AllocationOptions = {
  strategy: Strategy;
  /** Fraction of each shelf kept free for growth, 0..0.5 */
  reserveFraction: number;
  /** Space between books in mm */
  bookGapMm: number;
  /** If true, re-plan every book; otherwise only books without a shelf. */
  reflow: boolean;
};

export type ShelfPlan = {
  shelfId: number;
  label: string;
  wallName: string;
  /** Capacity in mm of spine: the shelf width, or for a flat cubby the piles × clearance. */
  widthMm: number;
  usedMm: number;
  flat: boolean;
  books: { id: number; title: string; authors: string; widthMm: number; category: CategoryKey | null }[];
};

export type CategoryPlan = {
  /** null: books without a category */
  key: CategoryKey | null;
  books: number;
  /** Spine length of all its books, gaps included */
  neededMm: number;
  shelves: number;
  /** "Long wall: stacks 1–6, shelves 6–7" */
  where: string[];
};

/** Where every shelf sits, including surfaces not for books: enough to draw a wall. */
export type LayoutShelf = Pick<AllocShelf, "id" | "wallId" | "wallName" | "label" | "rowIndex" | "colIndex" | "widthMm" | "clearanceMm" | "orientation">;

export type AllocationPlan = {
  layout: LayoutShelf[];
  categories: CategoryPlan[];
  shelves: ShelfPlan[];
  unplaced: { id: number; title: string; reason: string }[];
  totals: { books: number; placed: number; capacityMm: number; usedMm: number };
};

export const DEFAULT_OPTIONS: AllocationOptions = {
  strategy: "category",
  reserveFraction: 0.1,
  bookGapMm: 1,
  reflow: false,
};

function surname(authors: string): string {
  const first = authors.split(";")[0]?.trim() ?? "";
  if (!first) return "zzzz";
  const parts = first.split(/\s+/);
  return parts[parts.length - 1].toLowerCase();
}

function sortKey(b: AllocBook, strategy: Strategy): string {
  const t = b.title.replace(/^(the|a|an)\s+/i, "").toLowerCase();
  switch (strategy) {
    case "author":
    case "category":
      return `${surname(b.authors)}|${t}`;
    case "title":
      return t;
    case "size":
      return String(1000 - effectiveHeight(b)).padStart(4, "0") + "|" + t;
  }
}

export function shelfOrder(a: AllocShelf, b: AllocShelf): number {
  return (
    a.wallOrder - b.wallOrder ||
    a.wallId - b.wallId ||
    a.sortOrder - b.sortOrder ||
    a.rowIndex - b.rowIndex ||
    a.colIndex - b.colIndex
  );
}

const key = (b: AllocBook): CategoryKey | null => categoryOf(b.category)?.key ?? null;

/**
 * Decide a shelf for every book, in order and without splitting a run.
 *
 * "category" gives each category its own block of shelves, starting on a fresh shelf:
 *  - children's books take the biggest wall from the bottom shelf up, row by row;
 *  - "high" categories take the top shelves of the other walls;
 *  - the rest fill what is left stack by stack, books by author inside each block.
 * The other strategies ignore categories and pour the books along the shelves in reading order.
 * Low cubbies (books lying flat) and part-filled shelves are only used once the rest is full.
 * A shelf whose section names a category takes only that category.
 */
export function planAllocation(allBooks: AllocBook[], shelvesIn: AllocShelf[], opts: AllocationOptions = DEFAULT_OPTIONS): AllocationPlan {
  // Surfaces marked "not for books" (countertops, cabinets) stay out of the plan entirely.
  const shelves = shelvesIn.filter((s) => s.orientation !== "none").sort(shelfOrder);
  const used = new Map<number, number>(shelves.map((s) => [s.id, 0]));
  const placed = new Map<number, ShelfPlan["books"]>(shelves.map((s) => [s.id, []]));
  const reserved = new Map(shelves.map((s) => [s.id, categoryFromSection(s.section)?.key ?? null]));

  const put = (b: AllocBook, shelfId: number) => {
    const w = effectiveSpineWidth(b);
    used.set(shelfId, used.get(shelfId)! + w + opts.bookGapMm);
    placed.get(shelfId)!.push({ id: b.id, title: b.title, authors: b.authors, widthMm: w, category: key(b) });
  };
  const fits = (b: AllocBook, s: AllocShelf) => {
    // Upright shelves need the book to stand under the clearance; in a flat cubby it lies down.
    if (s.orientation !== "flat" && s.clearanceMm != null && effectiveHeight(b) > s.clearanceMm) return false;
    const r = reserved.get(s.id);
    if (r && r !== key(b)) return false;
    return used.get(s.id)! + effectiveSpineWidth(b) <= Math.floor(shelfCapacityMm(s) * (1 - opts.reserveFraction));
  };

  // Books already on shelves keep their place unless we reflow.
  const candidates: AllocBook[] = [];
  for (const b of allBooks) {
    if (!opts.reflow && b.shelfId != null && used.has(b.shelfId)) put(b, b.shelfId);
    else candidates.push(b);
  }
  candidates.sort((a, b) => sortKey(a, opts.strategy).localeCompare(sortKey(b, opts.strategy)));

  /** Pour books along the shelves without ever going back, so their order holds. Returns the leftovers. */
  const pour = (list: AllocBook[], order: AllocShelf[]) => {
    const left: AllocBook[] = [];
    let at = 0;
    for (const b of list) {
      let i = at;
      while (i < order.length && !fits(b, order[i])) i++;
      if (i === order.length) {
        left.push(b);
        continue;
      }
      put(b, order[i].id);
      at = i;
    }
    return left;
  };

  const upright = shelves.filter((s) => s.orientation !== "flat");
  let left: AllocBook[] = [];
  if (opts.strategy === "category") {
    const wallRoom = new Map<number, number>();
    for (const s of upright) wallRoom.set(s.wallId, (wallRoom.get(s.wallId) ?? 0) + s.widthMm);
    const biggestWall = [...wallRoom.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
    const elsewhere = (s: AllocShelf) => (s.wallId === biggestWall ? 1 : 0);
    const byRow = (a: AllocShelf, b: AllocShelf) => a.wallOrder - b.wallOrder || a.wallId - b.wallId || a.colIndex - b.colIndex;
    const orders: Record<"low" | "high" | "any", (a: AllocShelf, b: AllocShelf) => number> = {
      low: (a, b) => elsewhere(b) - elsewhere(a) || b.rowIndex - a.rowIndex || byRow(a, b),
      high: (a, b) => a.rowIndex - b.rowIndex || elsewhere(a) - elsewhere(b) || byRow(a, b),
      any: shelfOrder,
    };

    for (const c of [...CATEGORIES, null]) {
      const mine = candidates.filter((b) => key(b) === (c?.key ?? null));
      if (!mine.length) continue;
      const holds = (s: AllocShelf) => placed.get(s.id)!.some((b) => b.category === (c?.key ?? null));
      const rank = (s: AllocShelf) => (reserved.get(s.id) ? 0 : 1);
      // First beside books of the same category (when shelves are already in use), then empty shelves.
      const rest = pour(mine, upright.filter(holds).sort(orders[c?.place ?? "any"]));
      const free = upright.filter((s) => placed.get(s.id)!.length === 0).sort((a, b) => rank(a) - rank(b) || orders[c?.place ?? "any"](a, b));
      left.push(...pour(rest, free));
    }
  } else {
    left = pour(candidates, upright);
  }

  // Whatever found no block of its own: cubbies first, then any gap.
  const unplaced: AllocationPlan["unplaced"] = [];
  const flat = shelves.filter((s) => s.orientation === "flat");
  for (const b of left) {
    const s = [...flat, ...upright].find((x) => fits(b, x));
    if (s) put(b, s.id);
    else unplaced.push({ id: b.id, title: b.title, reason: shelves.length === 0 ? "No shelves defined yet" : "No shelf with enough free width or height clearance" });
  }

  const shelfPlans: ShelfPlan[] = shelves.map((s) => ({
    shelfId: s.id,
    label: s.label,
    wallName: s.wallName,
    widthMm: shelfCapacityMm(s),
    usedMm: Math.max(0, used.get(s.id)! - opts.bookGapMm),
    flat: s.orientation === "flat",
    books: placed.get(s.id)!,
  }));

  const categories: CategoryPlan[] = [...CATEGORIES.map((c) => c.key), null]
    .map((k) => {
      const mine = allBooks.filter((b) => key(b) === k);
      const on = shelves.filter((s) => placed.get(s.id)!.some((b) => b.category === k));
      return {
        key: k,
        books: mine.length,
        neededMm: mine.reduce((a, b) => a + effectiveSpineWidth(b) + opts.bookGapMm, 0),
        shelves: on.length,
        where: describeShelves(on),
      };
    })
    .filter((c) => c.books > 0);

  return {
    layout: shelvesIn.map(({ id, wallId, wallName, label, rowIndex, colIndex, widthMm, clearanceMm, orientation }) => ({
      id,
      wallId,
      wallName,
      label,
      rowIndex,
      colIndex,
      widthMm,
      clearanceMm,
      orientation,
    })),
    categories,
    shelves: shelfPlans,
    unplaced,
    totals: {
      books: allBooks.length,
      placed: allBooks.length - unplaced.length,
      capacityMm: shelfPlans.reduce((a, s) => a + s.widthMm, 0),
      usedMm: shelfPlans.reduce((a, s) => a + s.usedMm, 0),
    },
  };
}

/** [1,2,3,5] -> "1–3, 5" */
function ranges(ns: number[]): string {
  const out: string[] = [];
  for (let i = 0; i < ns.length; ) {
    let j = i;
    while (j + 1 < ns.length && ns[j + 1] === ns[j] + 1) j++;
    out.push(i === j ? `${ns[i]}` : `${ns[i]}–${ns[j]}`);
    i = j + 1;
  }
  return out.join(", ");
}

/** Shelves in words, one line per wall and group of stacks that share the same shelf numbers. */
export function describeShelves(list: Pick<AllocShelf, "wallName" | "label" | "colIndex">[]): string[] {
  const walls = new Map<string, { stacks: Map<number, number[]>; other: string[] }>();
  for (const s of list) {
    const w = walls.get(s.wallName) ?? { stacks: new Map<number, number[]>(), other: [] as string[] };
    walls.set(s.wallName, w);
    const m = /^Stack (\d+) · Shelf (\d+)$/.exec(s.label);
    if (m) w.stacks.set(Number(m[1]), [...(w.stacks.get(Number(m[1])) ?? []), Number(m[2])]);
    else w.other.push(s.label);
  }
  const lines: string[] = [];
  for (const [name, w] of walls) {
    const groups = new Map<string, number[]>();
    for (const [stack, rows] of [...w.stacks].sort((a, b) => a[0] - b[0])) {
      const r = ranges(rows.sort((a, b) => a - b));
      groups.set(r, [...(groups.get(r) ?? []), stack]);
    }
    for (const [r, stacks] of groups) {
      lines.push(`${name}: stack${stacks.length > 1 ? "s" : ""} ${ranges(stacks)}, ${/[–,]/.test(r) ? "shelves" : "shelf"} ${r}`);
    }
    for (const o of w.other) lines.push(`${name}: ${o}`);
  }
  return lines;
}
