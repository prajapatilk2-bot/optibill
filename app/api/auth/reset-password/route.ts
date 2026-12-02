import { NextRequest, NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/db";
import { hashToken, isUuid } from "@/lib/resetToken";
import { MIN_PASSWORD } from "@/lib/users";

// PUBLIC (the emailed single-use token is the credential): set a new password.
export async function POST(req: NextRequest) {
  let body: { token?: unknown; password?: unknown; confirm?: unknown } = {};
  try {
    body = await req.json();
  } catch {}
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
  await prisma.$transaction([
    // passwordChangedAt signs the user out of every older login
    prisma.user.update({ where: { id: row.userId }, data: { passwordHash: await bcrypt.hash(password, 10), passwordChangedAt: now, mustChangePassword: false } }),
    // single use: burn this link and any other open ones
    prisma.passwordResetToken.updateMany({ where: { userId: row.userId, usedAt: null }, data: { usedAt: now } }),
  ]);
  return NextResponse.json({ ok: true });
}
