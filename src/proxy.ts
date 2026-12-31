import { NextResponse, type NextRequest } from "next/server";
import { findActiveShare } from "@/lib/share";

const PUBLIC = new Set(["/login", "/signup"]);
const SESSION_COOKIE = "lib_session";

/**
 * Optimistic auth gate: pages need a session cookie; the pages themselves validate it.
 * Share links (/s/<token>) are public. They are checked here so an unknown or switched-off link
 * gets a real 404 status: the page streams, and a 404 thrown while streaming would arrive as 200.
 */
export async function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (pathname.startsWith("/s/")) {
    const token = pathname.slice(3);
    if (!(await findActiveShare(token))) {
      // Rewrite to a path no route matches: the app's own 404 page, with a 404 status.
      return NextResponse.rewrite(new URL("/s", req.url));
    }
    return NextResponse.next();
  }
  const signedIn = Boolean(req.cookies.get(SESSION_COOKIE)?.value);
  if (!signedIn && !PUBLIC.has(pathname)) {
    const url = new URL("/login", req.url);
    if (pathname !== "/") url.searchParams.set("next", pathname);
    return NextResponse.redirect(url);
  }
  if (signedIn && pathname === "/login" && req.nextUrl.searchParams.has("expired")) {
    // The page found no valid session behind the cookie: drop it so the login page can render.
    const res = NextResponse.next();
    res.cookies.delete(SESSION_COOKIE);
    return res;
  }
  if (signedIn && PUBLIC.has(pathname)) return NextResponse.redirect(new URL("/", req.url));
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!api|_next|favicon.ico|icon.svg|og-shared-library.png|manifest.webmanifest).*)"],
};
