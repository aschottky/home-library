"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { BrowserMultiFormatReader, type IScannerControls } from "@zxing/browser";
import { BarcodeFormat, DecodeHintType } from "@zxing/library";
import { addBooks, existingCopies, type AddBookInput, type AddTarget } from "@/lib/actions";
import type { BookMetadata } from "@/lib/books/metadata";
import type { IdentifiedBook } from "@/lib/ai/identify-books";
import { captureVideoFrame, fileToImageInput } from "@/lib/image";
import type { ImageInput } from "@/lib/ai/types";
import type { FlagResult } from "@/lib/db/schema";
import FlagBadges from "@/components/FlagBadges";
import type { CostSummary } from "@/lib/ai/usage";

type Candidate = {
  key: string;
  title: string;
  authors: string;
  illustrator?: string | null;
  isbn13: string | null;
  isbn10: string | null;
  publisher: string | null;
  publishedYear: number | null;
  pageCount: number | null;
  language: string | null;
  genre: string | null;
  coverUrl: string | null;
  description: string | null;
  format: "hardcover" | "paperback" | "unknown";
  identifiedBy: "isbn" | "photo" | "manual";
  confidence: number | null;
  selected: boolean;
  note?: string;
  contentFlags?: FlagResult[] | null;
  checking?: boolean;
  checked?: boolean;
  /** Copies already in the destination, once checked. */
  copies?: number;
};

type Mode = "barcode" | "photo" | "manual";

/** The candidate list survives a reload (a deploy mid-scan, a tab the phone dropped), so nothing scanned is lost. */
const STORAGE_KEY = "scan:candidates";
function loadCandidates(): Candidate[] {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    const list = raw ? (JSON.parse(raw) as Candidate[]) : [];
    return Array.isArray(list) ? list.map((c) => ({ ...c, checking: false })) : [];
  } catch {
    return [];
  }
}
function storeCandidates(list: Candidate[]) {
  try {
    if (list.length) sessionStorage.setItem(STORAGE_KEY, JSON.stringify(list));
    else sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // Private mode or full storage: the list just lives in memory.
  }
}

/** Does the catalogue's title look like the one we read or typed? Guards against a hit for a different book. */
function sameBook(catalogueTitle: string, ourTitle: string | null | undefined): boolean {
  const ours = (ourTitle ?? "").trim().toLowerCase();
  return !ours || catalogueTitle.toLowerCase().includes(ours.slice(0, 12));
}

/** A candidate with only what we know ourselves: no catalogue record. */
function asTyped(key: string, title: string, authors: string, isbn: string | null, by: Candidate["identifiedBy"], note: string): Candidate {
  const clean = (isbn ?? "").replace(/[^0-9Xx]/g, "").toUpperCase();
  return {
    key,
    title: title.trim(),
    authors: authors.trim(),
    isbn13: clean.length === 13 ? clean : null,
    isbn10: clean.length === 10 ? clean : null,
    publisher: null, publishedYear: null, pageCount: null, language: null, genre: null,
    coverUrl: null, description: null, format: "unknown",
    identifiedBy: by, confidence: null, selected: true, note,
  };
}

function fromMeta(meta: BookMetadata, by: Candidate["identifiedBy"], confidence: number | null, key: string): Candidate {
  return {
    key,
    title: meta.title,
    authors: meta.authors.join("; "),
    isbn13: meta.isbn13 ?? null,
    isbn10: meta.isbn10 ?? null,
    publisher: meta.publisher ?? null,
    publishedYear: meta.publishedYear ?? null,
    pageCount: meta.pageCount ?? null,
    language: meta.language ?? null,
    genre: meta.genre ?? null,
    coverUrl: meta.coverUrl ?? null,
    description: meta.description ?? null,
    format: meta.format ?? "unknown",
    identifiedBy: by,
    confidence,
    selected: true,
  };
}

