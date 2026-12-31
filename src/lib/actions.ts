"use server";

import { and, asc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { refresh, revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { aiUsage, db, dbReady, bookReads, books, contentFlags, libraries, libraryMembers, now, shareLinks, shelves, walls, type FlagResult, type NewBook } from "./db";
import { newShareToken } from "./share-token";
import { allocationInputs, countUnsorted, enabledFlags, visibleToOthers } from "./queries";
import { hasLibraryAccess } from "./members";
import { DEFAULT_OPTIONS, planAllocation, type AllocationOptions, type AllocationPlan } from "./allocation";
import { estimateHeightMm, estimateSpineWidthMm, type Format } from "./books/dimensions";
import { inToMm } from "./units";
import { categorizeBooks } from "./ai/categorize";
import { categoryOf } from "./categories";
import { assessContent } from "./ai/assess-content";
import { reserveAi } from "./ai/budget";
import { deleteWallPhoto } from "./wall-photo";
import { describeApiError, hasAnthropicKey } from "./ai/client";
import {
  createSession,
  destroySession,
  getCurrentLibrary,
  hashPassword,
  inviteCodeMatches,
  LIBRARY_COOKIE,
  signupOpen,
  listLibraries,
  requireLibrary,
  requireUser,
  verifyPassword,
} from "./auth";
import { users } from "./db";

function str(fd: FormData, key: string): string | null {
  const v = fd.get(key);
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t === "" ? null : t;
}
function num(fd: FormData, key: string): number | null {
  const s = str(fd, key);
  if (s == null) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}
/** A form field entered in inches, stored as millimetres. */
function mm(fd: FormData, keyIn: string): number | null {
  const v = num(fd, keyIn);
  return v == null ? null : inToMm(v);
}

function revalidateAll() {
  revalidatePath("/", "layout");
  // Dynamic (uncached) page data only re-renders on the client after refresh().
  refresh();
}

// ---------- Accounts ----------

export type AuthState = { error?: string };

export async function signUp(_prev: AuthState, fd: FormData): Promise<AuthState> {
  if (!signupOpen()) return { error: "Signup is closed." };
  if (!inviteCodeMatches(str(fd, "invite"))) return { error: "That invite code is not valid." };
  await dbReady;
  const email = str(fd, "email")?.toLowerCase();
  const password = str(fd, "password");
  const name = str(fd, "name") ?? "";
  if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { error: "Enter a valid email address." };
  if (!password || password.length < 8) return { error: "Password needs at least 8 characters." };
  const existing = await db.select({ id: users.id }).from(users).where(eq(users.email, email));
  if (existing.length) return { error: "An account with that email already exists. Sign in instead." };
  const [user] = await db.insert(users).values({ email, name, passwordHash: await hashPassword(password) }).returning();
  const [lib] = await db.insert(libraries).values({ ownerId: user.id, name: str(fd, "library") ?? "My library" }).returning();
  await adoptOrphans(user.id, lib.id);
  await createSession(user.id);
  redirect("/");
}

/** Books, walls and usage rows created before accounts existed belong to whoever signs up first. */
async function adoptOrphans(userId: number, libraryId: number) {
  await db.update(books).set({ userId, libraryId }).where(isNull(books.userId));
  await db.update(walls).set({ libraryId }).where(isNull(walls.libraryId));
  await db.update(aiUsage).set({ userId }).where(isNull(aiUsage.userId));
}

export async function logIn(_prev: AuthState, fd: FormData): Promise<AuthState> {
  await dbReady;
  const email = str(fd, "email")?.toLowerCase();
  const password = str(fd, "password") ?? "";
  if (!email) return { error: "Enter your email address." };
  const [user] = await db.select().from(users).where(eq(users.email, email));
  if (!user || !(await verifyPassword(password, user.passwordHash))) return { error: "Email or password is wrong." };
  await createSession(user.id);
  const next = str(fd, "next");
  // Only paths on this site: "//host" and "/\\host" would leave it.
  redirect(next && /^\/(?![/\\])/.test(next) ? next : "/");
}

export async function logOut() {
  await destroySession();
  redirect("/login");
}

// ---------- Libraries ----------

export async function createLibrary(fd: FormData) {
  const user = await requireUser();
  const mine = await listLibraries(user.id);
  const [lib] = await db
    .insert(libraries)
    .values({ ownerId: user.id, name: str(fd, "name") ?? "New library", description: str(fd, "description"), sortOrder: mine.length })
    .returning();
  await switchLibrary(lib.id);
}

export async function updateLibrary(id: number, fd: FormData) {
  const user = await requireUser();
  await db
    .update(libraries)
    .set({ name: str(fd, "name") ?? "Library", description: str(fd, "description") })
    .where(and(eq(libraries.id, id), eq(libraries.ownerId, user.id)));
  revalidateAll();
}

export async function deleteLibrary(id: number) {
  const user = await requireUser();
  const mine = await listLibraries(user.id);
  if (mine.length <= 1 || !mine.some((l) => l.id === id)) return;
  // Walls go with the library (cascade); their photos have to be removed from storage by hand.
  const photos = await db.select({ url: walls.photoUrl }).from(walls).where(eq(walls.libraryId, id));
  await db.delete(libraries).where(and(eq(libraries.id, id), eq(libraries.ownerId, user.id)));
  await Promise.all(photos.map((p) => deleteWallPhoto(p.url)));
  const jar = await cookies();
  jar.delete(LIBRARY_COOKIE);
  revalidateAll();
}

export async function switchLibrary(id: number) {
  const user = await requireUser();
  const mine = await listLibraries(user.id);
  if (!mine.some((l) => l.id === id)) return;
  const jar = await cookies();
  jar.set(LIBRARY_COOKIE, String(id), { httpOnly: true, sameSite: "lax", path: "/", maxAge: 365 * 86400 });
  revalidateAll();
  redirect("/");
}

// ---------- Books ----------

export type AddBookInput = {
  title: string;
  subtitle?: string | null;
  authors: string[];
  illustrator?: string | null;
  isbn13?: string | null;
  isbn10?: string | null;
  publisher?: string | null;
  publishedYear?: number | null;
  pageCount?: number | null;
  language?: string | null;
  genre?: string | null;
  coverUrl?: string | null;
  description?: string | null;
  format?: Format;
  identifiedBy: "isbn" | "photo" | "manual";
  identifyConfidence?: number | null;
  notes?: string | null;
  contentFlags?: FlagResult[] | null;
};

export type AddTarget = "library" | "wishlist";

export type CopyQuery = { title: string; isbn13?: string | null };

/**
 * How many copies of each book are already in the destination: matched by ISBN-13 when there is
 * one, otherwise by title (case-insensitive). Used to warn before a book is added twice.
 */
export async function existingCopies(items: CopyQuery[], target: AddTarget = "library"): Promise<number[]> {
  const { user, library } = await requireLibrary();
  const dest = target === "library" ? eq(books.libraryId, library.id) : isNull(books.libraryId);
  return Promise.all(
    items.map(async (it) => {
      const title = it.title.trim();
      if (!it.isbn13 && !title) return 0;
      const match = it.isbn13 ? eq(books.isbn13, it.isbn13) : sql`lower(${books.title}) = ${title.toLowerCase()}`;
      const [r] = await db
        .select({ n: sql<number>`count(*)::int` })
        .from(books)
        .where(and(eq(books.userId, user.id), dest, match));
      return r?.n ?? 0;
    }),
  );
}

export async function addBooks(
  items: AddBookInput[],
  target: AddTarget = "library",
  allowDuplicates = false,
): Promise<{ added: number; skipped: number }> {
  const { user, library } = await requireLibrary();
  const byAuthor = await authorCategories(user.id);
  let added = 0;
  let skipped = 0;
  for (const it of items) {
    if (!it.title?.trim()) {
      skipped++;
      continue;
    }
    // Skip duplicates by ISBN-13 within the same destination, unless the user confirmed another copy.
    if (it.isbn13 && !allowDuplicates) {
      const dup = await db
        .select({ id: books.id })
        .from(books)
        .where(
          and(
            eq(books.isbn13, it.isbn13),
            eq(books.userId, user.id),
            target === "library" ? eq(books.libraryId, library.id) : isNull(books.libraryId),
          ),
        )
        .limit(1);
      if (dup.length) {
        skipped++;
        continue;
      }
    }
    const format: Format = it.format ?? "unknown";
    const row: NewBook = {
      userId: user.id,
      libraryId: target === "library" ? library.id : null,
      status: target === "library" ? "owned" : "wishlist",
      title: it.title.trim(),
      subtitle: it.subtitle ?? null,
      authors: it.authors.map((a) => a.trim()).filter(Boolean).join("; "),
      illustrator: it.illustrator?.trim() || null,
      isbn13: it.isbn13 ?? null,
      isbn10: it.isbn10 ?? null,
      publisher: it.publisher ?? null,
      publishedYear: it.publishedYear ?? null,
      pageCount: it.pageCount ?? null,
      language: it.language ?? null,
      genre: it.genre ?? null,
      category: byAuthor.get(it.authors[0]?.trim().toLowerCase() ?? "") ?? null,
      coverUrl: it.coverUrl ?? null,
      description: it.description ?? null,
      format,
      spineWidthMm: estimateSpineWidthMm(it.pageCount, format),
      heightMm: estimateHeightMm(format),
      dimensionsSource: "estimated",
      identifiedBy: it.identifiedBy,
      identifyConfidence: it.identifyConfidence ?? null,
      notes: it.notes ?? null,
      contentFlags: it.contentFlags ?? null,
      contentCheckedAt: it.contentFlags ? new Date() : null,
    };
    await db.insert(books).values(row);
    added++;
  }
  revalidateAll();
  return { added, skipped };
}

/**
 * The category each author's books are in, for authors whose books all sit in the same one, so a
 * new book by a known author is sorted as it is added.
 */
async function authorCategories(userId: number): Promise<Map<string, string>> {
  const author = sql<string>`lower(trim(split_part(${books.authors}, ';', 1)))`;
  const rows = await db
    .select({ author, category: sql<string>`min(${books.category})` })
    .from(books)
    .where(and(eq(books.userId, userId), isNotNull(books.category), sql`${books.authors} <> ''`))
    .groupBy(author)
    .having(sql`count(distinct ${books.category}) = 1`);
  return new Map(rows.map((r) => [r.author, r.category]));
}

async function ownBook(id: number) {
  const user = await requireUser();
  const [b] = await db.select().from(books).where(and(eq(books.id, id), eq(books.userId, user.id)));
  if (!b) redirect("/");
  return { user, book: b };
}

export async function updateBook(id: number, fd: FormData) {
  const { user, book: current } = await ownBook(id);
  const format = (str(fd, "format") ?? "unknown") as Format;
  const spine = mm(fd, "spineWidthIn");
  const height = mm(fd, "heightIn");
  const shelfIdRaw = current.libraryId == null ? null : num(fd, "shelfId");
  const shelfChanged = (current.shelfId ?? null) !== (shelfIdRaw ?? null);

  await db
    .update(books)
    .set({
      title: str(fd, "title") ?? "Untitled",
      subtitle: str(fd, "subtitle"),
      authors: str(fd, "authors") ?? "",
      illustrator: str(fd, "illustrator"),
      isbn13: str(fd, "isbn13"),
      publisher: str(fd, "publisher"),
      publishedYear: num(fd, "publishedYear"),
      pageCount: num(fd, "pageCount"),
      language: str(fd, "language"),
      genre: str(fd, "genre"),
      category: categoryOf(str(fd, "category"))?.key ?? null,
      tags: str(fd, "tags"),
      format,
      spineWidthMm: spine ?? estimateSpineWidthMm(num(fd, "pageCount"), format),
      heightMm: height ?? estimateHeightMm(format),
      dimensionsSource: spine != null || height != null ? "measured" : "estimated",
      condition: str(fd, "condition"),
      notes: str(fd, "notes"),
      status: current.libraryId == null ? "wishlist" : (str(fd, "status") ?? "owned"),
      lentTo: str(fd, "lentTo"),
      shelfId: shelfIdRaw,
      shelfPosition: shelfChanged ? (shelfIdRaw == null ? null : await nextPosition(shelfIdRaw)) : undefined,
      updatedAt: now,
    })
    .where(and(eq(books.id, id), eq(books.userId, user.id)));
  revalidateAll();
}

async function nextPosition(shelfId: number): Promise<number> {
  const [r] = await db
    .select({ max: sql<number | null>`max(${books.shelfPosition})` })
    .from(books)
    .where(eq(books.shelfId, shelfId));
  return (r?.max ?? -1) + 1;
}

/** Set the cover from a pasted URL, or clear it. Uploads go through /api/books/[id]/cover. */
export async function setCoverUrl(id: number, fd: FormData) {
  const { user } = await ownBook(id);
  const url = str(fd, "coverUrl");
  if (url && !/^https?:\/\//.test(url)) return;
  await db.update(books).set({ coverUrl: url, updatedAt: now }).where(and(eq(books.id, id), eq(books.userId, user.id)));
  revalidateAll();
}

export async function deleteBook(id: number) {
  const { user, book } = await ownBook(id);
  await db.delete(books).where(and(eq(books.id, id), eq(books.userId, user.id)));
  revalidateAll();
  redirect(book.libraryId == null ? "/wishlist" : "/");
}

export async function unshelveBook(id: number) {
  const { user } = await ownBook(id);
  await db.update(books).set({ shelfId: null, shelfPosition: null }).where(and(eq(books.id, id), eq(books.userId, user.id)));
  revalidateAll();
}

/** Wishlist → a library the user owns (defaults to the current one). */
export async function moveToLibrary(id: number, libraryId?: number | null) {
  const { user } = await ownBook(id);
  const target = libraryId ?? (await getCurrentLibrary(user)).id;
  const mine = await listLibraries(user.id);
  if (!mine.some((l) => l.id === target)) return;
  await db
    .update(books)
    .set({ libraryId: target, status: "owned", shelfId: null, shelfPosition: null, updatedAt: now })
    .where(and(eq(books.id, id), eq(books.userId, user.id)));
  revalidateAll();
}

export async function moveToWishlist(id: number) {
  const { user } = await ownBook(id);
  await db
    .update(books)
    .set({ libraryId: null, status: "wishlist", shelfId: null, shelfPosition: null, updatedAt: now })
    .where(and(eq(books.id, id), eq(books.userId, user.id)));
  revalidateAll();
}

// ---------- Read marks ----------

/**
 * Mark a book as read (or not) for the signed-in person. Works on their own books and on books in a
 * library they were added to; the mark is theirs alone and never touches the book itself.
 *
 * Lists pass reload = false: the button already shows the new state, and any revalidation here would
 * resend the whole list (hundreds of KB) on every tap. The book page passes true so that the list
 * behind it is fresh on the way back.
 */
export async function setBookRead(bookId: number, read: boolean, reload: boolean): Promise<{ ok: boolean }> {
  const user = await requireUser();
  if (!Number.isInteger(bookId)) return { ok: false };
  const [own] = await db.select({ id: books.id }).from(books).where(and(eq(books.id, bookId), eq(books.userId, user.id)));
  if (!own) {
    const [other] = await db.select({ ownerId: books.userId }).from(books).where(and(eq(books.id, bookId), visibleToOthers));
    if (!other || !(await hasLibraryAccess(user.id, other.ownerId))) return { ok: false };
  }
  if (read) await db.insert(bookReads).values({ userId: user.id, bookId }).onConflictDoNothing();
  else await db.delete(bookReads).where(and(eq(bookReads.userId, user.id), eq(bookReads.bookId, bookId)));
  if (reload) revalidateAll();
  return { ok: true };
}

// ---------- Walls & shelves ----------

async function ownWall(id: number) {
  const { library } = await requireLibrary();
  const [w] = await db.select().from(walls).where(and(eq(walls.id, id), eq(walls.libraryId, library.id)));
  if (!w) redirect("/walls");
  return { library, wall: w };
}

async function ownShelf(id: number) {
  const { library } = await requireLibrary();
  const [s] = await db
    .select({ shelf: shelves })
    .from(shelves)
    .innerJoin(walls, eq(shelves.wallId, walls.id))
    .where(and(eq(shelves.id, id), eq(walls.libraryId, library.id)));
  if (!s) redirect("/walls");
  return s.shelf;
}

export async function createWall(fd: FormData) {
  const { library } = await requireLibrary();
  const [count] = await db.select({ n: sql<number>`count(*)::int` }).from(walls).where(eq(walls.libraryId, library.id));
  const [w] = await db
    .insert(walls)
    .values({
      libraryId: library.id,
      name: str(fd, "name") ?? "New wall",
      description: str(fd, "description"),
      widthMm: mm(fd, "widthIn"),
      heightMm: mm(fd, "heightIn"),
      sortOrder: count?.n ?? 0,
    })
    .returning({ id: walls.id });
  const grid = gridFromForm(fd, 0);
  if (grid.length) await insertShelves(w.id, grid, 0);
  revalidateAll();
  redirect(`/walls/${w.id}`);
}

export async function updateWall(id: number, fd: FormData) {
  await ownWall(id);
  await db
    .update(walls)
    .set({
      name: str(fd, "name") ?? "Wall",
      description: str(fd, "description"),
      widthMm: mm(fd, "widthIn"),
      heightMm: mm(fd, "heightIn"),
      sortOrder: num(fd, "sortOrder") ?? 0,
    })
    .where(eq(walls.id, id));
  revalidateAll();
}

/** Drop the wall photo. Uploads go through /api/walls/[id]/photo. */
export async function removeWallPhoto(id: number) {
  const { wall } = await ownWall(id);
  await db.update(walls).set({ photoUrl: null }).where(eq(walls.id, id));
  await deleteWallPhoto(wall.photoUrl);
  revalidateAll();
}

export async function deleteWall(id: number) {
  const { wall } = await ownWall(id);
  await db.delete(walls).where(eq(walls.id, id));
  await deleteWallPhoto(wall.photoUrl);
  revalidateAll();
  redirect("/walls");
}

export type ShelfInput = {
  label: string;
  rowIndex: number;
  colIndex?: number;
  widthMm: number;
  clearanceMm?: number | null;
  depthMm?: number | null;
  /** upright (default); flat: a low cubby where books lie in piles; none: not for books */
  orientation?: "upright" | "flat" | "none";
  section?: string | null;
};

function orientationFromForm(fd: FormData): "upright" | "flat" | "none" {
  const v = str(fd, "orientation");
  return v === "flat" || v === "none" ? v : "upright";
}

/**
 * The shelves of a wall built as a grid: `columns` stacks side by side, each with `rows`
 * shelves of the same width. Labelled "Stack 2 · Shelf 3", numbered from the top left.
 * `firstCol` lets a grid continue to the right of shelves the wall already has.
 */
function gridShelves(opts: { columns: number; rows: number; widthMm: number; clearanceMm?: number | null; depthMm?: number | null }, firstCol = 0): ShelfInput[] {
  const columns = Math.min(50, Math.max(0, Math.floor(opts.columns)));
  const rows = Math.min(50, Math.max(0, Math.floor(opts.rows)));
  if (!columns || !rows || !(opts.widthMm > 0)) return [];
  const out: ShelfInput[] = [];
  for (let c = 0; c < columns; c++) {
    for (let r = 0; r < rows; r++) {
      out.push({
        label: `Stack ${firstCol + c + 1} · Shelf ${r + 1}`,
        rowIndex: r,
        colIndex: firstCol + c,
        widthMm: opts.widthMm,
        clearanceMm: opts.clearanceMm ?? null,
        depthMm: opts.depthMm ?? null,
      });
    }
  }
  return out;
}

/** Grid fields of the new-wall and set-up-grid forms; empty when the layout is not filled in. */
function gridFromForm(fd: FormData, firstCol: number): ShelfInput[] {
  const columns = num(fd, "columns");
  const rows = num(fd, "rows");
  const widthMm = mm(fd, "shelfWidthIn");
  if (!columns || !rows || !widthMm) return [];
  return gridShelves({ columns, rows, widthMm, clearanceMm: mm(fd, "clearanceIn"), depthMm: mm(fd, "depthIn") }, firstCol);
}

async function insertShelves(wallId: number, items: ShelfInput[], firstOrder: number) {
  let order = firstOrder;
  const rows = items
    .filter((s) => s.widthMm > 0)
    .map((s) => ({
      wallId,
      label: s.label || `Row ${s.rowIndex + 1}`,
      rowIndex: s.rowIndex,
      colIndex: s.colIndex ?? 0,
      widthMm: Math.round(s.widthMm),
      clearanceMm: s.clearanceMm ? Math.round(s.clearanceMm) : null,
      depthMm: s.depthMm ? Math.round(s.depthMm) : null,
      orientation: s.orientation ?? "upright",
      section: s.section ?? null,
      sortOrder: order++,
    }));
  if (rows.length) await db.insert(shelves).values(rows);
}

/** Add a whole grid of shelves to an existing wall, to the right of any stacks it already has. */
export async function addShelfGrid(wallId: number, fd: FormData) {
  await ownWall(wallId);
  const [r] = await db
    .select({ n: sql<number>`count(*)::int`, maxCol: sql<number | null>`max(${shelves.colIndex})` })
    .from(shelves)
    .where(eq(shelves.wallId, wallId));
  const firstCol = r?.maxCol == null ? 0 : r.maxCol + 1;
  await insertShelves(wallId, gridFromForm(fd, firstCol), r?.n ?? 0);
  revalidateAll();
}

export async function addShelves(wallId: number, items: ShelfInput[]) {
  await ownWall(wallId);
  const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(shelves).where(eq(shelves.wallId, wallId));
  await insertShelves(wallId, items, r?.n ?? 0);
  revalidateAll();
}

/** Forms count shelves and stacks from 1 (shelf 1 is the top shelf); storage counts from 0. */
function indexFromForm(fd: FormData, key: string): number {
  const n = num(fd, key);
  return n == null ? 0 : Math.max(0, Math.floor(n) - 1);
}

export async function addShelfForm(wallId: number, fd: FormData) {
  const rowIndex = indexFromForm(fd, "shelfNo");
  const colIndex = indexFromForm(fd, "stackNo");
  await addShelves(wallId, [
    {
      label: str(fd, "label") ?? `Stack ${colIndex + 1} · Shelf ${rowIndex + 1}`,
      rowIndex,
      colIndex,
      widthMm: mm(fd, "widthIn") ?? 0,
      clearanceMm: mm(fd, "clearanceIn"),
      depthMm: mm(fd, "depthIn"),
      orientation: orientationFromForm(fd),
      section: str(fd, "section"),
    },
  ]);
}

export async function updateShelf(id: number, fd: FormData) {
  const current = await ownShelf(id);
  const rowIndex = indexFromForm(fd, "shelfNo");
  const colIndex = indexFromForm(fd, "stackNo");
  const typed = str(fd, "label");
  // A label generated for the shelf's old spot ("Stack 2 · Shelf 3") follows it when it is moved; any other label stays.
  const generatedFor = (r: number, c: number) => `Stack ${c + 1} · Shelf ${r + 1}`;
  const label = typed == null || typed === generatedFor(current.rowIndex, current.colIndex) ? generatedFor(rowIndex, colIndex) : typed;
  await db
    .update(shelves)
    .set({
      label,
      rowIndex,
      colIndex,
      widthMm: mm(fd, "widthIn") ?? 0,
      clearanceMm: mm(fd, "clearanceIn"),
      depthMm: mm(fd, "depthIn"),
      orientation: orientationFromForm(fd),
      section: str(fd, "section"),
      sortOrder: num(fd, "sortOrder") ?? 0,
    })
    .where(eq(shelves.id, id));
  revalidateAll();
}

/** Delete every shelf of one stack (column) of a wall. Books on them become unshelved. */
export async function deleteStack(wallId: number, colIndex: number) {
  await ownWall(wallId);
  await db.delete(shelves).where(and(eq(shelves.wallId, wallId), eq(shelves.colIndex, colIndex)));
  revalidateAll();
}

export async function deleteShelf(id: number) {
  await ownShelf(id);
  await db.delete(shelves).where(eq(shelves.id, id));
  revalidateAll();
}

// ---------- Allocation ----------

export async function previewAllocation(opts: Partial<AllocationOptions>): Promise<AllocationPlan> {
  const { library } = await requireLibrary();
  const { books: bs, shelves: ss } = await allocationInputs(library.id);
  return planAllocation(bs, ss, { ...DEFAULT_OPTIONS, ...opts });
}

export async function applyAllocation(plan: AllocationPlan, reflow: boolean) {
  const { library } = await requireLibrary();
  const { shelves: mine } = await allocationInputs(library.id);
  const allowed = new Set(mine.map((s) => s.id));
  const shelfPlans = plan.shelves.filter((s) => allowed.has(s.shelfId));
  if (reflow) {
    const ids = shelfPlans.map((s) => s.shelfId);
    if (ids.length) await db.update(books).set({ shelfId: null, shelfPosition: null }).where(inArray(books.shelfId, ids));
  }
  for (const s of shelfPlans) {
    // One statement per shelf: thousands of single updates would take too long for one request.
    const ids = s.books.map((b) => b.id).filter((id) => Number.isInteger(id));
    if (!ids.length) continue;
    const position = sql`array_position(array[${sql.join(ids.map((id) => sql`${id}::int`), sql`, `)}], ${books.id}) - 1`;
    await db
      .update(books)
      .set({ shelfId: s.shelfId, shelfPosition: position, updatedAt: now })
      .where(and(inArray(books.id, ids), eq(books.libraryId, library.id)));
  }
  revalidateAll();
}

// ---------- Categories ----------

const SORT_BATCH = 60;

/** Sort the next batch of the current library's uncategorised books. The page calls it until none are left. */
export async function sortNextBooks(): Promise<{ sorted: number; remaining: number; error?: string }> {
  const { user, library } = await requireLibrary();
  const next = await db
    .select()
    .from(books)
    .where(and(eq(books.libraryId, library.id), isNull(books.category)))
    .orderBy(asc(books.id))
    .limit(SORT_BATCH);
  if (!next.length) return { sorted: 0, remaining: 0 };
  const fail = async (error: string) => ({ sorted: 0, remaining: await countUnsorted(library.id), error });
  if (!hasAnthropicKey()) return fail("ANTHROPIC_API_KEY is not set.");
  const budget = await reserveAi(user, "categorize");
  if (!budget.ok) return fail(budget.error);
  try {
    const { categories, usage } = await categorizeBooks(next);
    await budget.commit([usage]);
    let sorted = 0;
    for (const key of new Set(categories)) {
      if (!key) continue;
      const ids = next.filter((_, i) => categories[i] === key).map((b) => b.id);
      // Only where still empty: a category set by hand in the meantime wins.
      await db.update(books).set({ category: key }).where(and(inArray(books.id, ids), eq(books.userId, user.id), isNull(books.category)));
      sorted += ids.length;
    }
    const remaining = await countUnsorted(library.id);
    if (!remaining || !sorted) revalidateAll();
    return { sorted, remaining, error: sorted ? undefined : "Some books could not be sorted. Set their category on the book's page." };
  } catch (err) {
    await budget.release(err);
    return fail(describeApiError(err));
  }
}

// ---------- Sharing ----------

export type ShareState = { enabled: boolean; token: string | null };

/**
 * Switch the read-only share link on or off. The first switch-on creates the user's one link;
 * after that the token never changes, so switching back on brings back the same link.
 */
export async function setSharing(on: boolean): Promise<ShareState> {
  const user = await requireUser();
  if (on) {
    const [row] = await db
      .insert(shareLinks)
      .values({ userId: user.id, token: newShareToken(), enabled: true })
      .onConflictDoUpdate({ target: shareLinks.userId, set: { enabled: true, updatedAt: now } })
      .returning({ enabled: shareLinks.enabled, token: shareLinks.token });
    revalidateAll();
    return row;
  }
  const [row] = await db
    .update(shareLinks)
    .set({ enabled: false, updatedAt: now })
    .where(eq(shareLinks.userId, user.id))
    .returning({ enabled: shareLinks.enabled, token: shareLinks.token });
  revalidateAll();
  return row ?? { enabled: false, token: null };
}

// ---------- People ----------

export type MemberState = { error?: string; added?: string };

/** Let someone who already has an account into the signed-in user's books. */
export async function addMember(_prev: MemberState, fd: FormData): Promise<MemberState> {
  const user = await requireUser();
  const email = str(fd, "email")?.toLowerCase();
  if (!email) return { error: "Enter their email address." };
  const [person] = await db.select({ id: users.id, name: users.name }).from(users).where(eq(users.email, email));
  if (!person) return { error: "No account uses that email address." };
  if (person.id === user.id) return { error: "That is your own account." };
  await db.insert(libraryMembers).values({ ownerId: user.id, userId: person.id }).onConflictDoNothing();
  revalidateAll();
  return { added: person.name || email };
}

export async function removeMember(userId: number) {
  const user = await requireUser();
  await db.delete(libraryMembers).where(and(eq(libraryMembers.ownerId, user.id), eq(libraryMembers.userId, userId)));
  revalidateAll();
}

// ---------- Content flags ----------

export async function setFlagEnabled(id: number, enabled: boolean) {
  const user = await requireUser();
  await db.update(contentFlags).set({ enabled }).where(and(eq(contentFlags.id, id), eq(contentFlags.userId, user.id)));
  revalidateAll();
}

export async function addFlag(fd: FormData) {
  const user = await requireUser();
  const label = str(fd, "label");
  const criteria = str(fd, "criteria");
  if (!label || !criteria) return;
  const key = label.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "").slice(0, 40) || `flag-${Date.now()}`;
  const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(contentFlags).where(eq(contentFlags.userId, user.id));
  await db
    .insert(contentFlags)
    .values({ userId: user.id, key, label, criteria, enabled: true, sortOrder: r?.n ?? 0 })
    .onConflictDoNothing();
  revalidateAll();
}

export async function updateFlag(id: number, fd: FormData) {
  const user = await requireUser();
  await db
    .update(contentFlags)
    .set({ label: str(fd, "label") ?? "Flag", criteria: str(fd, "criteria") ?? "" })
    .where(and(eq(contentFlags.id, id), eq(contentFlags.userId, user.id)));
  revalidateAll();
}

export async function deleteFlag(id: number) {
  const user = await requireUser();
  await db.delete(contentFlags).where(and(eq(contentFlags.id, id), eq(contentFlags.userId, user.id)));
  revalidateAll();
}

/** Re-run the content check for one book against the user's enabled flags. */
export async function recheckBook(id: number): Promise<{ ok: boolean; message: string }> {
  const { user, book: b } = await ownBook(id);
  const flags = await enabledFlags(user.id);
  if (!flags.length) return { ok: false, message: "No content flags are switched on in Settings." };
  if (!hasAnthropicKey()) return { ok: false, message: "ANTHROPIC_API_KEY is not set." };
  const budget = await reserveAi(user, "assess");
  if (!budget.ok) return { ok: false, message: budget.error };
  try {
    const { assessments, usage } = await assessContent(
      [{ title: b.title, authors: b.authors.split(";").map((s) => s.trim()).filter(Boolean), isbn13: b.isbn13, publisher: b.publisher, publishedYear: b.publishedYear, genre: b.genre, description: b.description }],
      flags,
    );
    await budget.commit([usage]);
    const a = assessments[0];
    await db.update(books).set({ contentFlags: a.results, contentCheckedAt: now }).where(eq(books.id, id));
    revalidateAll();
    const hits = a.results.filter((r) => r.applies).map((r) => r.label);
    return { ok: true, message: hits.length ? `Flagged: ${hits.join(", ")}` : a.known ? "No flags apply." : "No flags apply, but the book was not well known to the model." };
  } catch (err) {
    await budget.release(err);
    return { ok: false, message: describeApiError(err) };
  }
}
