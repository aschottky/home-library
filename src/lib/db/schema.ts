import { sql } from "drizzle-orm";
import { boolean, index, integer, jsonb, pgTable, primaryKey, real, serial, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";

export const users = pgTable("users", {
  id: serial("id").primaryKey(),
  email: text("email").notNull().unique(),
  name: text("name").notNull().default(""),
  passwordHash: text("password_hash").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const sessions = pgTable("sessions", {
  id: text("id").primaryKey(),
  userId: integer("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** A library belongs to one user. A user can have several (house, office, cabin). */
export const libraries = pgTable("libraries", {
  id: serial("id").primaryKey(),
  ownerId: integer("owner_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  description: text("description"),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** A wall of a library. Holds one or more shelves (rows of shelf space). */
export const walls = pgTable("walls", {
  id: serial("id").primaryKey(),
  libraryId: integer("library_id")
    .notNull()
    .references(() => libraries.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  description: text("description"),
  widthMm: integer("width_mm"),
  heightMm: integer("height_mm"),
  /** A photo of the wall, uploaded to Vercel Blob via /api/walls/[id]/photo. */
  photoUrl: text("photo_url"),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** One run of shelf: a horizontal span books stand on. rowIndex 0 is the top row. */
export const shelves = pgTable("shelves", {
  id: serial("id").primaryKey(),
  wallId: integer("wall_id")
    .notNull()
    .references(() => walls.id, { onDelete: "cascade" }),
  label: text("label").notNull(),
  rowIndex: integer("row_index").notNull().default(0),
  colIndex: integer("col_index").notNull().default(0),
  widthMm: integer("width_mm").notNull(),
  clearanceMm: integer("clearance_mm"),
  depthMm: integer("depth_mm"),
  /** upright: books stand on their tails; flat: a low cubby where books lie in piles; none: not for books (countertop, cabinet). */
  orientation: text("orientation").notNull().default("upright"),
  section: text("section"),
  sortOrder: integer("sort_order").notNull().default(0),
});

export const books = pgTable("books", {
  id: serial("id").primaryKey(),
  userId: integer("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  /** Null while the book is on the wishlist; set when it joins a library. */
  libraryId: integer("library_id").references(() => libraries.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  subtitle: text("subtitle"),
  /** Authors joined with "; " */
  authors: text("authors").notNull().default(""),
  illustrator: text("illustrator"),
  isbn13: text("isbn13"),
  isbn10: text("isbn10"),
  publisher: text("publisher"),
  publishedYear: integer("published_year"),
  pageCount: integer("page_count"),
  language: text("language"),
  genre: text("genre"),
  /** Shelf section, a key from lib/categories.ts; null until sorted. */
  category: text("category"),
  /** Comma separated free-form tags */
  tags: text("tags"),
  coverUrl: text("cover_url"),
  description: text("description"),
  /** hardcover | paperback | unknown */
  format: text("format").notNull().default("unknown"),
  spineWidthMm: real("spine_width_mm"),
  heightMm: real("height_mm"),
  /** measured | estimated */
  dimensionsSource: text("dimensions_source").notNull().default("estimated"),
  condition: text("condition"),
  notes: text("notes"),
  /** owned | lent | wishlist | lost */
  status: text("status").notNull().default("owned"),
  lentTo: text("lent_to"),
  shelfId: integer("shelf_id").references(() => shelves.id, { onDelete: "set null" }),
  /** 0-based position from the left on the shelf */
  shelfPosition: integer("shelf_position"),
  /** isbn | photo | manual */
  identifiedBy: text("identified_by").notNull().default("manual"),
  identifyConfidence: real("identify_confidence"),
  /** Content check results for the enabled flags, see FlagResult */
  contentFlags: jsonb("content_flags").$type<FlagResult[]>(),
  contentCheckedAt: timestamp("content_checked_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * A read-only link to a user's books at /s/<token>. One per user. Switching sharing off keeps the
 * token, so switching it back on reuses the same link; the public page only answers while enabled.
 */
export const shareLinks = pgTable("share_links", {
  id: serial("id").primaryKey(),
  userId: integer("user_id")
    .notNull()
    .unique()
    .references(() => users.id, { onDelete: "cascade" }),
  /** 144 random bits, base64url. See src/lib/share-token.ts. */
  token: text("token").notNull().unique(),
  enabled: boolean("enabled").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * People the owner lets into their books. A member signs in with their own account, sees the same
 * details as the share page and keeps their own read marks; they can change nothing else.
 */
export const libraryMembers = pgTable(
  "library_members",
  {
    ownerId: integer("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.ownerId, t.userId] }), index("library_members_user_idx").on(t.userId)],
);

/** One row per person per book they have read. No row means not read. */
export const bookReads = pgTable(
  "book_reads",
  {
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    bookId: integer("book_id")
      .notNull()
      .references(() => books.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.bookId] }), index("book_reads_book_idx").on(t.bookId)],
);

export const now = sql`now()`;

export type User = typeof users.$inferSelect;
export type Library = typeof libraries.$inferSelect;
export type Wall = typeof walls.$inferSelect;
export type Shelf = typeof shelves.$inferSelect;
export type Book = typeof books.$inferSelect;
export type NewBook = typeof books.$inferInsert;
export type NewShelf = typeof shelves.$inferInsert;
export type ShareLink = typeof shareLinks.$inferSelect;

/** Content flags the household wants to be warned about. Only enabled flags are checked. */
export const contentFlags = pgTable(
  "content_flags",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    label: text("label").notNull(),
    /** What counts for this flag, shown to the reviewer model. */
    criteria: text("criteria").notNull(),
    enabled: boolean("enabled").notNull().default(false),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [uniqueIndex("content_flags_user_key").on(t.userId, t.key)],
);

export type ContentFlag = typeof contentFlags.$inferSelect;

/** One flag's verdict for a book, stored as JSON on the book. */
export type FlagResult = {
  key: string;
  label: string;
  applies: boolean;
  confidence: number;
  note: string;
};

/** One row per Claude call, for cost tracking. */
export const aiUsage = pgTable("ai_usage", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").references(() => users.id, { onDelete: "set null" }),
  feature: text("feature").notNull(),
  model: text("model").notNull(),
  effort: text("effort"),
  thinking: text("thinking").notNull().default("adaptive"),
  inputTokens: integer("input_tokens").notNull(),
  outputTokens: integer("output_tokens").notNull(),
  cacheReadTokens: integer("cache_read_tokens").notNull().default(0),
  cacheWriteTokens: integer("cache_write_tokens").notNull().default(0),
  costUsd: real("cost_usd").notNull(),
  durationMs: integer("duration_ms").notNull(),
  items: integer("items").notNull().default(1),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
