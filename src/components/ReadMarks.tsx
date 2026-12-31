"use client";

import { useState } from "react";
import { setBookRead } from "@/lib/actions";

const NONE: ReadonlyMap<number, boolean> = new Map();

/**
 * Read marks changed since the server sent `source`. Each tap shows at once and is saved in the
 * background; a failed save puts the button back. New data from the server replaces the changes.
 * reload: have the server refresh every page after a save (see setBookRead).
 */
export function useReadMarks(source: unknown, reload = false) {
  const [changed, setChanged] = useState<{ source: unknown; marks: ReadonlyMap<number, boolean> }>({ source, marks: NONE });
  const [error, setError] = useState<string | null>(null);
  const marks = changed.source === source ? changed.marks : NONE;

  const put = (id: number, read: boolean) =>
    setChanged((c) => ({ source, marks: new Map(c.source === source ? c.marks : NONE).set(id, read) }));

  const setRead = async (id: number, read: boolean) => {
    setError(null);
    put(id, read);
    const ok = await setBookRead(id, read, reload).then(
      (r) => r?.ok ?? false,
      () => false,
    );
    if (!ok) {
      put(id, !read);
      setError("Could not save that. Try again.");
    }
  };

  return { isRead: (id: number, fromServer: boolean) => marks.get(id) ?? fromServer, setRead, error };
}

export function ReadButton({ title, read, onToggle }: { title: string; read: boolean; onToggle: (read: boolean) => void }) {
  return (
    <button
      type="button"
      aria-pressed={read}
      aria-label={`Read: ${title}`}
      onClick={() => onToggle(!read)}
      className={`btn min-h-9 px-3 py-1 text-xs ${read ? "btn-primary" : ""}`}
    >
      {read ? "✓ Read" : "Mark as read"}
    </button>
  );
}

/** The read button on a single book's page. */
export function BookReadToggle({ id, title, read }: { id: number; title: string; read: boolean }) {
  const marks = useReadMarks(read, true);
  return (
    <>
      <ReadButton title={title} read={marks.isRead(id, read)} onToggle={(v) => marks.setRead(id, v)} />
      {marks.error && <p className="mt-1 text-sm text-red-600" role="alert">{marks.error}</p>}
    </>
  );
}

export type ReadFilterValue = "all" | "read" | "unread";
const FILTERS: { value: ReadFilterValue; label: string }[] = [
  { value: "all", label: "All" },
  { value: "read", label: "Read" },
  { value: "unread", label: "Not read" },
];

export function ReadFilter({ value, onChange }: { value: ReadFilterValue; onChange: (v: ReadFilterValue) => void }) {
  return (
    <div className="flex gap-2" role="group" aria-label="Show books">
      {FILTERS.map((f) => (
        <button
          key={f.value}
          type="button"
          aria-pressed={value === f.value}
          onClick={() => onChange(f.value)}
          className={`btn flex-1 px-2 py-1.5 text-xs ${value === f.value ? "btn-primary" : ""}`}
        >
          {f.label}
        </button>
      ))}
    </div>
  );
}
