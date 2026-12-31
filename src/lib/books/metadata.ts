/**
 * Book metadata lookup. Open Library first (free, no key), Google Books as fallback.
 */

export type BookMetadata = {
  title: string;
  subtitle?: string | null;
  authors: string[];
  isbn13?: string | null;
  isbn10?: string | null;
  publisher?: string | null;
  publishedYear?: number | null;
  pageCount?: number | null;
  language?: string | null;
  genre?: string | null;
  coverUrl?: string | null;
  description?: string | null;
  format?: "hardcover" | "paperback" | "unknown";
  source: "openlibrary" | "googlebooks";
};

const UA = { "User-Agent": "library-app/0.1 (personal home library)" };

export function normalizeIsbn(raw: string): string | null {
  const s = raw.replace(/[^0-9Xx]/g, "").toUpperCase();
  if (s.length === 10 || s.length === 13) return s;
  return null;
}

export function isbn10to13(isbn10: string): string {
  const core = "978" + isbn10.slice(0, 9);
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(core[i]) * (i % 2 === 0 ? 1 : 3);
  const check = (10 - (sum % 10)) % 10;
  return core + check;
}

function yearFrom(s?: string | null): number | null {
  if (!s) return null;
  const m = s.match(/\d{4}/);
  return m ? Number(m[0]) : null;
}

function formatFrom(s?: string | null): BookMetadata["format"] {
  const t = (s ?? "").toLowerCase();
  if (t.includes("hard")) return "hardcover";
  if (t.includes("paper") || t.includes("soft") || t.includes("mass market")) return "paperback";
  return "unknown";
}

function pickGenre(subjects?: string[] | null): string | null {
  if (!subjects?.length) return null;
  const preferred = [
    "fiction", "science fiction", "fantasy", "mystery", "thriller", "romance", "poetry",
    "biography", "history", "philosophy", "science", "mathematics", "business", "economics",
    "psychology", "religion", "art", "architecture", "design", "cooking", "travel", "children",
    "comics", "graphic novels", "classics", "self-help", "politics", "nature", "technology",
    "computers", "programming", "drama", "literature", "essays", "memoir",
  ];
  const lower = subjects.map((s) => s.toLowerCase());
  for (const p of preferred) {
    const hit = lower.find((s) => s.includes(p));
    if (hit) return p.replace(/\b\w/g, (c) => c.toUpperCase());
  }
  return subjects[0].slice(0, 40);
}

