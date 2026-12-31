"use client";

import { useState, useTransition } from "react";
import { recheckBook } from "@/lib/actions";

export default function RecheckButton({ id }: { id: number }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState("");
  return (
    <span className="flex items-center gap-2">
      {msg && <span className="text-xs text-muted">{msg}</span>}
      <button
        className="btn"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const r = await recheckBook(id);
            setMsg(r.message);
          })
        }
      >
        {pending ? "Checking…" : "Check content"}
      </button>
    </span>
  );
}
