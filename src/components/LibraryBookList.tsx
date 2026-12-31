"use client";

import Link from "next/link";
import { useDeferredValue, useEffect, useMemo, useState } from "react";
import { CATEGORIES, categoryOf } from "@/lib/categories";
import FlagBadges from "@/components/FlagBadges";
import { ReadButton, ReadFilter, useReadMarks, type ReadFilterValue } from "@/components/ReadMarks";
import type { FlagResult } from "@/lib/db/schema";

const PAGE = 50;

/** The slim row the Library page sends to the browser: enough to show the card and to search. */
export type LibraryRow = {
  id: number;
  title: string;
  subtitle: string | null;
  authors: string | null;
  illustrator: string | null;
  isbn13: string | null;
  isbn10: string | null;
  genre: string | null;
  category: string | null;
  coverUrl: string | null;
  status: string;
  contentFlags: FlagResult[] | null;
  shelfLabel: string | null;
  wallName: string | null;
  /** Whether the signed-in user has marked it as read. */
  read: boolean;
};

/** Lower-cased text a book matches on (title, subtitle, authors, illustrator, genre) and its ISBNs. */
function haystack(b: LibraryRow): { text: string; isbn: string } {
  return {
    text: [b.title, b.subtitle, b.authors, b.illustrator, b.genre].filter(Boolean).join(" ").toLowerCase(),
    isbn: [b.isbn13, b.isbn10].filter(Boolean).join(" ").toLowerCase(),
  };
}

/**
 * The owner's book list with search-as-you-type. Filtering runs in the browser on every keystroke
 * (no round trip); the query is mirrored into ?q= so coming back from a book keeps the search.
 * Renders 50 at a time.
 */
export default function LibraryBookList({ rows, libraryName, initialQuery }: { rows: LibraryRow[]; libraryName: string; initialQuery: string }) {
  const [q, setQ] = useState(initialQuery);
  const [shown, setShown] = useState(PAGE);
  const [filter, setFilter] = useState<ReadFilterValue>("all");
  const [category, setCategory] = useState("");
  const marks = useReadMarks(rows);
  const query = useDeferredValue(q);
  const index = useMemo(() => rows.map(haystack), [rows]);

  useEffect(() => {
    const url = new URL(window.location.href);
    if (query.trim()) url.searchParams.set("q", query);
    else url.searchParams.delete("q");
    window.history.replaceState(window.history.state, "", url);
  }, [query]);

  const matches = useMemo(() => {
    const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
    if (!terms.length) return rows;
    const digits = query.replace(/[\s-]/g, "").toLowerCase();
    const isbnLike = /^\d{3,}[\dx]?$/.test(digits);
    return rows.filter((_, i) => {
      const h = index[i];
      if (isbnLike && h.isbn.includes(digits)) return true;
      return terms.every((t) => h.text.includes(t));
    });
  }, [rows, index, query]);

  const filtered = matches.filter(
    (b) =>
      (filter === "all" || marks.isRead(b.id, b.read) === (filter === "read")) &&
      (category === "" || (category === "none" ? !categoryOf(b.category) : b.category === category)),
  );
  const visible = filtered.slice(0, shown);
  const searching = query.trim() !== "" || filter !== "all" || category !== "";

  return (
    <div className="space-y-3">
      <input
        type="search"
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setShown(PAGE);
        }}
        placeholder="Search title, author, ISBN, genre"
        className="input"
        aria-label="Search books"
        autoComplete="off"
      />
      {rows.length > 0 && (
        <ReadFilter
          value={filter}
          onChange={(v) => {
            setFilter(v);
            setShown(PAGE);
          }}
        />
      )}
      {rows.length > 0 && (
        <select
          value={category}
          onChange={(e) => {
            setCategory(e.target.value);
            setShown(PAGE);
          }}
          className="input"
          aria-label="Category"
        >
          <option value="">All categories</option>
          {CATEGORIES.map((c) => (
            <option key={c.key} value={c.key}>
              {c.label}
            </option>
          ))}
          <option value="none">No category yet</option>
        </select>
      )}
      {marks.error && <p className="text-sm text-red-600" role="alert">{marks.error}</p>}
      {searching && (
        <p className="text-xs text-muted" role="status">
          {`${filtered.length.toLocaleString()} of ${rows.length.toLocaleString()} book${rows.length === 1 ? "" : "s"} match`}
        </p>
      )}
      {filtered.length === 0 ? (
        <div className="card text-sm text-muted">{searching ? "No books match." : `No books in ${libraryName} yet. Tap Scan to add your first ones.`}</div>
      ) : (
        <ul className="space-y-2">
          {visible.map((b) => (
            <li key={b.id} className="relative">
              <Link href={`/books/${b.id}`} className="card flex gap-3 pb-12 hover:border-accent">
                {b.coverUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={b.coverUrl} alt="" loading="lazy" className="h-20 w-14 flex-none rounded object-cover bg-border" />
                ) : (
                  <div className="h-20 w-14 flex-none rounded bg-border" />
                )}
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium">{b.title}</div>
                  <div className="truncate text-sm text-muted">{b.authors || "Unknown author"}</div>
                  <div className="mt-1 flex flex-wrap gap-1">
                    {(categoryOf(b.category)?.label ?? b.genre) && <span className="badge">{categoryOf(b.category)?.label ?? b.genre}</span>}
                    {b.shelfLabel ? (
                      <span className="badge border-accent text-accent">
                        {b.wallName} · {b.shelfLabel}
                      </span>
                    ) : (
                      <span className="badge">unshelved</span>
                    )}
                    {b.status !== "owned" && <span className="badge">{b.status}</span>}
                  </div>
                  <FlagBadges results={b.contentFlags} />
                </div>
              </Link>
              {/* Beside the link, not inside it: a tap here must not open the book. */}
              <div className="absolute bottom-3 right-3">
                <ReadButton title={b.title} read={marks.isRead(b.id, b.read)} onToggle={(v) => marks.setRead(b.id, v)} />
              </div>
            </li>
          ))}
        </ul>
      )}
      {filtered.length > shown && (
        <button type="button" className="btn w-full" onClick={() => setShown((n) => n + PAGE)}>
          Show more ({(filtered.length - shown).toLocaleString()} left)
        </button>
      )}
    </div>
  );
}
