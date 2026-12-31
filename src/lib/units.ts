/**
 * Storage and the planner work in millimetres. The UI shows and accepts inches.
 */
export const MM_PER_IN = 25.4;

export function mmToIn(mm: number): number {
  return mm / MM_PER_IN;
}

export function inToMm(inches: number): number {
  return Math.round(inches * MM_PER_IN);
}

/** "36.5 in" style, trimmed to at most one decimal. */
export function fmtIn(mm: number | null | undefined, unit = " in"): string {
  if (mm == null) return "—";
  const v = mmToIn(mm);
  return `${v % 1 === 0 ? v.toFixed(0) : v.toFixed(1)}${unit}`;
}

/** Feet and inches for long runs of shelf, e.g. 12' 6". */
export function fmtFtIn(mm: number | null | undefined): string {
  if (mm == null) return "—";
  const total = Math.round(mmToIn(mm));
  const ft = Math.floor(total / 12);
  const inch = total % 12;
  return ft ? `${ft}′ ${inch}″` : `${inch}″`;
}

/** Inches with one decimal for form default values. */
export function inValue(mm: number | null | undefined): string {
  return mm == null ? "" : (Math.round(mmToIn(mm) * 10) / 10).toString();
}
