import type { FlagResult } from "@/lib/db/schema";
import { flaggedResults } from "@/lib/content-flags";

export default function FlagBadges({ results, showNotes = false }: { results: FlagResult[] | null | undefined; showNotes?: boolean }) {
  const hits = flaggedResults(results);
  if (!hits.length) return null;
  return (
    <div className="flex flex-wrap gap-1">
      {hits.map((h) => (
        <span key={h.key} className="badge border-red-500 bg-red-500/10 text-red-600" title={h.note}>
          ⚠ {h.label}
          {showNotes && h.note ? <span className="ml-1 font-normal">· {h.note}</span> : null}
        </span>
      ))}
    </div>
  );
}
