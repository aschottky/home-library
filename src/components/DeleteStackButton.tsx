"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { deleteStack } from "@/lib/actions";

/** Removes a whole stack (column) of shelves after a confirmation. */
export default function DeleteStackButton({ wallId, colIndex, shelfCount, bookCount }: { wallId: number; colIndex: number; shelfCount: number; bookCount: number }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const onClick = () => {
    const books = bookCount ? ` The ${bookCount} book${bookCount === 1 ? "" : "s"} on them will become unshelved.` : "";
    if (!confirm(`Delete stack ${colIndex + 1} with its ${shelfCount} shel${shelfCount === 1 ? "f" : "ves"}?${books}`)) return;
    startTransition(async () => {
      await deleteStack(wallId, colIndex);
      router.refresh();
    });
  };
  return (
    <button type="button" className="btn btn-danger text-xs" onClick={onClick} disabled={pending}>
      {pending ? "Deleting…" : "Delete stack"}
    </button>
  );
}
