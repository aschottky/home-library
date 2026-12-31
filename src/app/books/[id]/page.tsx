import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { deleteBook, moveToLibrary, moveToWishlist, unshelveBook, updateBook } from "@/lib/actions";
import { getCurrentLibrary, listLibraries, requireUser } from "@/lib/auth";
import { CATEGORIES } from "@/lib/categories";
import { effectiveHeight, effectiveSpineWidth } from "@/lib/books/dimensions";
import { getBook, isBookRead, listShelvesFlat } from "@/lib/queries";
import FlagBadges from "@/components/FlagBadges";
import { BookReadToggle } from "@/components/ReadMarks";
import RecheckButton from "@/components/RecheckButton";
import CoverEditor from "@/components/CoverEditor";
import { fmtIn, inValue } from "@/lib/units";

export default function BookPage(props: PageProps<"/books/[id]">) {
  return (
    <Suspense fallback={<div className="card text-sm text-muted">Loading…</div>}>
      <BookDetail params={props.params} />
    </Suspense>
  );
}

async function BookDetail({ params }: { params: PageProps<"/books/[id]">["params"] }) {
  const { id } = await params;
  const bookId = Number(id);
  if (!Number.isFinite(bookId)) notFound();
  const user = await requireUser();
  const [row, current, mine, read] = await Promise.all([
    getBook(user.id, bookId),
    getCurrentLibrary(user),
    listLibraries(user.id),
    isBookRead(user.id, bookId),
  ]);
  if (!row) notFound();
  const { book, shelfLabel, wallName } = row;
  const onWishlist = book.libraryId == null;
  const bookLibrary = mine.find((l) => l.id === book.libraryId);
  const shelfOptions = onWishlist ? [] : await listShelvesFlat(book.libraryId!);
  const update = updateBook.bind(null, book.id);
  const remove = deleteBook.bind(null, book.id);
  const unshelve = unshelveBook.bind(null, book.id);

  return (
    <div className="space-y-4">
      <Link href={onWishlist ? "/wishlist" : "/"} className="text-sm text-muted">
        ← {onWishlist ? "Wishlist" : bookLibrary?.name ?? "Library"}
      </Link>
      <div className="flex gap-4">
        {book.coverUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={book.coverUrl} alt="" className="h-40 w-28 flex-none rounded-lg bg-border object-cover shadow" />
        ) : (
          <div className="h-40 w-28 flex-none rounded-lg bg-border" />
        )}
        <div className="min-w-0">
          <h1 className="text-xl font-semibold leading-tight">{book.title}</h1>
          {book.subtitle && <p className="text-sm text-muted">{book.subtitle}</p>}
          <p className="mt-1">{book.authors || "Unknown author"}</p>
          {book.illustrator && <p className="text-sm text-muted">Illustrated by {book.illustrator}</p>}
          <div className="mt-2 flex flex-wrap gap-1">
            {onWishlist ? (
              <span className="badge border-amber-500 text-amber-600">⭐ wishlist</span>
            ) : bookLibrary && bookLibrary.id !== current.id ? (
              <span className="badge">in {bookLibrary.name}</span>
            ) : null}
            {onWishlist ? null : shelfLabel ? (
              <span className="badge border-accent text-accent">
                {wallName} · {shelfLabel} · pos {(book.shelfPosition ?? 0) + 1}
              </span>
            ) : (
              <span className="badge">unshelved</span>
            )}
            <span className="badge">
              {fmtIn(effectiveSpineWidth(book), "")} × {fmtIn(effectiveHeight(book))} {book.dimensionsSource === "estimated" ? "(est.)" : ""}
            </span>
            <span className="badge">via {book.identifiedBy}</span>
          </div>
          <div className="mt-2">
            <FlagBadges results={book.contentFlags} showNotes />
          </div>
          <div className="mt-2">
            <BookReadToggle id={book.id} title={book.title} read={read} />
          </div>
        </div>
      </div>

      {onWishlist ? (
        <div className="card space-y-2 text-sm">
          <div className="font-medium">Bought it? Move it into a library</div>
          <div className="flex flex-wrap gap-2">
            {mine.map((l) => (
              <form key={l.id} action={moveToLibrary.bind(null, book.id, l.id)}>
                <button className={`btn ${l.id === current.id ? "btn-primary" : ""}`}>→ {l.name}</button>
              </form>
            ))}
          </div>
        </div>
      ) : (
        <form action={moveToWishlist.bind(null, book.id)} className="text-right">
          <button className="text-xs text-muted underline">Move back to wishlist</button>
        </form>
      )}

      <div className="card flex items-center justify-between gap-3 text-sm">
        <span className="text-muted">
          Content check:{" "}
          {book.contentCheckedAt ? `done ${new Date(book.contentCheckedAt).toLocaleDateString()}` : "not run"}
        </span>
        <RecheckButton id={book.id} />
      </div>

      <CoverEditor bookId={book.id} coverUrl={book.coverUrl} />

      <form key={String(book.updatedAt)} action={update} className="card space-y-3">
        <Field label="Title" name="title" defaultValue={book.title} required />
        <Field label="Subtitle" name="subtitle" defaultValue={book.subtitle} />
        <Field label="Authors (separate with ;)" name="authors" defaultValue={book.authors} />
        <Field label="Illustrator" name="illustrator" defaultValue={book.illustrator} />
        <div className="grid grid-cols-2 gap-3">
          <Field label="ISBN-13" name="isbn13" defaultValue={book.isbn13} />
          <Field label="Year" name="publishedYear" type="number" defaultValue={book.publishedYear} />
          <Field label="Publisher" name="publisher" defaultValue={book.publisher} />
          <Field label="Pages" name="pageCount" type="number" defaultValue={book.pageCount} />
          <Field label="Genre" name="genre" defaultValue={book.genre} />
          <Field label="Language" name="language" defaultValue={book.language} />
          <Field label="Tags" name="tags" defaultValue={book.tags} />
          <Field label="Condition" name="condition" defaultValue={book.condition} />
        </div>
        <label className="block">
          <span className="label">Category (which section of the library)</span>
          <select name="category" defaultValue={book.category ?? ""} className="input">
            <option value="">No category yet</option>
            {CATEGORIES.map((c) => (
              <option key={c.key} value={c.key}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
        <div className="grid grid-cols-3 gap-3">
          <div>
            <label className="label">Format</label>
            <select name="format" defaultValue={book.format} className="input">
              <option value="unknown">Unknown</option>
              <option value="hardcover">Hardcover</option>
              <option value="paperback">Paperback</option>
            </select>
          </div>
          <Field label="Spine in" name="spineWidthIn" type="number" step="0.05" defaultValue={book.dimensionsSource === "measured" ? inValue(book.spineWidthMm) : null} placeholder={inValue(effectiveSpineWidth(book))} />
          <Field label="Height in" name="heightIn" type="number" step="0.1" defaultValue={book.dimensionsSource === "measured" ? inValue(book.heightMm) : null} placeholder={inValue(effectiveHeight(book))} />
        </div>
        {!onWishlist && (
          <>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="label">Status</label>
                <select name="status" defaultValue={book.status} className="input">
                  <option value="owned">Owned</option>
                  <option value="lent">Lent out</option>
                  <option value="lost">Lost</option>
                </select>
              </div>
              <Field label="Lent to" name="lentTo" defaultValue={book.lentTo} />
            </div>
            <div>
              <label className="label">Location</label>
              <select name="shelfId" defaultValue={book.shelfId ?? ""} className="input">
                <option value="">Unshelved</option>
                {shelfOptions.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.wallName} · {s.label}
                  </option>
                ))}
              </select>
            </div>
          </>
        )}
        <div>
          <label className="label">Notes</label>
          <textarea name="notes" defaultValue={book.notes ?? ""} className="input" rows={3} />
        </div>
        <button className="btn btn-primary w-full">Save</button>
      </form>

      <div className="flex gap-2">
        {book.shelfId != null && (
          <form action={unshelve}>
            <button className="btn">Unshelve</button>
          </form>
        )}
        <form action={remove} className="ml-auto">
          <button className="btn btn-danger">Delete book</button>
        </form>
      </div>
    </div>
  );
}

function Field({
  label,
  name,
  defaultValue,
  type = "text",
  required,
  placeholder,
  step,
}: {
  label: string;
  name: string;
  defaultValue?: string | number | null;
  type?: string;
  required?: boolean;
  placeholder?: string;
  step?: string;
}) {
  return (
    <div>
      <label className="label">{label}</label>
      <input name={name} type={type} step={step} inputMode={step ? "decimal" : undefined} defaultValue={defaultValue ?? ""} required={required} placeholder={placeholder} className="input" />
    </div>
  );
}