export default function Scanner({ libraryName, initialTarget = "library", initialMode = "barcode" }: { libraryName: string; initialTarget?: AddTarget; initialMode?: Mode }) {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>(initialMode);
  const [target, setTarget] = useState<AddTarget>(initialTarget);
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [status, setStatus] = useState<string>("");
  const [saveFailed, setSaveFailed] = useState(false);
  const restored = useRef(false);
  useEffect(() => {
    // sessionStorage is only there on the client, so the restore happens after hydration (deferred to avoid a
    // synchronous setState in the effect; the server-rendered list is empty either way).
    const t = setTimeout(() => {
      const saved = loadCandidates();
      restored.current = true;
      if (saved.length) {
        setCandidates((prev) => (prev.length ? prev : saved));
        setStatus(`Restored ${saved.length} unsaved book${saved.length === 1 ? "" : "s"} from before the page reloaded.`);
      }
    }, 0);
    return () => clearTimeout(t);
  }, []);
  useEffect(() => {
    if (restored.current) storeCandidates(candidates);
  }, [candidates]);
  const [busy, setBusy] = useState(false);
  const [pending, startTransition] = useTransition();
  const [spend, setSpend] = useState<CostSummary>({ totalUsd: 0, inputTokens: 0, outputTokens: 0, calls: 0 });
  const addSpend = (c?: CostSummary | null) =>
    c && setSpend((p) => ({ totalUsd: p.totalUsd + c.totalUsd, inputTokens: p.inputTokens + c.inputTokens, outputTokens: p.outputTokens + c.outputTokens, calls: p.calls + c.calls }));

  const addCandidate = (c: Candidate) =>
    setCandidates((prev) => (prev.some((p) => p.key === c.key || (c.isbn13 && p.isbn13 === c.isbn13)) ? prev : [...prev, c]));

  const updateCandidate = (key: string, patch: Partial<Candidate>) =>
    setCandidates((prev) => prev.map((c) => (c.key === key ? { ...c, ...patch } : c)));

  const removeCandidate = (key: string) => setCandidates((prev) => prev.filter((c) => c.key !== key));

  // Check newly found candidates against the enabled content flags (one request per batch).
  const flagsEnabled = useRef<number | null>(null);
  const checkContent = async (batch: Candidate[]) => {
    if (flagsEnabled.current === 0) return;
    const todo = batch.filter((c) => c.title.trim());
    if (!todo.length) return;
    const keys = new Set(todo.map((c) => c.key));
    setCandidates((prev) => prev.map((c) => (keys.has(c.key) ? { ...c, checking: true } : c)));
    try {
      const res = await fetch("/api/assess", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          books: todo.map((c) => ({
            title: c.title,
            authors: c.authors.split(";").map((a) => a.trim()).filter(Boolean),
            isbn13: c.isbn13,
            publisher: c.publisher,
            publishedYear: c.publishedYear,
            genre: c.genre,
            description: c.description,
          })),
        }),
      });
      const data = (await res.json()) as { assessments?: { results: FlagResult[]; known: boolean }[]; flagsEnabled?: number; error?: string; cost?: CostSummary };
      if (typeof data.flagsEnabled === "number") flagsEnabled.current = data.flagsEnabled;
      addSpend(data.cost);
      setCandidates((prev) =>
        prev.map((c) => {
          const i = todo.findIndex((t) => t.key === c.key);
          if (i < 0) return c;
          const a = data.assessments?.[i];
          return { ...c, checking: false, checked: true, contentFlags: a?.results ?? null, note: data.error ? `Content check failed: ${data.error}` : c.note };
        }),
      );
    } catch {
      setCandidates((prev) => prev.map((c) => (keys.has(c.key) ? { ...c, checking: false, checked: true } : c)));
    }
  };

  // Is this book already in the destination? Shown on the card and confirmed again before saving.
  const checkCopies = async (batch: Candidate[], dest: AddTarget = target) => {
    const todo = batch.filter((c) => c.title.trim() || c.isbn13);
    if (!todo.length) return;
    try {
      const counts = await existingCopies(todo.map((c) => ({ title: c.title, isbn13: c.isbn13 })), dest);
      setCandidates((prev) => prev.map((c) => {
        const i = todo.findIndex((t) => t.key === c.key);
        return i < 0 ? c : { ...c, copies: counts[i] };
      }));
    } catch {
      // Not fatal: the save step checks again.
    }
  };

  const addFound = (batch: Candidate[]) => {
    batch.forEach(addCandidate);
    void checkContent(batch);
    void checkCopies(batch);
  };

  const changeTarget = (t: AddTarget) => {
    setTarget(t);
    void checkCopies(candidates, t);
  };

  const [dupPrompt, setDupPrompt] = useState<{ key: string; title: string; copies: number }[] | null>(null);

  const save = async () => {
    const chosen = candidates.filter((c) => c.selected && c.title.trim());
    if (!chosen.length) return;
    // Fresh counts: a copy may have been added since the card was checked.
    setBusy(true);
    try {
      const counts = await existingCopies(chosen.map((c) => ({ title: c.title, isbn13: c.isbn13 })), target);
      const dups = chosen.map((c, i) => ({ key: c.key, title: c.title, copies: counts[i] })).filter((d) => d.copies > 0);
      if (dups.length) {
        setDupPrompt(dups);
        return;
      }
    } catch {
      // Fall through and let the server's own duplicate check decide.
    } finally {
      setBusy(false);
    }
    commit(chosen, false);
  };

  const commit = (chosen: Candidate[], allowDuplicates: boolean) => {
    setDupPrompt(null);
    const items: AddBookInput[] = chosen
      .map((c) => ({
        title: c.title,
        authors: c.authors.split(";").map((a) => a.trim()).filter(Boolean),
        illustrator: c.illustrator ?? null,
        isbn13: c.isbn13,
        isbn10: c.isbn10,
        publisher: c.publisher,
        publishedYear: c.publishedYear,
        pageCount: c.pageCount,
        language: c.language,
        genre: c.genre,
        coverUrl: c.coverUrl,
        description: c.description,
        format: c.format,
        identifiedBy: c.identifiedBy,
        identifyConfidence: c.confidence,
        contentFlags: c.contentFlags ?? null,
      }));
    if (!items.length) return;
    setSaveFailed(false);
    startTransition(async () => {
      try {
        const r = await addBooks(items, target, allowDuplicates);
        setCandidates([]);
        storeCandidates([]);
        setStatus(`Added ${r.added} book${r.added === 1 ? "" : "s"}${r.skipped ? `, skipped ${r.skipped} duplicate${r.skipped === 1 ? "" : "s"}` : ""}.`);
        router.push(target === "wishlist" ? "/wishlist" : "/");
      } catch (e) {
        // The list is kept (and stored), so nothing scanned is lost. A deploy while this page was
        // open makes the save call an action that no longer exists: reloading picks up the new version.
        const msg = e instanceof Error ? e.message : String(e);
        const stale = /server action|older or newer deployment|server components render/i.test(msg);
        storeCandidates(chosen);
        setSaveFailed(true);
        if (stale) {
          setStatus("The app was updated while this page was open. Reloading to pick up the new version; your books are kept.");
          setTimeout(() => window.location.reload(), 1500);
        } else {
          setStatus(`Could not save: ${msg}. Your books are kept; try again or reload the page.`);
        }
      }
    });
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2 text-sm">
        <span className="text-muted">Add to</span>
        <div className="flex rounded-lg border border-border bg-card p-0.5">
          {(["library", "wishlist"] as AddTarget[]).map((t) => (
            <button
              key={t}
              onClick={() => changeTarget(t)}
              className={`rounded-md px-3 py-1 ${target === t ? "bg-accent text-accent-fg font-medium" : "text-muted"}`}
            >
              {t === "library" ? `📚 ${libraryName}` : "⭐ Wishlist"}
            </button>
          ))}
        </div>
      </div>
      <div className="flex rounded-lg border border-border bg-card p-1 text-sm">
        {(["barcode", "photo", "manual"] as Mode[]).map((m) => (
          <button
            key={m}
            onClick={() => setMode(m)}
            className={`flex-1 rounded-md py-2 capitalize ${mode === m ? "bg-accent text-accent-fg font-medium" : "text-muted"}`}
          >
            {m === "barcode" ? "Barcode" : m === "photo" ? "Photo (AI)" : "Manual"}
          </button>
        ))}
      </div>

      {mode === "barcode" && <BarcodeMode onFound={addFound} setStatus={setStatus} onCost={addSpend} />}
      {mode === "photo" && <PhotoMode onFound={addFound} setStatus={setStatus} busy={busy} setBusy={setBusy} onCost={addSpend} />}
      {mode === "manual" && <ManualMode onFound={addFound} setStatus={setStatus} />}

      {status && (
        <p className={`text-sm ${saveFailed ? "text-amber-600" : "text-muted"}`}>
          {status}
          {saveFailed && (
            <>
              {" "}
              <button className="underline" onClick={() => window.location.reload()}>
                Reload page
              </button>
            </>
          )}
        </p>
      )}
      {spend.calls > 0 && (
        <p className="text-xs text-muted">
          AI cost this session: ${spend.totalUsd.toFixed(4)} · {spend.inputTokens.toLocaleString()} in / {spend.outputTokens.toLocaleString()} out tokens · {spend.calls} call{spend.calls === 1 ? "" : "s"}. Barcode and manual lookups are free.
        </p>
      )}

      {candidates.length > 0 && (
        <section className="space-y-2">
          <div className="flex items-center justify-between">
            <h2 className="font-medium">
              {candidates.filter((c) => c.selected).length} of {candidates.length} selected
            </h2>
            <button className="btn btn-primary" onClick={save} disabled={pending || busy}>
              {pending ? "Saving…" : target === "wishlist" ? "Add to wishlist" : `Add to ${libraryName}`}
            </button>
          </div>
          {dupPrompt && (
            <div role="alertdialog" className="card space-y-2 border-amber-500">
              <div className="font-medium">⚠️ Already in {target === "wishlist" ? "the wishlist" : libraryName}</div>
              <ul className="space-y-1 text-sm">
                {dupPrompt.map((d) => (
                  <li key={d.key}>
                    <span className="font-medium">{d.title}</span>
                    <span className="text-muted"> · {d.copies} {d.copies === 1 ? "copy" : "copies"} already in the database</span>
                  </li>
                ))}
              </ul>
              <p className="text-sm text-muted">Do you really want to add {dupPrompt.length === 1 ? "it" : "them"} again?</p>
              <div className="flex flex-wrap gap-2">
                <button className="btn" onClick={() => setDupPrompt(null)}>Cancel</button>
                <button
                  className="btn"
                  onClick={() => {
                    const skip = new Set(dupPrompt.map((d) => d.key));
                    const rest = candidates.filter((c) => c.selected && c.title.trim() && !skip.has(c.key));
                    setCandidates((prev) => prev.filter((c) => !skip.has(c.key)));
                    if (rest.length) commit(rest, false);
                    else setDupPrompt(null);
                  }}
                >
                  Skip {dupPrompt.length === 1 ? "it" : "duplicates"}
                </button>
                <button className="btn btn-primary ml-auto" onClick={() => commit(candidates.filter((c) => c.selected && c.title.trim()), true)}>
                  Add anyway
                </button>
              </div>
            </div>
          )}
          <ul className="space-y-2">
            {candidates.map((c) => (
              <li key={c.key} className={`card flex gap-3 ${c.selected ? "" : "opacity-50"}`}>
                <input
                  type="checkbox"
                  checked={c.selected}
                  onChange={(e) => updateCandidate(c.key, { selected: e.target.checked })}
                  className="mt-1 h-5 w-5 flex-none accent-accent"
                />
                {c.coverUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={c.coverUrl} alt="" className="h-20 w-14 flex-none rounded bg-border object-cover" />
                ) : (
                  <div className="h-20 w-14 flex-none rounded bg-border" />
                )}
                <div className="min-w-0 flex-1 space-y-1">
                  <input className="input py-1 font-medium" value={c.title} onChange={(e) => updateCandidate(c.key, { title: e.target.value })} />
                  <input
                    className="input py-1 text-sm"
                    value={c.authors}
                    placeholder="Author(s), separated by ;"
                    onChange={(e) => updateCandidate(c.key, { authors: e.target.value })}
                  />
                  <div className="flex flex-wrap items-center gap-1 text-xs text-muted">
                    {c.isbn13 && <span className="badge">{c.isbn13}</span>}
                    {c.pageCount && <span className="badge">{c.pageCount} p.</span>}
                    {c.genre && <span className="badge">{c.genre}</span>}
                    {c.confidence != null && (
                      <span className={`badge ${c.confidence < 0.6 ? "border-amber-500 text-amber-600" : ""}`}>
                        {Math.round(c.confidence * 100)}% sure
                      </span>
                    )}
                    {c.note && <span className="text-amber-600">{c.note}</span>}
                    {c.checking && <span className="badge">checking content…</span>}
                    {(c.copies ?? 0) > 0 && (
                      <span className="badge border-amber-500 text-amber-600">
                        already in {target === "wishlist" ? "wishlist" : "library"} ×{c.copies}
                      </span>
                    )}
                    <button className="ml-auto underline" onClick={() => removeCandidate(c.key)}>
                      remove
                    </button>
                  </div>
                  <FlagBadges results={c.contentFlags} showNotes />
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

// ---------- Barcode ----------

function BarcodeMode({ onFound, setStatus, onCost }: { onFound: (cs: Candidate[]) => void; setStatus: (s: string) => void; onCost: (c?: CostSummary | null) => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const controlsRef = useRef<IScannerControls | null>(null);
  const recent = useRef<Map<string, number>>(new Map());
  const reading = useRef(false);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const noRecord = (isbn: string, note: string): Candidate => ({
    key: `isbn:${isbn}`,
    title: "",
    authors: "",
    isbn13: isbn.length === 13 ? isbn : null,
    isbn10: isbn.length === 10 ? isbn : null,
    publisher: null, publishedYear: null, pageCount: null, language: null, genre: null,
    coverUrl: null, description: null, format: "unknown",
    identifiedBy: "isbn", confidence: null, selected: true, note,
  });

  const lookup = async (isbn: string) => {
    setStatus(`Looking up ${isbn}…`);
    const res = await fetch(`/api/isbn/${isbn}`);
    if (res.ok) {
      const meta = (await res.json()) as BookMetadata;
      onFound([fromMeta(meta, "isbn", 1, `isbn:${isbn}`)]);
      setStatus(`Found: ${meta.title}`);
      if (navigator.vibrate) navigator.vibrate(60);
    } else {
      onFound([noRecord(isbn, "No catalogue record. Fill in the title.")]);
      setStatus(`No record for ${isbn}. Add the title by hand.`);
    }
  };

  /** Older books carry a UPC instead of an ISBN barcode: read the printed ISBN off the frame instead. */
  const readPrinted = async (reason: string) => {
    if (reading.current || !videoRef.current) return;
    reading.current = true;
    setStatus(`${reason} Reading the printed ISBN…`);
    try {
      const image = captureVideoFrame(videoRef.current, 1568);
      const res = await fetch("/api/isbn/read", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ image }),
      });
      const data = (await res.json()) as { isbns?: string[]; title?: string | null; authors?: string[]; metadata?: BookMetadata | null; error?: string; cost?: CostSummary };
      onCost(data.cost);
      if (!res.ok || data.error) {
        setStatus(data.error ?? "Could not read the cover.");
        return;
      }
      const isbn = data.isbns?.[0];
      const readAuthors = (data.authors ?? []).join("; ");
      if (data.metadata && !sameBook(data.metadata.title, data.title)) {
        // The catalogue offered a different book (e.g. "More New Tales of the South Pacific" for "Tales of the South Pacific").
        onFound([asTyped(`read:${isbn ?? data.title}`, data.title ?? "", readAuthors, isbn ?? null, "isbn", `Catalogue suggested "${data.metadata.title}"; kept what is printed on the cover.`)]);
        setStatus(`Kept "${data.title}" as printed. Check the details.`);
      } else if (data.metadata) {
        const c = fromMeta(data.metadata, "isbn", 0.9, `isbn:${data.metadata.isbn13 ?? isbn ?? data.metadata.title}`);
        onFound([{ ...c, authors: c.authors || readAuthors }]);
        setStatus(`Found: ${data.metadata.title}`);
        if (navigator.vibrate) navigator.vibrate(60);
      } else if (isbn) {
        onFound([{ ...noRecord(isbn, "ISBN read from the cover, no catalogue record. Fill in the title."), title: data.title ?? "", authors: readAuthors }]);
        setStatus(`Read ISBN ${isbn} but found no catalogue record.`);
      } else {
        setStatus("No ISBN printed in view. Try the back cover near the barcode, or use Photo (AI) for the front cover.");
      }
    } catch (e) {
      setStatus(e instanceof Error ? e.message : "Could not read the cover.");
    } finally {
      reading.current = false;
    }
  };

  useEffect(() => {
    let cancelled = false;
    const hints = new Map();
    hints.set(DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.EAN_13, BarcodeFormat.EAN_8, BarcodeFormat.UPC_A, BarcodeFormat.UPC_E]);
    hints.set(DecodeHintType.TRY_HARDER, true);
    const reader = new BrowserMultiFormatReader(hints, { delayBetweenScanAttempts: 150 });

    (async () => {
      try {
        if (!videoRef.current) return;
        const controls = await reader.decodeFromConstraints(
          { video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } } },
          videoRef.current,
          (result) => {
            if (!result) return;
            const text = result.getText();
            const now = Date.now();
            const last = recent.current.get(text) ?? 0;
            if (now - last < 5000) return;
            recent.current.set(text, now);
            if (/^97[89]\d{10}$/.test(text)) void lookup(text);
            else void readPrinted("That barcode is a UPC, not an ISBN.");
          },
        );
        if (cancelled) controls.stop();
        else {
          controlsRef.current = controls;
          setRunning(true);
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : "Camera unavailable");
      }
    })();

    return () => {
      cancelled = true;
      controlsRef.current?.stop();
      controlsRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="space-y-2">
      <div className="relative overflow-hidden rounded-xl border border-border bg-black">
        <video ref={videoRef} className="aspect-[4/3] w-full object-cover" muted playsInline />
        <div className="pointer-events-none absolute inset-x-8 top-1/2 h-16 -translate-y-1/2 rounded border-2 border-accent/80" />
      </div>
      {error ? (
        <p className="text-sm text-red-600">
          {error}. Camera needs HTTPS or localhost. On a phone, run the dev server with <code>npm run dev:https</code>.
        </p>
      ) : (
        <div className="flex items-start justify-between gap-3">
          <p className="text-sm text-muted">{running ? "Point at the ISBN barcode on the back cover. Scan several in a row." : "Starting camera…"}</p>
          <button className="btn flex-none text-xs" onClick={() => readPrinted("")} disabled={!running} title="For books without an ISBN barcode">
            Read printed ISBN
          </button>
        </div>
      )}
    </div>
  );
}

// ---------- Photo (AI) ----------

/** Photos per /api/identify request, and the most base64 characters in one request body. */
const IDENTIFY_BATCH_PHOTOS = 3;
const IDENTIFY_BATCH_CHARS = 3_000_000;

function PhotoMode({
  onFound,
  setStatus,
  busy,
  setBusy,
  onCost,
}: {
  onFound: (cs: Candidate[]) => void;
  setStatus: (s: string) => void;
  busy: boolean;
  setBusy: (b: boolean) => void;
  onCost: (c?: CostSummary | null) => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [queue, setQueue] = useState<ImageInput[]>([]);
  const [liveOk, setLiveOk] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } },
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
          setLiveOk(true);
        }
      } catch {
        setLiveOk(false);
      }
    })();
    return () => {
      cancelled = true;
      streamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  const snap = () => {
    if (!videoRef.current) return;
    setQueue((q) => [...q, captureVideoFrame(videoRef.current!)]);
  };

  const onFiles = async (files: FileList | null) => {
    if (!files) return;
    const imgs = await Promise.all(Array.from(files).map((f) => fileToImageInput(f)));
    setQueue((q) => [...q, ...imgs]);
  };

  const identify = async () => {
    if (!queue.length) return;
    setBusy(true);
    const total = queue.length;
    // The host rejects request bodies over about 4.5 MB and the server reads at most 6 photos
    // per request, so send the photos in small batches, one batch after the other.
    const batches: ImageInput[][] = [];
    let size = 0;
    for (const img of queue) {
      const last = batches[batches.length - 1];
      if (!last || last.length >= IDENTIFY_BATCH_PHOTOS || size + img.base64.length > IDENTIFY_BATCH_CHARS) {
        batches.push([img]);
        size = img.base64.length;
      } else {
        last.push(img);
        size += img.base64.length;
      }
    }
    const runId = Date.now();
    let done = 0;
    let n = 0;
    let totalUsd = 0;
    const notes: string[] = [];
    let failure: string | null = null;
    try {
      for (const batch of batches) {
        setStatus(
          total === 1
            ? "Identifying books in 1 photo… this takes a little while."
            : `Identifying books: photo ${done + 1}${batch.length > 1 ? `-${done + batch.length}` : ""} of ${total}… this takes a little while.`,
        );
        let data: { books?: IdentifiedBook[]; notes?: string[]; error?: string; cost?: CostSummary };
        try {
          const res = await fetch("/api/identify", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ images: batch }),
          });
          const text = await res.text();
          try {
            data = JSON.parse(text);
          } catch {
            // The host answers in plain text when it rejects a request before it reaches the app.
            data = { error: res.status === 413 ? "That photo is too large to upload." : `Identification failed (server answered ${res.status}).` };
          }
          if (!res.ok && !data.error) data.error = "Identification failed.";
        } catch (e) {
          data = { error: e instanceof Error ? e.message : "Identification failed." };
        }
        if (data.error) {
          failure = data.error;
          break;
        }
        onCost(data.cost);
        totalUsd += data.cost?.totalUsd ?? 0;
        notes.push(...(data.notes ?? []));
        const found: Candidate[] = [];
        for (const b of data.books ?? []) {
        n++;
        const key = `photo:${runId}:${done + b.imageIndex}:${n}:${b.title}`;
        if (b.metadata) {
          const c = { ...fromMeta(b.metadata, "photo", b.confidence, key), illustrator: b.illustrator };
          // Keep the model's own reading if the catalogue match looks off.
          found.push(sameBook(c.title, b.title) ? c : { ...c, title: b.title, authors: b.authors.join("; "), note: `Catalogue suggested "${c.title}"` });
        } else {
          found.push({
            key,
            title: b.title,
            authors: b.authors.join("; "),
            illustrator: b.illustrator,
            isbn13: b.isbn && b.isbn.length === 13 ? b.isbn : null,
            isbn10: b.isbn && b.isbn.length === 10 ? b.isbn : null,
            publisher: b.publisher,
            publishedYear: null, pageCount: null, language: null, genre: null,
            coverUrl: null, description: null,
            format: b.format,
            identifiedBy: "photo",
            confidence: b.confidence,
            selected: b.confidence >= 0.5,
            note: "No catalogue match",
          });
        }
      }
        onFound(found);
        done += batch.length;
        // Finished photos leave the queue, so a retry after an error only sends the rest.
        setQueue((q) => q.slice(batch.length));
      }
      const costNote = totalUsd ? ` Cost $${totalUsd.toFixed(4)}.` : "";
      const foundNote = `Found ${n} book${n === 1 ? "" : "s"}`;
      setStatus(
        failure
          ? done
            ? `${foundNote} in the first ${done} of ${total} photos, then: ${failure} The other ${total - done} are still here; tap Identify to try them again.`
            : failure
          : `${foundNote}.${costNote} ${notes.join(" ")}`.trim(),
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-2">
      <div className="overflow-hidden rounded-xl border border-border bg-black">
        <video ref={videoRef} className={`aspect-[4/3] w-full object-cover ${liveOk ? "" : "hidden"}`} muted playsInline />
        {!liveOk && <div className="flex aspect-[4/3] items-center justify-center text-sm text-white/70">Camera preview unavailable. Use the photo picker below.</div>}
      </div>
      <div className="flex flex-wrap gap-2">
        {liveOk && (
          <button className="btn btn-primary" onClick={snap} disabled={busy}>
            📸 Take photo
          </button>
        )}
        <label className="btn cursor-pointer">
          Choose photos
          <input type="file" accept="image/*" multiple capture="environment" className="hidden" onChange={(e) => onFiles(e.target.files)} />
        </label>
        <button className="btn" onClick={identify} disabled={busy || queue.length === 0}>
          {busy ? "Identifying…" : `Identify ${queue.length ? `(${queue.length})` : ""}`}
        </button>
      </div>
      {queue.length > 0 && (
        <div className="flex gap-2 overflow-x-auto">
          {queue.map((img, i) => (
            // eslint-disable-next-line @next/next/no-img-element
            <img key={i} src={`data:${img.mediaType};base64,${img.base64}`} alt="" className="h-20 w-28 flex-none rounded object-cover" />
          ))}
        </div>
      )}
      <p className="text-sm text-muted">
        Photograph a shelf of spines, a stack of covers, or a single book. Several photos can be identified at once.
      </p>
    </div>
  );
}

