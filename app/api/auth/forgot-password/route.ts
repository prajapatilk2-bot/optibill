import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getShop } from "@/lib/shop";
import { RESET_COOLDOWN_MS, RESET_TOKEN_TTL_MS, newResetToken } from "@/lib/resetToken";
import { resetEmail, sendMail, smtpConfigured } from "@/lib/mail";
import { needsEmail } from "@/lib/users";

export const runtime = "nodejs";

const GENERIC = { ok: true, message: "If this email is registered, you'll receive a reset link shortly." };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// PUBLIC. Always answers the same way, so nobody can find out which emails are registered.
// Only Super Admins / Managers can reset by email; staff passwords are reset by an admin in Settings → Users.
export async function POST(req: NextRequest) {
  let email = "";
  try {
    const body = await req.json();
    if (typeof body?.email === "string") email = body.email.trim().toLowerCase();
  } catch {}

  const started = Date.now();
  try {
    const user = email && email.length < 200 ? await prisma.user.findUnique({ where: { email } }) : null;
    if (user && user.isActive && needsEmail(user.role)) {
      const recent = await prisma.passwordResetToken.findFirst({
        where: { userId: user.id, createdAt: { gt: new Date(Date.now() - RESET_COOLDOWN_MS) } },
      });
      if (!recent) {
        const { raw, hash } = newResetToken();
        await prisma.$transaction([
          // only the newest link works
          prisma.passwordResetToken.updateMany({ where: { userId: user.id, usedAt: null }, data: { usedAt: new Date() } }),
          prisma.passwordResetToken.create({ data: { userId: user.id, token: hash, expiresAt: new Date(Date.now() + RESET_TOKEN_TTL_MS) } }),
        ]);
        const base = (process.env.NEXT_PUBLIC_APP_URL || req.nextUrl.origin).replace(/\/+$/, "");
        const link = `${base}/reset-password/${raw}`;
        if (smtpConfigured()) {
          const shop = await getShop();
          const mail = resetEmail({ shopName: shop.shopName, logoDataUrl: shop.logo, link, userName: user.name });
          await sendMail({ to: email, subject: `Reset your ${shop.shopName} password`, ...mail });
        } else {
          console.error("Password reset requested but SMTP is not configured (SMTP_HOST / SMTP_PORT / SMTP_USER / SMTP_PASS).");
        }
      }
    }
  } catch (e) {
    // Never reveal failures to the caller; log without the link
    console.error("forgot-password failed:", (e as Error).message);
  }
  // Roughly constant response time, whether or not the email exists
  await sleep(Math.max(0, 700 - (Date.now() - started)));
  return NextResponse.json(GENERIC);
}
