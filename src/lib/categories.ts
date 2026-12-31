/**
 * The sections of the library: who reaches for the book, not a library-science genre. Each book has
 * at most one (books.category). Shared by the server and the browser: no imports.
 */
export type CategoryKey =
  | "picture"
  | "early-reader"
  | "chapter"
  | "german"
  | "faith"
  | "christian-fiction"
  | "mystery"
  | "romance"
  | "fiction"
  | "history"
  | "home";

export type Category = {
  key: CategoryKey;
  label: string;
  /** What belongs here; also told to the model that sorts new books. */
  about: string;
  /** Where the planner puts it: low shelves for small children, the top shelves, or whole stacks. */
  place: "low" | "high" | "any";
  color: string;
  /** Spine width to assume when a book has neither a measurement nor a page count. */
  spineMm: number;
};

/** In the order the planner hands out shelves. */
export const CATEGORIES: readonly Category[] = [
  { key: "picture", label: "Picture books", about: "English picture books, board books, activity books and Bible storybooks for small children, meant to be read aloud or looked at", place: "low", color: "#d97706", spineMm: 9 },
  { key: "early-reader", label: "Early readers", about: "English books made for children learning to read: Beginner Books, I Can Read, Step into Reading, Ready-to-Read, levelled and phonics readers", place: "low", color: "#ca8a04", spineMm: 6 },
  { key: "chapter", label: "Kids' chapter books", about: "English novels, series, story collections and nonfiction for children and teenagers who read on their own", place: "low", color: "#65a30d", spineMm: 14 },
  { key: "german", label: "German books", about: "Any book in German, for children or adults", place: "low", color: "#0d9488", spineMm: 8 },
  { key: "romance", label: "Romance and romantic suspense", about: "Adult romance and romantic suspense, except Christian fiction", place: "high", color: "#db2777", spineMm: 24 },
  { key: "mystery", label: "Mystery and thriller", about: "Adult mysteries, crime novels, thrillers and spy novels", place: "any", color: "#475569", spineMm: 26 },
  { key: "fiction", label: "Classics and general fiction", about: "Other adult novels, classics, historical fiction, short stories, plays, poetry and essays", place: "any", color: "#7c3aed", spineMm: 28 },
  { key: "christian-fiction", label: "Christian fiction", about: "Adult and teen novels by Christian authors or from Christian publishers, whatever the plot", place: "any", color: "#2563eb", spineMm: 24 },
  { key: "faith", label: "Faith and Bible study", about: "Bibles, commentaries, devotionals, theology and Christian living for adults", place: "any", color: "#0891b2", spineMm: 20 },
  { key: "history", label: "History, politics and biography", about: "Adult history, politics, current affairs, travel accounts, biography and memoir", place: "any", color: "#b91c1c", spineMm: 28 },
  { key: "home", label: "Home, school and how-to", about: "Cooking, health, parenting, money, business, crafts, gardening, homeschool, reference, music and other practical books", place: "any", color: "#92400e", spineMm: 20 },
];

const BY_KEY = new Map<string, Category>(CATEGORIES.map((c) => [c.key, c]));

export function categoryOf(key: string | null | undefined): Category | null {
  return (key && BY_KEY.get(key)) || null;
}

export function categoryLabel(key: string | null | undefined): string {
  return categoryOf(key)?.label ?? "No category yet";
}

/** A category from a shelf's section: its key, or its label typed by hand. */
export function categoryFromSection(section: string | null | undefined): Category | null {
  const s = section?.trim().toLowerCase();
  if (!s) return null;
  return CATEGORIES.find((c) => c.key === s || c.label.toLowerCase() === s) ?? null;
}