/** "Title: Subtitle" -> "Title"; also drops trailing parentheticals and series markers. */
export function shortTitle(title: string): string {
  return title.split(/\s*[:\u2013\u2014(\[]\s*|\s+-\s+/)[0].trim() || title.trim();
}

/** "Bessel van der Kolk, M.D." -> "Bessel van der Kolk". */
export function cleanAuthor(author: string | null | undefined): string | null {
  if (!author) return null;
  const a = author
    .replace(/,?\s*\b(m\.?d\.?|ph\.?d\.?|d\.?phil\.?|jr\.?|sr\.?|esq\.?|ed\.?|eds\.?|dr\.?)\b\.?$/i, "")
    .replace(/^(dr|prof|professor|sir|rev)\.?\s+/i, "")
    .replace(/\s*\(.*?\)\s*/g, " ")
    .trim();
  return a || null;
}

function surname(author: string | null): string | null {
  if (!author) return null;
  const parts = author.split(/\s+/);
  return parts.length > 1 ? parts[parts.length - 1] : null;
}

/** Some Open Library editions have no linked authors, only "by James A. Michener ; illustrated by X." */
export function authorsFromByStatement(s: string | null | undefined): string[] {
  if (!s) return [];
  const main = s.split(/\s*;\s*/)[0].replace(/^\s*(by|von|par)\s+/i, "").replace(/\.\s*$/, "");
  if (/^(edited|compiled|translated|illustrated|selected|introduction)\b/i.test(main)) return [];
  return main
    .split(/\s*(?:,|\band\b|&)\s*/)
    .map((a) => cleanAuthor(a))
    .filter((a): a is string => Boolean(a));
}

/** Lower-case, unaccented, letters and digits only, for comparing titles and names. */
function norm(s: string): string {
  return s.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
}

/** 3 = the same title, 2 = starts with it ("Title: a novel"), 1 = contains it ("More New Title"), 0 = a different book. */
function titleScore(docTitle: string, wanted: string): number {
  const article = /^(the|a|an|le|la|les|der|die|das|el|los|las) /;
  const d = norm(docTitle).replace(article, "");
  const w = norm(wanted).replace(article, "");
  if (!d || !w) return 0;
  if (d === w) return 3;
  if (d.startsWith(w + " ")) return 2;
  if (d.includes(w)) return 1;
  return 0;
}

/** 2 = the catalogue names the author we were given, 1 = it names nobody (or we have no author), 0 = it names someone else. */
function authorScore(names: string[] | undefined, wanted: string | null): number {
  if (!wanted || !names?.length) return 1;
  const sn = norm(surname(wanted) ?? wanted);
  return sn && names.some((n) => norm(n).includes(sn)) ? 2 : 0;
}

async function getJson<T>(url: string, timeoutMs = 8000): Promise<T | null> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { headers: UA, signal: ctrl.signal });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

// ---------- Open Library ----------

type OLBooksApi = Record<
  string,
  {
    title?: string;
    subtitle?: string;
    authors?: { name: string }[];
    publishers?: { name: string }[];
    publish_date?: string;
    number_of_pages?: number;
    cover?: { small?: string; medium?: string; large?: string };
    identifiers?: { isbn_10?: string[]; isbn_13?: string[] };
    subjects?: { name: string }[];
    physical_format?: string;
    by_statement?: string;
  }
>;

export async function lookupIsbnOpenLibrary(isbn: string): Promise<BookMetadata | null> {
  const data = await getJson<OLBooksApi>(
    `https://openlibrary.org/api/books?bibkeys=ISBN:${isbn}&format=json&jscmd=data`,
  );
  const rec = data?.[`ISBN:${isbn}`];
  if (!rec?.title) return null;
  const isbn13 = rec.identifiers?.isbn_13?.[0] ?? (isbn.length === 13 ? isbn : isbn10to13(isbn));
  const isbn10 = rec.identifiers?.isbn_10?.[0] ?? (isbn.length === 10 ? isbn : null);
  return {
    title: rec.title,
    subtitle: rec.subtitle ?? null,
    authors: rec.authors?.length ? rec.authors.map((a) => a.name) : authorsFromByStatement(rec.by_statement),
    isbn13,
    isbn10,
    publisher: rec.publishers?.[0]?.name ?? null,
    publishedYear: yearFrom(rec.publish_date),
    pageCount: rec.number_of_pages ?? null,
    coverUrl: rec.cover?.large ?? rec.cover?.medium ?? `https://covers.openlibrary.org/b/isbn/${isbn13}-L.jpg`,
    genre: pickGenre(rec.subjects?.map((s) => s.name)),
    format: formatFrom(rec.physical_format),
    source: "openlibrary",
  };
}

type OLSearch = {
  docs?: {
    title?: string;
    subtitle?: string;
    author_name?: string[];
    first_publish_year?: number;
    edition_count?: number;
    isbn?: string[];
    number_of_pages_median?: number;
    cover_i?: number;
    publisher?: string[];
    language?: string[];
    subject?: string[];
  }[];
};

/**
 * Title search. `author` narrows the catalogue query; `authorHint` is who we believe wrote the book
 * even when we do not filter by it (so a hit naming someone else is rejected, not returned).
 * Open Library ranks "More New Tales of the South Pacific" above "Tales of the South Pacific" for
 * that exact title, so hits are scored on title and author match rather than taken in order.
 */
export async function searchOpenLibrary(title: string, author?: string | null, authorHint?: string | null): Promise<BookMetadata | null> {
  const params = new URLSearchParams({
    title,
    limit: "10",
    fields: "title,subtitle,author_name,first_publish_year,edition_count,isbn,number_of_pages_median,cover_i,publisher,language,subject",
  });
  if (author) params.set("author", author);
  const data = await getJson<OLSearch>(`https://openlibrary.org/search.json?${params}`);
  const wantAuthor = author ?? authorHint ?? null;
  const ranked = (data?.docs ?? [])
    .filter((d) => d.title)
    .map((d) => ({ d, t: titleScore(d.title!, title), a: authorScore(d.author_name, wantAuthor) }))
    .filter((x) => x.t > 0 && x.a > 0)
    .sort((x, y) => y.t - x.t || y.a - x.a || Number(Boolean(y.d.isbn?.length)) - Number(Boolean(x.d.isbn?.length)) || (y.d.edition_count ?? 0) - (x.d.edition_count ?? 0));
  const doc = ranked[0]?.d;
  if (!doc?.title) return null;
  const isbn13 = doc.isbn?.find((i) => i.length === 13) ?? null;
  const isbn10 = doc.isbn?.find((i) => i.length === 10) ?? null;
  return {
    title: doc.title.replace(/[,;:\s]+$/, ""),
    subtitle: doc.subtitle ?? null,
    authors: doc.author_name ?? (wantAuthor ? [wantAuthor] : []),
    isbn13,
    isbn10,
    publisher: doc.publisher?.[0] ?? null,
    publishedYear: doc.first_publish_year ?? null,
    pageCount: doc.number_of_pages_median ?? null,
    language: doc.language?.[0] ?? null,
    coverUrl: doc.cover_i ? `https://covers.openlibrary.org/b/id/${doc.cover_i}-L.jpg` : null,
    genre: pickGenre(doc.subject),
    format: "unknown",
    source: "openlibrary",
  };
}

// ---------- Google Books (fallback, no key needed for light use) ----------

type GBooks = {
  items?: {
    volumeInfo?: {
      title?: string;
      subtitle?: string;
      authors?: string[];
      publisher?: string;
      publishedDate?: string;
      description?: string;
      pageCount?: number;
      categories?: string[];
      language?: string;
      industryIdentifiers?: { type: string; identifier: string }[];
      imageLinks?: { thumbnail?: string; small?: string };
    };
  }[];
};

function fromGoogle(item: NonNullable<GBooks["items"]>[number]): BookMetadata | null {
  const v = item.volumeInfo;
  if (!v?.title) return null;
  const ids = v.industryIdentifiers ?? [];
  return {
    title: v.title,
    subtitle: v.subtitle ?? null,
    authors: v.authors ?? [],
    isbn13: ids.find((i) => i.type === "ISBN_13")?.identifier ?? null,
    isbn10: ids.find((i) => i.type === "ISBN_10")?.identifier ?? null,
    publisher: v.publisher ?? null,
    publishedYear: yearFrom(v.publishedDate),
    pageCount: v.pageCount ?? null,
    language: v.language ?? null,
    genre: pickGenre(v.categories),
    coverUrl: (v.imageLinks?.thumbnail ?? v.imageLinks?.small ?? null)?.replace("http://", "https://") ?? null,
    description: v.description ?? null,
    format: "unknown",
    source: "googlebooks",
  };
}

function googleKey(): string {
  return process.env.GOOGLE_BOOKS_API_KEY ? `&key=${process.env.GOOGLE_BOOKS_API_KEY}` : "";
}

export async function lookupIsbnGoogle(isbn: string): Promise<BookMetadata | null> {
  const data = await getJson<GBooks>(`https://www.googleapis.com/books/v1/volumes?q=isbn:${isbn}${googleKey()}`);
  const item = data?.items?.[0];
  return item ? fromGoogle(item) : null;
}

export async function searchGoogle(title: string, author?: string | null): Promise<BookMetadata | null> {
  const q = `intitle:${title}` + (author ? `+inauthor:${author}` : "");
  const data = await getJson<GBooks>(`https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(q)}&maxResults=3${googleKey()}`);
  const item = data?.items?.[0];
  return item ? fromGoogle(item) : null;
}

// ---------- Combined ----------

export async function lookupIsbn(raw: string): Promise<BookMetadata | null> {
  const isbn = normalizeIsbn(raw);
  if (!isbn) return null;
  const [ol, gb] = await Promise.all([lookupIsbnOpenLibrary(isbn), lookupIsbnGoogle(isbn)]);
  if (!ol && !gb) return null;
  // Merge: Open Library wins for identity, Google fills gaps (description, categories, pages).
  const base = ol ?? gb!;
  const other = ol ? gb : null;
  return {
    ...base,
    subtitle: base.subtitle ?? other?.subtitle ?? null,
    authors: base.authors.length ? base.authors : other?.authors ?? [],
    pageCount: base.pageCount ?? other?.pageCount ?? null,
    publisher: base.publisher ?? other?.publisher ?? null,
    publishedYear: base.publishedYear ?? other?.publishedYear ?? null,
    language: base.language ?? other?.language ?? null,
    genre: base.genre ?? other?.genre ?? null,
    description: base.description ?? other?.description ?? null,
    coverUrl: base.coverUrl ?? other?.coverUrl ?? null,
    isbn13: base.isbn13 ?? other?.isbn13 ?? (isbn.length === 13 ? isbn : isbn10to13(isbn)),
    isbn10: base.isbn10 ?? other?.isbn10 ?? (isbn.length === 10 ? isbn : null),
  };
}

export async function searchByTitleAuthor(title: string, author?: string | null): Promise<BookMetadata | null> {
  // Catalogues are picky: try the short title with a cleaned author, then surname only, then title alone.
  const t = shortTitle(title);
  const a = cleanAuthor(author);
  const attempts: [string, string | null][] = [
    [t, a],
    [t, surname(a)],
    [t, null],
  ];
  if (t !== title.trim()) attempts.unshift([title.trim(), a]);
  const seen = new Set<string>();
  let ol: BookMetadata | null = null;
  for (const [tt, aa] of attempts) {
    const key = `${tt}|${aa ?? ""}`;
    if (seen.has(key)) continue;
    seen.add(key);
    ol = await searchOpenLibrary(tt, aa, a);
    if (ol) break;
  }
  if (ol) {
    // Fill gaps with Google if cheap to do so.
    if (!ol.pageCount || !ol.coverUrl) {
      const gb = await searchGoogle(t, a);
      if (gb) {
        ol.pageCount ??= gb.pageCount ?? null;
        ol.coverUrl ??= gb.coverUrl ?? null;
        ol.description ??= gb.description ?? null;
        ol.genre ??= gb.genre ?? null;
      }
    }
    return ol;
  }
  return (await searchGoogle(t, a)) ?? (await searchGoogle(t, null));
}
