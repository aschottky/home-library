"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const items = [
  { href: "/", label: "Library", icon: "📚" },
  { href: "/wishlist", label: "Wishlist", icon: "⭐" },
  { href: "/scan", label: "Scan", icon: "📷" },
  { href: "/walls", label: "Walls", icon: "🧱" },
  { href: "/allocate", label: "Plan", icon: "🗂️" },
] as const;

export default function Nav() {
  const path = usePathname();
  if (path === "/login" || path === "/signup" || path.startsWith("/s/")) return null;
  return (
    <nav className="fixed inset-x-0 bottom-0 z-20 border-t border-border bg-card/95 backdrop-blur pb-[env(safe-area-inset-bottom)]">
      <ul className="mx-auto flex max-w-2xl">
        {items.map((it) => {
          const active = it.href === "/" ? path === "/" || path.startsWith("/books") : path.startsWith(it.href);
          return (
            <li key={it.href} className="flex-1">
              <Link
                href={it.href}
                className={`flex flex-col items-center gap-0.5 py-2 text-xs ${active ? "text-accent font-semibold" : "text-muted"}`}
              >
                <span className="text-xl leading-none">{it.icon}</span>
                {it.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
