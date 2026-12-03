import { NextRequest, NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/db";
import { hashToken, isUuid } from "@/lib/resetToken";
import { MIN_PASSWORD } from "@/lib/users";
import { clientIp, rateLimit } from "@/lib/rateLimit";
import { logSecurity } from "@/lib/securityLog";
import { resetPasswordSchema } from "@/lib/schemas";
import { HttpError } from "@/lib/http";

// PUBLIC (the emailed single-use token is the credential): set a new password.
export async function POST(req: NextRequest) {
  try {
    rateLimit(req, "reset-password", 10, 15 * 60_000); // 10 tries per IP per 15 minutes (the token is 64 random hex characters: guessing is hopeless anyway)
  } catch (e) {
    if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status, headers: e.headers });
    throw e;
  }
  let body: { token?: unknown; password?: unknown; confirm?: unknown } = {};
  try {
    body = await req.json();
  } catch {}
  if (!resetPasswordSchema.safeParse(body).success) return NextResponse.json({ error: "This reset link is invalid or has expired. Please request a new one." }, { status: 400 });
  const token = typeof body.token === "string" ? body.token : "";
  const password = typeof body.password === "string" ? body.password : "";
  const confirm = typeof body.confirm === "string" ? body.confirm : "";

  if (password.length < MIN_PASSWORD) return NextResponse.json({ error: `Password must be at least ${MIN_PASSWORD} characters` }, { status: 400 });
  if (password.length > 100) return NextResponse.json({ error: "Password is too long" }, { status: 400 });
  if (password !== confirm) return NextResponse.json({ error: "The two passwords don't match" }, { status: 400 });

  const row = isUuid(token) ? await prisma.passwordResetToken.findUnique({ where: { token: hashToken(token) }, include: { user: true } }) : null;
  if (!row || row.usedAt || row.expiresAt < new Date() || !row.user.isActive) {
    return NextResponse.json({ error: "This reset link is invalid or has expired. Please request a new one." }, { status: 400 });
  }

  const now = new Date();
  // Single use, claimed atomically BEFORE anything else: two requests with the same link can't both win
  const claimed = await prisma.passwordResetToken.updateMany({ where: { id: row.id, usedAt: null }, data: { usedAt: now } });
  if (claimed.count !== 1) return NextResponse.json({ error: "This reset link is invalid or has expired. Please request a new one." }, { status: 400 });
  await prisma.$transaction([
    // passwordChangedAt + tokenVersion sign the user out of every older login; a reset also lifts a lockout
    prisma.user.update({ where: { id: row.userId }, data: { passwordHash: await bcrypt.hash(password, 10), passwordChangedAt: now, mustChangePassword: false, tokenVersion: { increment: 1 }, lockedUntil: null } }),
    // burn any other open links as well
    prisma.passwordResetToken.updateMany({ where: { userId: row.userId, usedAt: null }, data: { usedAt: now } }),
  ]);
  logSecurity("PASSWORD_RESET", { ip: clientIp(req), userId: String(row.userId), details: "password reset through an emailed link" });
  return NextResponse.json({ ok: true });
}
