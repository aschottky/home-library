"use client";

import { useState, useTransition } from "react";
import { addShelves, type ShelfInput } from "@/lib/actions";
import type { WallAnalysis } from "@/lib/ai/analyze-wall";
import type { CostSummary } from "@/lib/ai/usage";
import { fileToImageInput } from "@/lib/image";
import { inToMm, inValue } from "@/lib/units";

/** Widths are edited in inches and converted to mm when saved. */
type Row = Omit<ShelfInput, "widthMm" | "clearanceMm"> & { key: number; include: boolean; notes: string; widthIn: number; clearanceIn: number | null };

export default function WallScanner({ wallId, wallWidthMm, existingRows }: { wallId: number; wallWidthMm: number | null; existingRows: number }) {
  const [rows, setRows] = useState<Row[]>([]);
  const [notes, setNotes] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [pending, startTransition] = useTransition();
  const [width, setWidth] = useState<string>(inValue(wallWidthMm));

  const analyze = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    setStatus("Reading the wall… this takes a little while.");
    try {
      const image = await fileToImageInput(file);
      const known = Number(width) ? inToMm(Number(width)) : null;
      const res = await fetch("/api/walls/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ image, knownWidthMm: known }),
      });
      const data = (await res.json()) as WallAnalysis & { error?: string; cost?: CostSummary };
      if (!res.ok || data.error) {
        setStatus(data.error ?? "Analysis failed");
        return;
      }
      const base = known ?? data.estimatedWallWidthMm ?? 1000;
      if (!known && data.estimatedWallWidthMm) setWidth(inValue(data.estimatedWallWidthMm));
      setRows(
        data.shelves.map((s, i) => ({
          key: i,
          include: true,
          label: s.label || `Row ${existingRows + s.rowIndex + 1}`,
          rowIndex: existingRows + s.rowIndex,
          colIndex: 0,
          widthIn: Math.round((base * s.widthFraction) / 25.4 * 10) / 10,
          clearanceIn: s.clearanceMm ? Math.round((s.clearanceMm / 25.4) * 10) / 10 : null,
          section: null,
          notes: [s.isFull ? "already has books" : "", s.notes].filter(Boolean).join(" · "),
        })),
      );
      setNotes(data.notes);
      const costNote = data.cost ? ` Cost $${data.cost.totalUsd.toFixed(4)}.` : "";
      setStatus(
        (known
          ? `Found ${data.shelves.length} shelves. Check widths before saving.`
          : `Found ${data.shelves.length} shelves. No wall width was set, so widths are estimates. Enter the real width and re-scan for better numbers.`) + costNote,
      );
    } catch (e) {
      setStatus(e instanceof Error ? e.message : "Analysis failed");
    } finally {
      setBusy(false);
    }
  };

  const update = (key: number, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  const save = () =>
    startTransition(async () => {
      const items = rows
        .filter((r) => r.include && r.widthIn > 0)
        .map((r) => ({
          label: r.label,
          rowIndex: r.rowIndex,
          colIndex: r.colIndex,
          depthMm: r.depthMm,
          section: r.section,
          widthMm: inToMm(r.widthIn),
          clearanceMm: r.clearanceIn ? inToMm(r.clearanceIn) : null,
        }));
      await addShelves(wallId, items);
      setRows([]);
      setStatus(`Added ${items.length} shelves.`);
    });

  return (
    <section className="card space-y-3">
      <h2 className="font-medium">Scan this wall</h2>
      <p className="text-sm text-muted">
        Take a photo of the whole wall. The shelves get detected and you confirm the measurements. Setting the wall width first makes the estimates far better.
      </p>
      <div className="flex gap-2">
        <input className="input" type="number" step="0.5" inputMode="decimal" placeholder="Wall width in inches" value={width} onChange={(e) => setWidth(e.target.value)} />
        <label className={`btn btn-primary flex-none cursor-pointer ${busy ? "pointer-events-none opacity-50" : ""}`}>
          {busy ? "Reading…" : "📷 Scan wall"}
          <input type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => analyze(e.target.files?.[0])} />
        </label>
      </div>
      {status && <p className="text-sm text-muted">{status}</p>}
      {rows.length > 0 && (
        <div className="space-y-2">
          {rows.map((r) => (
            <div key={r.key} className={`grid grid-cols-[auto_1fr_1fr_1fr] items-end gap-2 rounded-lg border border-border p-2 ${r.include ? "" : "opacity-50"}`}>
              <input type="checkbox" checked={r.include} onChange={(e) => update(r.key, { include: e.target.checked })} className="mb-2 h-5 w-5 accent-accent" />
              <label>
                <span className="label">Label</span>
                <input className="input" value={r.label} onChange={(e) => update(r.key, { label: e.target.value })} />
              </label>
              <label>
                <span className="label">Width in</span>
                <input className="input" type="number" step="0.1" inputMode="decimal" value={r.widthIn} onChange={(e) => update(r.key, { widthIn: Number(e.target.value) })} />
              </label>
              <label>
                <span className="label">Clearance in</span>
                <input className="input" type="number" step="0.1" inputMode="decimal" value={r.clearanceIn ?? ""} onChange={(e) => update(r.key, { clearanceIn: e.target.value ? Number(e.target.value) : null })} />
              </label>
              {r.notes && <p className="col-span-4 text-xs text-muted">{r.notes}</p>}
            </div>
          ))}
          {notes && <p className="text-xs text-muted">{notes}</p>}
          <button className="btn btn-primary w-full" onClick={save} disabled={pending}>
            {pending ? "Saving…" : `Add ${rows.filter((r) => r.include).length} shelves`}
          </button>
        </div>
      )}
    </section>
  );
}
