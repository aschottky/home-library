"use client";

import { usePathname } from "next/navigation";

/** Hides app chrome (the account bar) on public share pages, even for a signed-in visitor. */
export default function HideOnShare({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  return path.startsWith("/s/") ? null : children;
}
