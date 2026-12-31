import Link from "next/link";
import { getCurrentLibrary, getUser } from "@/lib/auth";

/** Top bar: which library you're in, plus settings. Renders nothing when signed out. */
export default async function Header() {
  const user = await getUser();
  if (!user) return null;
  const library = await getCurrentLibrary(user);
  return (
    <div className="mb-3 flex items-center justify-between text-sm">
      <Link href="/libraries" className="badge border-accent text-accent hover:opacity-80" title="Switch library">
        📚 {library.name} ▾
      </Link>
      <Link href="/settings" className="text-muted hover:text-foreground" title="Settings">
        ⚙️ {user.name || user.email}
      </Link>
    </div>
  );
}
