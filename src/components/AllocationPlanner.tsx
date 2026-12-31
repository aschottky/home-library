"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { applyAllocation, previewAllocation, sortNextBooks } from "@/lib/actions";
import type { AllocationPlan, ShelfPlan, Strategy } from "@/lib/allocation";
import { categoryLabel, categoryOf } from "@/lib/categories";
import { fmtFtIn, fmtIn } from "@/lib/units";
import { StackPicture, WallStrip } from "./ShelfPicture";

const color = (key: string | null) => categoryOf(key)?.color ?? "#9ca3af";

function Dot({ category }: { category: string | null }) {
  return <span aria-hidden className="mr-1.5 inline-block h-2.5 w-2.5 flex-none rounded-full" style={{ background: color(category) }} />;
}

export default function AllocationPlanner({ unsorted }: { unsorted: number }) {
  const router = useRouter();
  const [strategy, setStrategy] = useState<Strategy>("category");
  const [reserve, setReserve] = useState(10);
  const [reflow, setReflow] = useState(false);
  const [plan, setPlan] = useState<AllocationPlan | null>(null);
  const [pending, startTransition] = useTransition();
  const [applying, startApply] = useTransition();
  const [msg, setMsg] = useState("");
  const [sorting, setSorting] = useState(false);
  const [left, setLeft] = useState(unsorted);
  const [sortError, setSortError] = useState<string | null>(null);

  const sortAll = async () => {
    setSorting(true);
    setSortError(null);
    try {
      for (;;) {
        const r = await sortNextBooks();
        setLeft(r.remaining);
        if (r.error) setSortError(r.error);
        if (r.error || !r.sorted || !r.remaining) break;
      }
      setPlan(null);
    } catch {
      setSortError("Sorting stopped. Try again to carry on where it left off.");
    }
    setSorting(false);
  };

  const preview = () =>
    startTransition(async () => {
      setMsg("");
      setPlan(await previewAllocation({ strategy, reserveFraction: reserve / 100, reflow }));
    });

  const apply = () => {
    if (!plan) return;
    startApply(async () => {
      await applyAllocation(plan, reflow);
      setMsg("Applied. Every book now has a shelf and position.");
      setPlan(null);
      router.push("/walls");
    });
  };

  return (
    <div className="space-y-4">
      {left > 0 && (
        <div className="card space-y-2 text-sm">
          <p>
            <span className="font-medium">{left.toLocaleString()} {left === 1 ? "book has" : "books have"} no category yet.</span>{" "}
            <span className="text-muted">Sort them first, or the plan puts them together at the end. You can change any book&apos;s category on its page.</span>
          </p>
          <button className="btn w-full" onClick={sortAll} disabled={sorting}>
            {sorting ? `Sorting… ${left.toLocaleString()} left` : "Sort them into categories"}
          </button>
          {sortError && <p className="text-red-600" role="alert">{sortError}</p>}
        </div>
      )}
      <div className="card space-y-3">
        <label>
          <span className="label">Order books by</span>
          <select className="input" value={strategy} onChange={(e) => setStrategy(e.target.value as Strategy)}>
            <option value="category">Category, then author surname</option>
            <option value="author">Author surname</option>
            <option value="title">Title</option>
            <option value="size">Height (tallest first)</option>
          </select>
        </label>
        <label>
          <span className="label">Keep free for growth: {reserve}% of each shelf</span>
          <input type="range" min={0} max={40} value={reserve} onChange={(e) => setReserve(Number(e.target.value))} className="w-full accent-accent" />
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={reflow} onChange={(e) => setReflow(e.target.checked)} className="h-5 w-5 accent-accent" />
          Re-shelve everything (otherwise only unshelved books are placed)
        </label>
        <button className="btn btn-primary w-full" onClick={preview} disabled={pending || sorting}>
          {pending ? "Planning…" : "Preview plan"}
        </button>
        {msg && <p className="text-sm text-muted">{msg}</p>}
      </div>

      {plan && (
        <div className="space-y-3">
          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="card py-2">
              <div className="text-xl font-semibold">{plan.totals.placed}</div>
              <div className="text-xs text-muted">of {plan.totals.books} placed</div>
            </div>
            <div className="card py-2">
              <div className="text-xl font-semibold">{plan.totals.capacityMm ? Math.round((plan.totals.usedMm / plan.totals.capacityMm) * 100) : 0}%</div>
              <div className="text-xs text-muted">shelf space used</div>
            </div>
            <div className="card py-2">
              <div className="text-xl font-semibold">{plan.unplaced.length}</div>
              <div className="text-xs text-muted">don&apos;t fit</div>
            </div>
          </div>

          {plan.unplaced.length > 0 && (
            <div className="card border-amber-500 text-sm">
              <div className="mb-1 font-medium">Not placed</div>
              <ul className="list-disc pl-5 text-muted">
                {plan.unplaced.slice(0, 20).map((u) => (
                  <li key={u.id}>
                    {u.title} — {u.reason}
                  </li>
                ))}
                {plan.unplaced.length > 20 && <li>…and {plan.unplaced.length - 20} more</li>}
              </ul>
            </div>
          )}

          <section className="space-y-2">
            <h2 className="font-medium">Where each category goes</h2>
            <ul className="space-y-2">
              {plan.categories.map((c) => (
                <li key={c.key ?? "none"} className="card border-l-4 py-3 text-sm" style={{ borderLeftColor: color(c.key) }}>
                  <div className="font-medium">{categoryLabel(c.key)}</div>
                  <div className="text-xs text-muted">
                    {c.books.toLocaleString()} book{c.books === 1 ? "" : "s"} · needs {fmtFtIn(c.neededMm)} · {c.shelves} shel{c.shelves === 1 ? "f" : "ves"}
                  </div>
                  <ul className="mt-1">
                    {c.where.map((w) => (
                      <li key={w}>{w}</li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          </section>

          <h2 className="font-medium">Shelf by shelf</h2>
          {plan.shelves.map((s) => (
            <ShelfCard key={s.shelfId} plan={plan} shelf={s} />
          ))}

          <button className="btn btn-primary w-full" onClick={apply} disabled={applying || plan.totals.placed === 0}>
            {applying ? "Applying…" : "Apply this plan"}
          </button>
        </div>
      )}
    </div>
  );
}

function ShelfCard({ plan, shelf: s }: { plan: AllocationPlan; shelf: ShelfPlan }) {
  const [open, setOpen] = useState(false);
  const onShelf = [...new Set(s.books.map((b) => b.category))];
  const pct = Math.min(100, Math.round((s.usedMm / s.widthMm) * 100));
  return (
    <details className="card" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className="flex cursor-pointer list-none items-start gap-3 [&::-webkit-details-marker]:hidden">
        <StackPicture plan={plan} shelfId={s.shelfId} className="h-20 w-12 flex-none" />
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <span className="font-medium">
              {s.wallName} · {s.label} {s.flat && <span className="badge ml-1">flat</span>}
            </span>
            <span aria-hidden className={`text-muted transition-transform ${open ? "rotate-90" : ""}`}>
              ›
            </span>
          </div>
          <div className="mt-0.5 space-y-0.5 text-sm">
            {onShelf.length === 0 && <span className="text-muted">Empty: room to grow</span>}
            {onShelf.map((k) => (
              <div key={k ?? "none"}>
                <Dot category={k} />
                {categoryLabel(k)}
                {onShelf.length > 1 && <span className="text-muted"> · {s.books.filter((b) => b.category === k).length}</span>}
              </div>
            ))}
          </div>
          <div className="mt-1 text-xs text-muted">
            {s.books.length} books · {fmtIn(s.usedMm, "")}/{fmtIn(s.widthMm)} · {pct}% full
          </div>
        </div>
      </summary>
      {open && (
        <div className="mt-3 space-y-3">
          <StackPicture plan={plan} shelfId={s.shelfId} detailed className="mx-auto max-h-96 w-full" />
          <WallStrip plan={plan} shelfId={s.shelfId} />
          <ol className="list-decimal space-y-0.5 pl-8 text-sm">
            {s.books.map((b) => (
              <li key={b.id}>
                {b.title} <span className="text-muted">— {b.authors}</span>
              </li>
            ))}
          </ol>
        </div>
      )}
    </details>
  );
}
