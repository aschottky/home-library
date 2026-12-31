"use client";

import { useOptimistic, useTransition } from "react";
import { setFlagEnabled } from "@/lib/actions";

export default function FlagToggle({ id, enabled }: { id: number; enabled: boolean }) {
  const [pending, start] = useTransition();
  const [on, setOn] = useOptimistic(enabled);
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      disabled={pending}
      onClick={(e) => {
        e.preventDefault();
        start(async () => {
          setOn(!on);
          await setFlagEnabled(id, !on);
        });
      }}
      className={`relative h-7 w-12 flex-none rounded-full transition ${on ? "bg-accent" : "bg-border"}`}
    >
      <span className={`absolute top-1 h-5 w-5 rounded-full bg-white shadow transition ${on ? "left-6" : "left-1"}`} />
    </button>
  );
}
