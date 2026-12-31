"use client";

import { useDeferredValue, useMemo, useState } from "react";
import { ReadButton, ReadFilter, useReadMarks, type ReadFilterValue } from "@/components/ReadMarks";
import type { SharedBook } from "@/lib/queries";

const PAGE = 50;

/** Lower-cased text a book matches on: title, subtitle, authors, illustrator and both ISBNs. */
function haystack(b: SharedBook): { text: string; isbn: string } {
  return {
    text: [b.title, b.subtitle, b.authors, b.illustrator].filter(Boolean).join(" ").toLowerCase(),
    isbn: [b.isbn13, b.isbn10].filter(Boolean).join(" "),
  };
}

/**
 * Client-side searchable list of someone else's books. Read-only, except that a signed-in member
 * (canMark) gets a read button per book for their own marks. Renders 50 at a time.
 */
export default function SharedBookList({ books, canMark = false }: { books: SharedBook[]; canMark?: boolean }) {
  const [q, setQ] = useState("");
  const [shown, setShown] = useState(PAGE);
  const [filter, setFilter] = useState<ReadFilterValue>("all");
  const marks = useReadMarks(books);
  const isRead = (b: SharedBook) => b.mark != null && marks.isRead(b.mark.id, b.mark.read);
  const query = useDeferredValue(q);
  const index = useMemo(() => books.map(haystack), [books]);

  const matches = useMemo(() => {
    const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
    if (!terms.length) return books;
    const digits = query.replace(/[\s-]/g, "");
    const isbnLike = /^\d{3,}[\dx]?$/i.test(digits);
    return books.filter((_, i) => {
      const h = index[i];
      if (isbnLike && h.isbn.toLowerCase().includes(digits.toLowerCase())) return true;
      return terms.every((t) => h.text.includes(t));
    });
  }, [books, index, query]);

  const filtered = filter === "all" ? matches : matches.filter((b) => isRead(b) === (filter === "read"));
  const visible = filtered.slice(0, shown);

  return (
    <div className="space-y-3">
      <input
        type="search"
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setShown(PAGE);
        }}
        placeholder="Search title, author or ISBN"
        className="input"
        aria-label="Search books"
        autoComplete="off"
      />
      {canMark && (
        <ReadFilter
          value={filter}
          onChange={(v) => {
            setFilter(v);
            setShown(PAGE);
          }}
        />
      )}
      {marks.error && <p className="text-sm text-red-600" role="alert">{marks.error}</p>}
      <p className="text-xs text-muted" role="status">
        {query.trim() || filter !== "all"
          ? `${filtered.length.toLocaleString()} of ${books.length.toLocaleString()} book${books.length === 1 ? "" : "s"} match`
          : `${books.length.toLocaleString()} book${books.length === 1 ? "" : "s"}`}
      </p>
      {filtered.length === 0 ? (
        <div className="card text-sm text-muted">{books.length ? "No books match." : "No books here yet."}</div>
      ) : (
        <ul className="space-y-2">
          {visible.map((b, i) => (
            <li key={b.mark?.id ?? `${b.isbn13 ?? b.isbn10 ?? ""}|${b.title}|${i}`}>
              <BookCard book={b}>
                {b.mark && <ReadButton title={b.title} read={isRead(b)} onToggle={(v) => marks.setRead(b.mark!.id, v)} />}
              </BookCard>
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

function BookCard({ book: b, children }: { book: SharedBook; children?: React.ReactNode }) {
  const facts = [
    b.publishedYear,
    b.publisher,
    b.pageCount ? `${b.pageCount} pages` : null,
    b.format !== "unknown" ? b.format : null,
    b.language,
  ].filter(Boolean);
  const isbn = b.isbn13 ?? b.isbn10;
  return (
    <article className="card flex gap-3">
      {b.coverUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={b.coverUrl} alt="" loading="lazy" referrerPolicy="no-referrer" className="h-24 w-16 flex-none rounded object-cover bg-border" />
      ) : (
        <div className="h-24 w-16 flex-none rounded bg-border" />
      )}
      <div className="min-w-0 flex-1">
        <h2 className="font-medium leading-snug">{b.title}</h2>
        {b.subtitle && <p className="text-sm leading-snug text-muted">{b.subtitle}</p>}
        <p className="text-sm">{b.authors ? b.authors.split(/;\s*/).join(", ") : "Unknown author"}</p>
        {b.illustrator && <p className="text-xs text-muted">Illustrated by {b.illustrator}</p>}
        {facts.length > 0 && <p className="mt-1 text-xs text-muted">{facts.join(" · ")}</p>}
        <div className="mt-1 flex flex-wrap items-center gap-1">
          {b.genre && <span className="badge">{b.genre}</span>}
          {isbn && <span className="text-xs text-muted">ISBN {isbn}</span>}
        </div>
        {b.description && (
          <details className="mt-1 text-sm">
            <summary className="cursor-pointer text-xs text-accent">About this book</summary>
            <p className="mt-1 whitespace-pre-line text-muted">{b.description}</p>
          </details>
        )}
        {children && <div className="mt-2 flex justify-end">{children}</div>}
      </div>
    </article>
  );
}
