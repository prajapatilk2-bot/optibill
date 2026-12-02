import { NextRequest, NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/db";
import { COOKIE_NAME, cookieOptions, signToken } from "@/lib/auth";

export async function POST(req: NextRequest) {
  let body: { username?: unknown; password?: unknown } = {};
  try {
    body = await req.json();
  } catch {}
  const username = typeof body.username === "string" ? body.username.trim() : "";
  const password = typeof body.password === "string" ? body.password : "";

  // The login name is the username or, for owners and managers, their email address
  const user = username
    ? await prisma.user.findFirst({ where: { OR: [{ username: { equals: username, mode: "insensitive" } }, { email: username.toLowerCase() }] } })
    : null;
  // Always run a compare so response time doesn't reveal whether the username exists.
  const hash = user?.passwordHash ?? "$2a$10$invalidinvalidinvalidinvalidinvalidinvalidinvalidinvalidin";
  const valid = await bcrypt.compare(password, hash);
  if (!user || !valid) {
    return NextResponse.json({ error: "Invalid credentials" }, { status: 401 });
  }
  if (!user.isActive) {
    return NextResponse.json({ error: "This account has been deactivated. Please contact the shop owner." }, { status: 403 });
  }

  const token = await signToken(user);
  const secure = req.nextUrl.protocol === "https:" || req.headers.get("x-forwarded-proto") === "https";
  const res = NextResponse.json({ ok: true, mustChangePassword: user.mustChangePassword });
  res.cookies.set(COOKIE_NAME, token, cookieOptions(secure));
  return res;
}
