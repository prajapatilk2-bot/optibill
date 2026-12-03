import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { COOKIE_NAME, cookieOptions, signToken } from "@/lib/auth";
import { getSessionUser } from "@/lib/session";

export const dynamic = "force-dynamic";

// Re-issues the login cookie from what the database says NOW, then goes on to the app. The cookie carries a "must change password" flag
// (so the middleware can send a new account to /change-password); if that flag is out of date (the password was changed but the old
// cookie is still in the browser) every page would bounce back to /change-password and that page would bounce back: a loop.
// /change-password sends such a user here, once, and the loop is over. It never trusts the old flag: a user who really still has a
// temporary password goes back to /change-password.
export async function GET(req: Request) {
  const url = new URL(req.url);
  const to = (path: string) => NextResponse.redirect(new URL(path, url.origin));
  const user = await getSessionUser();
  if (!user) return to("/login");
  if (user.mustChangePassword) return to("/change-password");
  const row = await prisma.user.findUnique({ where: { id: user.id }, select: { id: true, username: true, role: true, tokenVersion: true, mustChangePassword: true } });
  if (!row) return to("/login");
  const res = to("/dashboard");
  const secure = url.protocol === "https:" || req.headers.get("x-forwarded-proto") === "https";
  res.cookies.set(COOKIE_NAME, await signToken(row), cookieOptions(secure));
  return res;
}
