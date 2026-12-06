import { NextResponse } from "next/server";
import { cookies, headers } from "next/headers";
import { COOKIE_NAME, REFRESH_THRESHOLD_SECONDS, cookieOptions, signToken, verifyToken } from "@/lib/auth";
import { getSessionUser } from "@/lib/session";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

/**
 * Silent cookie refresh. Called once per browser session (tracked via sessionStorage on the client).
 * If the JWT is valid but expires within REFRESH_THRESHOLD_SECONDS, re-issues a fresh 30-day cookie.
 * Returns { ok: boolean, refreshed: boolean }.
 *
 * This prevents the "logged out again and again" problem where active users hit the 7- (now 30-) day
 * expiry just because their cookie was never extended during regular use.
 */
export async function POST(req: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, refreshed: false });

  // Check how much time is left on the current token
  const token = cookies().get(COOKIE_NAME)?.value;
  const payload = await verifyToken(token);
  const exp = Number(payload?.exp) || 0;
  const secondsLeft = exp - Math.floor(Date.now() / 1000);

  // Only re-sign if expiry is coming up (< 7 days remaining)
  if (secondsLeft > REFRESH_THRESHOLD_SECONDS) {
    return NextResponse.json({ ok: true, refreshed: false });
  }

  const row = await prisma.user.findUnique({
    where: { id: user.id },
    select: { id: true, username: true, role: true, tokenVersion: true, mustChangePassword: true },
  });
  if (!row) return NextResponse.json({ ok: false, refreshed: false });

  const res = NextResponse.json({ ok: true, refreshed: true });
  const proto = req.headers.get("x-forwarded-proto") ?? new URL(req.url).protocol.replace(":", "");
  const secure = proto === "https";
  res.cookies.set(COOKIE_NAME, await signToken(row), cookieOptions(secure));
  return res;
}
