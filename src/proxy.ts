// Runs before every matched request (Next.js 16 "proxy", formerly middleware).
// Blocks signed-out users: pages redirect to /signin, API routes get a 401.
// Route handlers still check the session themselves (src/server/session.ts).
import { NextResponse, type NextRequest } from "next/server";
import { readSessionToken } from "@/server/auth-token";

// Paths anyone may visit without signing in.
const PUBLIC_PREFIXES = ["/signin", "/api/auth", "/api/health"];

function isPublic(pathname: string): boolean {
  return PUBLIC_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

export async function proxy(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  if (isPublic(pathname)) return NextResponse.next();

  const token = await readSessionToken(req);
  if (token) return NextResponse.next();

  if (pathname.startsWith("/api/")) {
    return NextResponse.json(
      { error: { code: "unauthorized", message: "Please sign in." } },
      { status: 401 },
    );
  }

  const signInUrl = new URL("/signin", req.url);
  signInUrl.searchParams.set("callbackUrl", `${pathname}${search}`);
  return NextResponse.redirect(signInUrl);
}

export const config = {
  // Everything except Next.js internals and static files.
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)"],
};