// ---------- Manual ----------

function ManualMode({ onFound, setStatus }: { onFound: (cs: Candidate[]) => void; setStatus: (s: string) => void }) {
  const [title, setTitle] = useState("");
  const [author, setAuthor] = useState("");
  const [isbn, setIsbn] = useState("");
  const [busy, setBusy] = useState(false);

  const reset = () => {
    setTitle("");
    setAuthor("");
    setIsbn("");
  };

  /** Add exactly what was typed, no catalogue lookup. Details can be filled in on the book page later. */
  const addAsTyped = () => {
    if (!title.trim()) return;
    onFound([asTyped(`manual:${title}:${author}:${Date.now()}`, title, author, isbn, "manual", "Added by hand, not looked up.")]);
    setStatus(`Added "${title.trim()}" as typed. Review it below, then save.`);
    reset();
  };

  const lookup = async () => {
    setBusy(true);
    try {
      if (isbn.trim()) {
        const res = await fetch(`/api/isbn/${encodeURIComponent(isbn.trim())}`);
        if (res.ok) {
          const c = fromMeta((await res.json()) as BookMetadata, "isbn", 1, `isbn:${isbn.trim()}`);
          // The ISBN is authoritative, but a typed author beats an empty catalogue author.
          onFound([{ ...c, authors: c.authors || author.trim() }]);
          setStatus("Found by ISBN.");
          reset();
          return;
        }
        if (!title.trim()) {
          setStatus(`No catalogue record for ISBN ${isbn.trim()}. Add a title, then "Add as typed".`);
          return;
        }
      }
      if (title.trim()) {
        const res = await fetch(`/api/search?title=${encodeURIComponent(title.trim())}&author=${encodeURIComponent(author.trim())}`);
        const meta = res.ok ? ((await res.json()) as BookMetadata) : null;
        if (meta && sameBook(meta.title, title)) {
          const c = fromMeta(meta, "manual", null, `manual:${title}:${author}`);
          onFound([{ ...c, authors: c.authors || author.trim(), isbn13: c.isbn13 ?? asTyped("", "", "", isbn, "manual", "").isbn13 }]);
          setStatus("Found a catalogue match. Check the details.");
        } else {
          const note = meta ? `Catalogue suggested "${meta.title}"; kept what you typed.` : "No catalogue match. Added as typed.";
          onFound([asTyped(`manual:${title}:${author}:${Date.now()}`, title, author, isbn, "manual", note)]);
          setStatus(meta ? `Kept "${title.trim()}" as typed. Check the details.` : "No catalogue match. Added as typed.");
        }
        reset();
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card space-y-2">
      <div>
        <label className="label">ISBN</label>
        <input className="input" value={isbn} onChange={(e) => setIsbn(e.target.value)} inputMode="numeric" placeholder="978…" />
      </div>
      <div className="text-center text-xs text-muted">or</div>
      <div>
        <label className="label">Title</label>
        <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} />
      </div>
      <div>
        <label className="label">Author</label>
        <input className="input" value={author} onChange={(e) => setAuthor(e.target.value)} />
      </div>
      <div className="flex gap-2">
        <button className="btn btn-primary flex-1" onClick={lookup} disabled={busy || (!isbn.trim() && !title.trim())}>
          {busy ? "Looking up…" : "Look up"}
        </button>
        <button className="btn flex-1" onClick={addAsTyped} disabled={busy || !title.trim()} title="Skip the catalogue and add exactly what you typed">
          Add as typed
        </button>
      </div>
      <p className="text-xs text-muted">
        Look up fills in the cover, pages and publisher from the catalogue. Add as typed saves the title and author exactly as entered, for books the catalogue gets wrong.
      </p>
    </div>
  );
}
