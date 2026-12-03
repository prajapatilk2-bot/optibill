import { NextRequest, NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/db";
import { COOKIE_NAME, cookieOptions, signToken } from "@/lib/auth";
import { clientIp, count, hit, throttleDisabled } from "@/lib/rateLimit";
import { logSecurity } from "@/lib/securityLog";
import { IP_MAX_FAILS, IP_WINDOW_MS, LOCK_AFTER_FAILS, LOCK_MS, backoffSeconds, recentFailures, userTag } from "@/lib/loginGuard";
import { loginSchema } from "@/lib/schemas";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const tooMany = (seconds: number, message: string) =>
  NextResponse.json({ error: message }, { status: 429, headers: { "Retry-After": String(seconds) } });
const minutes = (s: number) => Math.max(1, Math.ceil(s / 60));

// PUBLIC. Brute-force protection:
//  - 5 failed logins per IP per 15 minutes -> 429 with Retry-After
//  - 3 failures in a row on one login name -> the next answers wait 2 s, 4 s, 8 s
//  - 10 failures on one login name within an hour -> that account is locked for 30 minutes
//  - every success / failure / lockout is written to the security log (IP, login name, time; never the password)
export async function POST(req: NextRequest) {
  const ip = clientIp(req);
  const throttle = !throttleDisabled();
  const ipKey = `login-fail:ip:${ip}`;

  if (throttle) {
    const c = count(ipKey, IP_WINDOW_MS);
    if (c.count >= IP_MAX_FAILS) {
      logSecurity("SUSPICIOUS_REQUEST", { ip, details: `login blocked: ${IP_MAX_FAILS} failed attempts from this IP in 15 minutes`, onceKey: ipKey });
      return tooMany(c.retryAfter, `Too many failed login attempts. Please try again in ${minutes(c.retryAfter)} minute${minutes(c.retryAfter) === 1 ? "" : "s"}.`);
    }
  }

  let raw: unknown = {};
  try {
    raw = await req.json();
  } catch {}
  const parsed = loginSchema.safeParse(raw);
  if (!parsed.success) return NextResponse.json({ error: "Enter your username and password" }, { status: 400 });
  const { username, password } = parsed.data;
  const ident = username.toLowerCase();

  // The login name is the username or, for owners and managers, their email address
  const user = await prisma.user.findFirst({ where: { OR: [{ username: { equals: username, mode: "insensitive" } }, { email: ident }] } });

  // A locked account is refused whatever password is typed
  if (user?.lockedUntil && user.lockedUntil.getTime() > Date.now()) {
    const wait = Math.ceil((user.lockedUntil.getTime() - Date.now()) / 1000);
    hit(ipKey, 1_000_000, IP_WINDOW_MS);
    logSecurity("LOGIN_FAIL", { ip, userId: String(user.id), details: `${userTag(ident)} refused: account is locked` });
    return tooMany(wait, `This account is temporarily locked after too many failed attempts. Try again in ${minutes(wait)} minute${minutes(wait) === 1 ? "" : "s"}.`);
  }

  // Progressive back-off after repeated failures (applies to unknown names too, so it reveals nothing)
  if (throttle) {
    const wait = backoffSeconds(await recentFailures(ident));
    if (wait > 0) await sleep(wait * 1000);
  }

  // Always run a compare so response time doesn't reveal whether the username exists.
  const hash = user?.passwordHash ?? "$2a$10$invalidinvalidinvalidinvalidinvalidinvalidinvalidinvalidin";
  const valid = await bcrypt.compare(password, hash);
  if (!user || !valid) {
    hit(ipKey, 1_000_000, IP_WINDOW_MS);
    await prisma.securityLog.create({ data: { eventType: "LOGIN_FAIL", ip, userId: user ? String(user.id) : null, details: `${userTag(ident)} wrong ${user ? "password" : "username"}` } }).catch(() => {});
    if (user && (await recentFailures(ident)) >= LOCK_AFTER_FAILS) {
      const until = new Date(Date.now() + LOCK_MS);
      await prisma.user.update({ where: { id: user.id }, data: { lockedUntil: until } });
      await prisma.securityLog.create({ data: { eventType: "ACCOUNT_LOCKED", ip, userId: String(user.id), details: `${userTag(ident)} locked for 30 minutes after ${LOCK_AFTER_FAILS} failed logins` } }).catch(() => {});
      return tooMany(LOCK_MS / 1000, "This account has been locked for 30 minutes after too many failed attempts.");
    }
    return NextResponse.json({ error: "Invalid credentials" }, { status: 401 });
  }
  if (!user.isActive) {
    logSecurity("LOGIN_FAIL", { ip, userId: String(user.id), details: `${userTag(ident)} refused: account is deactivated` });
    return NextResponse.json({ error: "This account has been deactivated. Please contact the shop owner." }, { status: 403 });
  }

  if (user.lockedUntil) await prisma.user.update({ where: { id: user.id }, data: { lockedUntil: null } }); // an old, finished lock
  await prisma.securityLog.create({ data: { eventType: "LOGIN_SUCCESS", ip, userId: String(user.id), details: `${userTag(ident)} ok` } }).catch(() => {});
  const token = await signToken(user);
  const secure = req.nextUrl.protocol === "https:" || req.headers.get("x-forwarded-proto") === "https";
  const res = NextResponse.json({ ok: true, mustChangePassword: user.mustChangePassword });
  res.cookies.set(COOKIE_NAME, token, cookieOptions(secure));
  return res;
}
