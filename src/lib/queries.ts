import { and, asc, desc, eq, ilike, inArray, isNotNull, isNull, or, sql } from "drizzle-orm";
import { effectiveSpineWidth, estimateSpineWidthMm, shelfCapacityMm } from "./books/dimensions";
import { db, dbReady, bookReads, books, contentFlags, shelves, walls } from "./db";
import { DEFAULT_FLAGS } from "./content-flags";
import type { AllocBook, AllocShelf } from "./allocation";

function search(q?: string) {
  return q
    ? or(ilike(books.title, `%${q}%`), ilike(books.authors, `%${q}%`), ilike(books.illustrator, `%${q}%`), ilike(books.isbn13, `%${q}%`), ilike(books.genre, `%${q}%`))
    : undefined;
}

const bookWithPlace = {
  book: books,
  shelfLabel: shelves.label,
  wallName: walls.name,
};

/**
 * Surname of the first author, lower-cased, for alphabetical shelving order.
 * "Mo Willems; Jon Scieszka" -> "willems". Books with no author sort last.
 */
const firstAuthorSurname = sql<string>`coalesce(nullif(lower(regexp_replace(trim(split_part(${books.authors}, ';', 1)), '^.*\\s', '')), ''), 'zzzz')`;
/** Title without a leading article, so "The Hobbit" files under H. */
const sortTitle = sql<string>`lower(regexp_replace(${books.title}, '^(the|a|an)\\s+', '', 'i'))`;

export async function listBooks(libraryId: number, q?: string) {
  await dbReady;
  return db
    .select(bookWithPlace)
    .from(books)
    .leftJoin(shelves, eq(books.shelfId, shelves.id))
    .leftJoin(walls, eq(shelves.wallId, walls.id))
    .where(and(eq(books.libraryId, libraryId), search(q)))
    .orderBy(firstAuthorSurname, sortTitle, asc(books.id));
}

/** Longest description sent to the public share page; keeps the page payload small for big libraries. */
export const SHARED_DESCRIPTION_CHARS = 400;
/** Most books the share page lists. Far above a typical home library; a guard on payload size. */
export const SHARED_MAX_BOOKS = 5000;

/**
 * The only book details other people ever see (/s/<token> and /shared/<owner>). Bibliographic details only: no ids,
 * no owner or library, no shelf, wall or position, no tags, notes, condition, status or lent-to,
 * no content flags, no dimensions. Selected column by column so nothing else leaves the database.
 */
export const sharedBookColumns = {
  title: books.title,
  subtitle: books.subtitle,
  authors: books.authors,
  illustrator: books.illustrator,
  isbn13: books.isbn13,
  isbn10: books.isbn10,
  publisher: books.publisher,
  publishedYear: books.publishedYear,
  pageCount: books.pageCount,
  language: books.language,
  genre: books.genre,
  format: books.format,
  coverUrl: books.coverUrl,
  description: sql<string | null>`left(${books.description}, ${SHARED_DESCRIPTION_CHARS + 1})`,
};

