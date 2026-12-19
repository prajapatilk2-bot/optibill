import { NextRequest, NextResponse } from "next/server";
import { COOKIE_NAME, verifyToken } from "@/lib/auth";

// Pages / APIs anyone can open without logging in.
const isPublic = (p: string) =>
  p === "/login" ||
  p === "/api/auth/login" ||
  p === "/api/auth/logout" ||
  p === "/api/auth/invalid-session" ||
  p === "/terms" || // legal pages: readable by anyone
  p === "/privacy" ||
  p === "/contact" ||
  p === "/tos" ||
  p === "/pp" ||
  p === "/subscription-expired" || // shown to a locked-out shop (no navigation on it)
  p === "/reset-password" || // ?token=… (redirects to /reset-password/<token>)
  p === "/api/license/owner-reset" || // the vendor asks a client deployment to email its owner a reset link (licence key is the credential)
  p === "/api/ping" || // wakes the server (see app/api/ping)
  p === "/api/health" || // health check endpoint for uptime monitors
  p === "/api/license/check" || // called by client deployments with their licence key
  p === "/api/cron/check-subscriptions" || // protected by CRON_SECRET
  p === "/api/cron/check-whatsapp" || // protected by CRON_SECRET
  p === "/api/cron/backup" || // protected by CRON_SECRET (Vercel Cron sends no login cookie)
  p === "/api/manifest.json" || // the dynamic manifest (same reason)
  p === "/manifest.webmanifest" || // PWA files are fetched without a login (the browser asks for the manifest without cookies)
  p === "/sw.js" ||
  p === "/icon-192.png" ||
  p === "/icon.png" ||
  p === "/icon-512.png" ||
  p === "/api/favicon" || // the shop's own app icon (browsers fetch icons without cookies)
  p === "/forgot-password" ||
  p === "/api/auth/forgot-password" ||
  p === "/api/auth/reset-password" ||
  p.startsWith("/reset-password/") ||
  p.startsWith("/track/") ||
  p === "/api/companion/login" || // the Android companion app signs in here (brute-force protection is the login route's own)
  p === "/api/shop/payment-notification" || // the companion app reports a payment notification (Bearer token, checked in the route)
  p.startsWith("/pay/") || // an advance-payment link sent on WhatsApp (a random id is the key)
  p === "/api/upi/callback" || // a UPI app may open this after paying: it only raises a hint for the shop, it never confirms anything
  /^\/api\/shop\/1\/qr$/.test(p) || // the shop's counter QR, drawn from its UPI ID each time (nothing stored)
  /^\/api\/pending-payment\/[^/]+\/(opened|qr|customer-confirm)$/.test(p) || // the QR is drawn fresh from the request (410 once it is paid or expired); "opened" records nothing
  /^\/bills\/\d+\/thermal$/.test(p) || // the narrow receipt: opens without a login but the page itself needs the bill's secret ?token=
  p.startsWith("/api/track/") ||
  p.startsWith("/api/master/"); // the vendor's master panel (X-Master-Key = this deployment's licence key, checked in the route)

// Only the vendor's own panel and the licence key stay gated by role here. Everything else is a per-user PERMISSION (see lib/permissions.ts):
// the cookie only knows the role, so every API route and every restricted page checks the user's saved permissions against the
// database (lib/session.ts requirePermission / the page layouts), which also makes a changed permission apply immediately.
const SUPER_ADMIN_ONLY = ["/api/settings/license"];
// The vendor's client panel
const MASTER_ONLY = ["/admin", "/api/admin"];

const matches = (p: string, prefixes: string[]) => prefixes.some((x) => p === x || p.startsWith(x + "/"));

// Coarse role gate based on the login cookie. Every API route and restricted page ALSO re-checks the
// user against the database (see lib/session.ts), so deactivated users / changed roles apply instantly.
export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const isApi = pathname.startsWith("/api/");
  // the route handlers read this to say WHAT was asked in the security log (never trusted for access decisions)
  const pass = () => {
    const h = new Headers(req.headers);
    h.set("x-op-path", `${req.method} ${pathname}`);
    return NextResponse.next({ request: { headers: h } });
  };

  const payload = await verifyToken(req.cookies.get(COOKIE_NAME)?.value);
  // Tokens issued before multi-user support carry no role: treat them as logged out.
  const role = typeof payload?.role === "string" ? payload.role : null;

  if (pathname === "/login") {
    // ?expired=1 is set when the account was deactivated, to avoid a redirect loop.
    if (role && !req.nextUrl.searchParams.has("expired")) return NextResponse.redirect(new URL(payload?.mcp === true ? "/change-password" : "/dashboard", req.url));
    return pass();
  }
  if (isPublic(pathname)) return pass();

  if (!role) {
    // A cookie that is present but not valid goes to a route that logs forged ones; no cookie at all is a plain 401
    if (isApi) return req.cookies.get(COOKIE_NAME)?.value ? NextResponse.rewrite(new URL("/api/auth/invalid-session", req.url)) : NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    return NextResponse.redirect(new URL("/login", req.url));
  }

  // A new account with a temporary password can only reach the change-password page and its endpoint
  // (the pages and APIs also re-check this against the database)
  // (/api/auth/refresh-session re-issues a cookie whose flag is out of date, see that route)
  if (payload?.mcp === true && pathname !== "/change-password" && pathname !== "/api/auth/change-password" && pathname !== "/api/auth/refresh-session") {
    if (isApi) return NextResponse.json({ error: "Please set a new password first", code: "PASSWORD_CHANGE_REQUIRED" }, { status: 403 });
    // Only a page being OPENED (GET / HEAD) is redirected. A form posted to a page is never answered with a redirect to /change-password
    // (that turns a POST into a GET and loses the submission): the page's own database check still refuses it.
    if (req.method === "GET" || req.method === "HEAD") return NextResponse.redirect(new URL("/change-password", req.url));
  }

  const forbidden =
    (matches(pathname, MASTER_ONLY) && role !== "MASTER_ADMIN") ||
    (matches(pathname, SUPER_ADMIN_ONLY) && role !== "SUPER_ADMIN" && role !== "MASTER_ADMIN");
  if (forbidden) {
    if (isApi) return NextResponse.json({ error: "You don't have permission to do this" }, { status: 403 });
    return NextResponse.redirect(new URL("/dashboard", req.url));
  }
  return pass();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
