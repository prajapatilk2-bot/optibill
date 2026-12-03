import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { sendResetEmail } from "@/lib/passwordReset";
import { needsEmail } from "@/lib/users";
import { rateLimit } from "@/lib/rateLimit";
import { forgotPasswordSchema } from "@/lib/schemas";
import { HttpError } from "@/lib/http";

export const runtime = "nodejs";

const GENERIC = { ok: true, message: "If this email is registered, you'll receive a reset link shortly." };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// PUBLIC. Always answers the same way, so nobody can find out which emails are registered.
// Only Super Admins / Managers can reset by email; staff passwords are reset by an admin in Settings → Users.
export async function POST(req: NextRequest) {
  // 5 requests per IP per 15 minutes (the same answer for everyone, so nothing is revealed, but nobody can flood a mailbox)
  try {
    rateLimit(req, "forgot-password", 5, 15 * 60_000);
  } catch (e) {
    if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status, headers: e.headers });
    throw e;
  }
  let email = "";
  try {
    const body = await req.json();
    const parsed = forgotPasswordSchema.safeParse(body);
    if (parsed.success) email = parsed.data.email.trim().toLowerCase();
  } catch {}

  const started = Date.now();
  try {
    const user = email && email.length < 200 ? await prisma.user.findUnique({ where: { email } }) : null;
    if (user && user.isActive && needsEmail(user.role)) {
      const base = (process.env.NEXT_PUBLIC_APP_URL || req.nextUrl.origin).replace(/\/+$/, "");
      const r = await sendResetEmail({ id: user.id, name: user.name, email }, base);
      if (r.status === "failed") console.error("Password reset email could not be sent:", r.error);
    }
  } catch (e) {
    // Never reveal failures to the caller; log without the link
    console.error("forgot-password failed:", (e as Error).message);
  }
  // Roughly constant response time, whether or not the email exists
  await sleep(Math.max(0, 700 - (Date.now() - started)));
  return NextResponse.json(GENERIC);
}