/** A cover URL the share page may show: http(s) only, never the private blob store. */
function publicCover(url: string | null): string | null {
  if (!url || !/^https?:\/\//i.test(url)) return null;
  if (url.includes(".private.blob.vercel-storage.com/")) return null;
  return url;
}

/** Which books other people may see: on a shelf or in a library (not the wishlist), owned or lent out. */
export const visibleToOthers = and(isNotNull(books.libraryId), inArray(books.status, ["owned", "lent"]));

/** Ids of every book this person has marked as read. */
export async function readBookIds(userId: number): Promise<Set<number>> {
  await dbReady;
  const rows = await db.select({ id: bookReads.bookId }).from(bookReads).where(eq(bookReads.userId, userId));
  return new Set(rows.map((r) => r.id));
}

export async function isBookRead(userId: number, bookId: number): Promise<boolean> {
  await dbReady;
  const rows = await db
    .select({ id: bookReads.bookId })
    .from(bookReads)
    .where(and(eq(bookReads.userId, userId), eq(bookReads.bookId, bookId)));
  return rows.length > 0;
}

/**
 * The owner's books as other people see them, in shelving order. With a readerId (a signed-in
 * member, see lib/members.ts) each book also carries its id and that reader's own read mark; without
 * one (the public link) neither is sent.
 */
export async function listSharedBooks(ownerId: number, readerId: number | null = null) {
  await dbReady;
  const read = readerId == null ? null : await readBookIds(readerId);
  const rows = await db
    .select({ id: books.id, ...sharedBookColumns })
    .from(books)
    .where(and(eq(books.userId, ownerId), visibleToOthers))
    .orderBy(firstAuthorSurname, sortTitle, asc(books.id))
    .limit(SHARED_MAX_BOOKS + 1);
  const truncated = rows.length > SHARED_MAX_BOOKS;
  return {
    truncated,
    books: rows.slice(0, SHARED_MAX_BOOKS).map(({ id, ...b }) => ({
      ...b,
      mark: read ? { id, read: read.has(id) } : null,
      coverUrl: publicCover(b.coverUrl),
      description:
        b.description && b.description.length > SHARED_DESCRIPTION_CHARS ? `${b.description.slice(0, SHARED_DESCRIPTION_CHARS).trimEnd()}…` : b.description,
    })),
  };
}

export type SharedBook = Awaited<ReturnType<typeof listSharedBooks>>["books"][number];

/** How many of the library's books have no shelf category yet. */
export async function countUnsorted(libraryId: number): Promise<number> {
  await dbReady;
  const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(books).where(and(eq(books.libraryId, libraryId), isNull(books.category)));
  return r?.n ?? 0;
}

/** Books the user wants but doesn't own yet: not in any library. */
export async function listWishlist(userId: number, q?: string) {
  await dbReady;
  return db
    .select()
    .from(books)
    .where(and(eq(books.userId, userId), isNull(books.libraryId), search(q)))
    .orderBy(desc(books.createdAt));
}

export async function getBook(userId: number, id: number) {
  await dbReady;
  const rows = await db
    .select({ ...bookWithPlace, wallId: walls.id })
    .from(books)
    .leftJoin(shelves, eq(books.shelfId, shelves.id))
    .leftJoin(walls, eq(shelves.wallId, walls.id))
    .where(and(eq(books.id, id), eq(books.userId, userId)));
  return rows[0] ?? null;
}

export async function libraryStats(userId: number, libraryId: number) {
  await dbReady;
  const [row] = await db
    .select({
      total: sql<number>`count(*)::int`,
      unshelved: sql<number>`coalesce(sum(case when ${books.shelfId} is null then 1 else 0 end),0)::int`,
    })
    .from(books)
    .where(eq(books.libraryId, libraryId));
  const [wish] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(books)
    .where(and(eq(books.userId, userId), isNull(books.libraryId)));
  const [w] = await db.select({ walls: sql<number>`count(*)::int` }).from(walls).where(eq(walls.libraryId, libraryId));
  const shelfRows = await db
    .select({ widthMm: shelves.widthMm, clearanceMm: shelves.clearanceMm, orientation: shelves.orientation })
    .from(shelves)
    .innerJoin(walls, eq(shelves.wallId, walls.id))
    .where(eq(walls.libraryId, libraryId));
  const forBooks = shelfRows.filter((r) => r.orientation !== "none");
  const s = { shelves: forBooks.length, widthMm: forBooks.reduce((a, r) => a + r.widthMm, 0), capacityMm: forBooks.reduce((a, r) => a + shelfCapacityMm(r), 0) };
  // Space the library's books take up, shelved or not: measured spine where known, else an estimate, plus 1 mm between books.
  const widths = await db
    .select({ spineWidthMm: books.spineWidthMm, pageCount: books.pageCount, format: books.format, category: books.category, dimensionsSource: books.dimensionsSource })
    .from(books)
    .where(eq(books.libraryId, libraryId));
  const booksWidthMm = widths.reduce((a, b) => a + effectiveSpineWidth(b) + 1, 0);
  const avgBookMm = widths.length ? booksWidthMm / widths.length : estimateSpineWidthMm(null, "unknown") + 1;
  const shelfWidthMm = s.widthMm;
  const capacityMm = s.capacityMm;
  return {
    total: row?.total ?? 0,
    unshelved: row?.unshelved ?? 0,
    wishlist: wish?.n ?? 0,
    walls: w?.walls ?? 0,
    shelves: s.shelves,
    shelfWidthMm,
    /** Roughly how many books of this library's average width the shelves hold (flat cubbies count by their piles). */
    capacityBooks: Math.round(capacityMm / avgBookMm),
    /** Roughly how many more books fit once every book in the library is on a shelf; negative when short of space. */
    spareBooks: Math.round((capacityMm - booksWidthMm) / avgBookMm),
  };
}

export async function listWalls(libraryId: number) {
  await dbReady;
  const ws = await db.select().from(walls).where(eq(walls.libraryId, libraryId)).orderBy(asc(walls.sortOrder), asc(walls.id));
  const ids = ws.map((w) => w.id);
  const ss = ids.length
    ? await db
        .select()
        .from(shelves)
        .where(sql`${shelves.wallId} in ${ids}`)
        .orderBy(asc(shelves.sortOrder), asc(shelves.rowIndex), asc(shelves.colIndex))
    : [];
  const counts = await db
    .select({ shelfId: books.shelfId, n: sql<number>`count(*)::int` })
    .from(books)
    .where(eq(books.libraryId, libraryId))
    .groupBy(books.shelfId);
  const countMap = new Map(counts.map((c) => [c.shelfId, c.n]));
  return ws.map((w) => {
    const mine = ss.filter((s) => s.wallId === w.id);
    return {
      ...w,
      shelves: mine,
      shelfCount: mine.filter((s) => s.orientation !== "none").length,
      widthMm: mine.filter((s) => s.orientation !== "none").reduce((a, s) => a + s.widthMm, 0),
      bookCount: mine.reduce((a, s) => a + (countMap.get(s.id) ?? 0), 0),
    };
  });
}

export async function getWall(libraryId: number, id: number) {
  await dbReady;
  const [w] = await db.select().from(walls).where(and(eq(walls.id, id), eq(walls.libraryId, libraryId)));
  if (!w) return null;
  const ss = await db
    .select()
    .from(shelves)
    .where(eq(shelves.wallId, id))
    .orderBy(asc(shelves.sortOrder), asc(shelves.rowIndex), asc(shelves.colIndex));
  const bs = await db.select().from(books).where(eq(books.libraryId, libraryId)).orderBy(asc(books.shelfPosition), asc(books.id));
  return { ...w, shelves: ss.map((s) => ({ ...s, books: bs.filter((b) => b.shelfId === s.id) })) };
}

export async function listShelvesFlat(libraryId: number) {
  await dbReady;
  return db
    .select({ id: shelves.id, label: shelves.label, wallName: walls.name, wallId: walls.id })
    .from(shelves)
    .innerJoin(walls, eq(shelves.wallId, walls.id))
    .where(eq(walls.libraryId, libraryId))
    .orderBy(asc(walls.sortOrder), asc(walls.id), asc(shelves.sortOrder), asc(shelves.rowIndex), asc(shelves.colIndex));
}

export async function allocationInputs(libraryId: number): Promise<{ books: AllocBook[]; shelves: AllocShelf[] }> {
  await dbReady;
  const bs = await db
    .select({
      id: books.id,
      title: books.title,
      authors: books.authors,
      category: books.category,
      format: books.format,
      pageCount: books.pageCount,
      spineWidthMm: books.spineWidthMm,
      dimensionsSource: books.dimensionsSource,
      heightMm: books.heightMm,
      shelfId: books.shelfId,
    })
    .from(books)
    .where(and(eq(books.libraryId, libraryId), eq(books.status, "owned")))
    .orderBy(asc(books.shelfId), asc(books.shelfPosition), asc(books.id));
  const ss = await db
    .select({
      id: shelves.id,
      wallId: shelves.wallId,
      wallName: walls.name,
      wallOrder: walls.sortOrder,
      label: shelves.label,
      rowIndex: shelves.rowIndex,
      colIndex: shelves.colIndex,
      widthMm: shelves.widthMm,
      clearanceMm: shelves.clearanceMm,
      orientation: shelves.orientation,
      section: shelves.section,
      sortOrder: shelves.sortOrder,
    })
    .from(shelves)
    .innerJoin(walls, eq(shelves.wallId, walls.id))
    .where(eq(walls.libraryId, libraryId));
  return { books: bs, shelves: ss };
}

// ---------- Content flags (per user) ----------

export async function listFlags(userId: number) {
  await dbReady;
  await seedFlags(userId);
  return db.select().from(contentFlags).where(eq(contentFlags.userId, userId)).orderBy(asc(contentFlags.sortOrder), asc(contentFlags.id));
}

export async function enabledFlags(userId: number) {
  await dbReady;
  await seedFlags(userId);
  return db
    .select()
    .from(contentFlags)
    .where(and(eq(contentFlags.userId, userId), eq(contentFlags.enabled, true)))
    .orderBy(asc(contentFlags.sortOrder));
}

const seeded = new Set<number>();
async function seedFlags(userId: number) {
  if (seeded.has(userId)) return;
  const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(contentFlags).where(eq(contentFlags.userId, userId));
  if ((r?.n ?? 0) === 0) {
    await db.insert(contentFlags).values(DEFAULT_FLAGS.map((f, i) => ({ ...f, userId, enabled: false, sortOrder: i })));
  }
  seeded.add(userId);
}
