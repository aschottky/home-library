"use client";

import { useActionState } from "react";
import { addMember, removeMember, type MemberState } from "@/lib/actions";

/** The owner's list of people who may sign in and keep their own read marks on the owner's books. */
export default function People({ members }: { members: { id: number; name: string; email: string }[] }) {
  const [state, add, pending] = useActionState<MemberState, FormData>(addMember, {});
  return (
    <div className="card space-y-3 text-sm">
      <p className="text-muted">
        People you add sign in with their own account, see your books, and mark the ones they have read. They can&apos;t change or delete
        anything, and their marks don&apos;t change yours.
      </p>
      {members.length > 0 && (
        <ul className="space-y-2">
          {members.map((m) => (
            <li key={m.id} className="flex items-center justify-between gap-3">
              <span className="min-w-0">
                <span className="block truncate font-medium">{m.name || m.email}</span>
                {m.name && <span className="block truncate text-xs text-muted">{m.email}</span>}
              </span>
              <form action={removeMember.bind(null, m.id)}>
                <button className="btn" aria-label={`Remove ${m.name || m.email}`}>
                  Remove
                </button>
              </form>
            </li>
          ))}
        </ul>
      )}
      <form action={add} className="space-y-2">
        <label>
          <span className="label">Email of their account</span>
          <input name="email" type="email" required className="input" autoComplete="off" inputMode="email" />
        </label>
        <button className="btn btn-primary w-full" disabled={pending}>
          {pending ? "Adding…" : "Add person"}
        </button>
      </form>
      {state.error && <p className="text-red-600" role="alert">{state.error}</p>}
      {state.added && <p className="text-xs text-muted" role="status">{state.added} can now see your books.</p>}
    </div>
  );
}
