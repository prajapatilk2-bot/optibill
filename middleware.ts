import { NextRequest, NextResponse } from "next/server";
import { COOKIE_NAME, verifyToken } from "@/lib/auth";

// Every page and API route requires a valid JWT cookie, except the login page and login API.
export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const isLoginPage = pathname === "/login";
  const isPublicApi = pathname === "/api/auth/login";
  const isApi = pathname.startsWith("/api/");

  const user = await verifyToken(req.cookies.get(COOKIE_NAME)?.value);

  if (isPublicApi) return NextResponse.next();
  if (isLoginPage) {
    return user ? NextResponse.redirect(new URL("/dashboard", req.url)) : NextResponse.next();
  }
  if (!user) {
    if (isApi) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    return NextResponse.redirect(new URL("/login", req.url));
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
