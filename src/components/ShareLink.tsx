"use client";

import { useState, useSyncExternalStore, useTransition } from "react";
import { setSharing, type ShareState } from "@/lib/actions";

const noSubscribe = () => () => {};

/**
 * The owner's controls for the read-only share link: create it once, then copy or share the same
 * link, and switch sharing off (the link stops working) or back on (the same link works again).
 */
export default function ShareLink({ initial }: { initial: ShareState }) {
  const [state, setState] = useState(initial);
  const [pending, start] = useTransition();
  /** Which way the running switch goes, so only that button says it is busy. */
  const [target, setTarget] = useState<boolean | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const origin = useSyncExternalStore(noSubscribe, () => window.location.origin, () => "");
  const canShare = useSyncExternalStore(noSubscribe, () => typeof navigator.share === "function", () => false);
  const url = state.token ? `${origin}/s/${state.token}` : "";

  const toggle = (on: boolean) => {
    setTarget(on);
    setNote(null);
    start(async () => {
      setState(await setSharing(on));
    });
  };
  const busy = (on: boolean) => pending && target === on;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setNote("Link copied.");
    } catch {
      setNote("Could not copy. Select the link and copy it by hand.");
    }
  };

  const share = async () => {
    try {
      await navigator.share({ title: "My library", text: "Here are the books in my library:", url });
    } catch {
      // Closing the share sheet rejects too; nothing to report.
    }
  };

  if (!state.token) {
    return (
      <div className="card space-y-2 text-sm">
        <p className="text-muted">
          Make a link anyone can open to see your books: covers, titles, authors and catalogue details, with a search box. They can&apos;t change
          anything, and they don&apos;t see your walls, shelves, notes or flags.
        </p>
        <button type="button" className="btn btn-primary w-full" disabled={pending} onClick={() => toggle(true)}>
          {busy(true) ? "Creating…" : "Create share link"}
        </button>
      </div>
    );
  }

  if (!state.enabled) {
    return (
      <div className="card space-y-2 text-sm">
        <p>
          <span className="badge">Sharing is off</span>
        </p>
        <p className="text-muted">Your link shows a “not found” page. Turn sharing back on to make the same link work again.</p>
        <button type="button" className="btn btn-primary w-full" disabled={pending} onClick={() => toggle(true)}>
          {busy(true) ? "Turning on…" : "Turn sharing on"}
        </button>
      </div>
    );
  }

  return (
    <div className="card space-y-2 text-sm">
      <p>
        <span className="badge border-accent text-accent">Sharing is on</span>
      </p>
      <p className="text-muted">Anyone with this link can see the books in your libraries (not your wishlist). They can&apos;t change anything.</p>
      <input readOnly value={url} className="input font-mono text-xs" aria-label="Share link" onFocus={(e) => e.currentTarget.select()} />
      <div className="flex gap-2">
        <button type="button" className="btn btn-primary flex-1" onClick={copy} disabled={!url}>
          Copy link
        </button>
        {canShare && (
          <button type="button" className="btn flex-1" onClick={share} disabled={!url}>
            Share…
          </button>
        )}
      </div>
      {note && <p className="text-xs text-muted" role="status">{note}</p>}
      <button type="button" className="btn w-full" disabled={pending} onClick={() => toggle(false)}>
        {busy(false) ? "Turning off…" : "Turn sharing off"}
      </button>
    </div>
  );
}
