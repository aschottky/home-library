"use client";

import { useEffect, useState } from "react";

/**
 * Shows a bar when a newer deployment is live than the one that rendered this page. A page left
 * open across a deploy would otherwise fail on its next save with an unhelpful "Server Action not
 * found" error. Checks on focus and every minute; the user chooses when to reload.
 */
export default function UpdateBanner({ current }: { current: string }) {
  const [newer, setNewer] = useState(false);

  useEffect(() => {
    if (current.startsWith("dev-")) return;
    let stopped = false;
    const check = async () => {
      if (document.visibilityState === "hidden") return;
      try {
        const res = await fetch("/api/version", { cache: "no-store" });
        if (!res.ok) return;
        const data = (await res.json()) as { version?: string };
        if (!stopped && data.version && data.version !== current) setNewer(true);
      } catch {
        // Offline: check again later.
      }
    };
    const timer = setInterval(check, 60_000);
    document.addEventListener("visibilitychange", check);
    window.addEventListener("focus", check);
    return () => {
      stopped = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("focus", check);
    };
  }, [current]);

  if (!newer) return null;
  return (
    <div className="fixed inset-x-0 top-0 z-30 flex items-center justify-center gap-3 bg-amber-500 px-4 py-2 text-sm font-medium text-black">
      <span>The app was updated.</span>
      <button className="rounded-md bg-black/80 px-3 py-1 text-white" onClick={() => window.location.reload()}>
        Reload
      </button>
    </div>
  );
}
