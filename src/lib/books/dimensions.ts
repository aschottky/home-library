/**
 * Spine width and height estimates when a book hasn't been measured.
 * Rough but good enough for shelf planning. Values in millimetres.
 */

import { categoryOf } from "../categories";

export type Format = "hardcover" | "paperback" | "unknown";

export function estimateSpineWidthMm(pageCount: number | null | undefined, format: Format): number {
  const pages = pageCount && pageCount > 0 ? pageCount : 280;
  // ~0.0625 mm per leaf-side for typical paper, plus cover boards.
  switch (format) {
    case "hardcover":
      return Math.round(pages * 0.07 + 10);
    case "paperback":
      return Math.round(pages * 0.0625 + 3);
    default:
      return Math.round(pages * 0.066 + 6);
  }
}

export function estimateHeightMm(format: Format): number {
  switch (format) {
    case "hardcover":
      return 240;
    case "paperback":
      return 200;
    default:
      return 215;
  }
}

export function effectiveSpineWidth(book: {
  spineWidthMm: number | null;
  pageCount: number | null;
  format: string;
  category?: string | null;
  dimensionsSource?: string;
}): number {
  // Without a page count the stored estimate assumes 280 pages, far too thick for a picture book:
  // go by what is typical for the category instead.
  const typical = !book.pageCount && book.dimensionsSource !== "measured" ? categoryOf(book.category)?.spineMm : undefined;
  if (typical) return typical;
  return book.spineWidthMm ?? estimateSpineWidthMm(book.pageCount, book.format as Format);
}

export function effectiveHeight(book: { heightMm: number | null; format: string }): number {
  return book.heightMm ?? estimateHeightMm(book.format as Format);
}

/** Along-the-shelf room one pile of flat-lying books takes: a typical cover width plus a little air. */
export const FLAT_PILE_WIDTH_MM = 160;

/**
 * How much "spine length" a shelf can hold. Upright shelves hold books side by side
 * across their width. Flat shelves (low cubbies) hold piles: as many piles as fit
 * across the width, each as tall as the clearance. A flat shelf with unknown
 * clearance holds nothing until its height is entered.
 */
export function shelfCapacityMm(s: { widthMm: number; clearanceMm: number | null; orientation: string }): number {
  if (s.orientation === "none") return 0; // a countertop, cabinet or display surface: in the app, but not for books
  if (s.orientation !== "flat") return s.widthMm;
  if (!s.clearanceMm) return 0;
  return Math.floor(s.widthMm / FLAT_PILE_WIDTH_MM) * s.clearanceMm;
}
