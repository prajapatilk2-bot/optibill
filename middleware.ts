import { NextRequest, NextResponse } from "next/server";
import { COOKIE_NAME, verifyToken } from "@/lib/auth";

// Pages / APIs anyone can open without logging in.
const isPublic = (p: string) =>
  p === "/login" ||
  p === "/api/auth/login" ||
  p === "/api/auth/logout" ||
  p === "/terms" || // legal pages: readable by anyone
  p === "/privacy" ||
  p === "/tos" ||
  p === "/pp" ||
  p === "/subscription-expired" || // shown to a locked-out shop (no navigation on it)
  p === "/reset-password" || // ?token=… (redirects to /reset-password/<token>)
  p === "/api/license/owner-reset" || // the vendor asks a client deployment to email its owner a reset link (licence key is the credential)
  p === "/api/ping" || // wakes the server (see app/api/ping)
  p === "/api/license/check" || // called by client deployments with their licence key
  p === "/api/cron/check-subscriptions" || // protected by CRON_SECRET
  p === "/api/cron/check-whatsapp" || // protected by CRON_SECRET
  p === "/manifest.webmanifest" || // PWA files are fetched without a login (the browser asks for the manifest without cookies)
  p === "/sw.js" ||
  p === "/icon-192.png" ||
  p === "/icon-512.png" ||
  p === "/api/shop-icon" || // the shop's own app icon (browsers fetch icons without cookies)
  p === "/forgot-password" ||
  p === "/api/auth/forgot-password" ||
  p === "/api/auth/reset-password" ||
  p.startsWith("/reset-password/") ||
  p.startsWith("/track/") ||
  p.startsWith("/api/track/");

const SUPER_ADMIN_ONLY = ["/api/users", "/api/settings/users", "/api/settings/license", "/api/export"];
// The vendor's client panel
const MASTER_ONLY = ["/admin", "/api/admin"];
// Super Admin + Manager. (/settings: a Manager sees only the Tax / GST tab; the API enforces the rest)
const FINANCE_ONLY = ["/expenses", "/reports", "/stock", "/settings", "/api/expenses", "/api/reports", "/api/whatsapp", "/suppliers", "/purchases", "/api/suppliers", "/api/purchases", "/reminders", "/api/reminders", "/recycle-bin", "/api/recycle-bin"];

const matches = (p: string, prefixes: string[]) => prefixes.some((x) => p === x || p.startsWith(x + "/"));

// Coarse role gate based on the login cookie. Every API route and restricted page ALSO re-checks the
// user against the database (see lib/session.ts), so deactivated users / changed roles apply instantly.
export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const isApi = pathname.startsWith("/api/");

  const payload = await verifyToken(req.cookies.get(COOKIE_NAME)?.value);
  // Tokens issued before multi-user support carry no role: treat them as logged out.
  const role = typeof payload?.role === "string" ? payload.role : null;

  if (pathname === "/login") {
    // ?expired=1 is set when the account was deactivated, to avoid a redirect loop.
    if (role && !req.nextUrl.searchParams.has("expired")) return NextResponse.redirect(new URL(payload?.mcp === true ? "/change-password" : "/dashboard", req.url));
    return NextResponse.next();
  }
  if (isPublic(pathname)) return NextResponse.next();

  if (!role) {
    if (isApi) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    return NextResponse.redirect(new URL("/login", req.url));
  }

  // A new account with a temporary password can only reach the change-password page and its endpoint
  // (the pages and APIs also re-check this against the database)
  if (payload?.mcp === true && pathname !== "/change-password" && pathname !== "/api/auth/change-password") {
    if (isApi) return NextResponse.json({ error: "Please set a new password first", code: "PASSWORD_CHANGE_REQUIRED" }, { status: 403 });
    return NextResponse.redirect(new URL("/change-password", req.url));
  }

  const forbidden =
    (matches(pathname, MASTER_ONLY) && role !== "MASTER_ADMIN") ||
    (matches(pathname, SUPER_ADMIN_ONLY) && role !== "SUPER_ADMIN" && role !== "MASTER_ADMIN") ||
    (matches(pathname, FINANCE_ONLY) && pathname !== "/api/whatsapp/status" && role !== "SUPER_ADMIN" && role !== "MASTER_ADMIN" && role !== "MANAGER");
  if (forbidden) {
    if (isApi) return NextResponse.json({ error: "You don't have permission to do this" }, { status: 403 });
    return NextResponse.redirect(new URL("/dashboard", req.url));
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
