import { prisma } from "@/lib/db";
import { getShop } from "@/lib/shop";
import { RESET_COOLDOWN_MS, RESET_TOKEN_TTL_MS, newResetToken } from "@/lib/resetToken";
import { sendEmail } from "@/lib/email";
import { passwordResetEmail } from "@/lib/emailTemplates";

export type ResetSendResult = { status: "sent"; via: "resend" | "smtp" | "log" } | { status: "cooldown" } | { status: "failed"; error: string };

/**
 * Makes a fresh single-use reset link for the user (older open links stop working) and emails it.
 * At most one email per minute per user (so nobody can be flooded). The link is never returned or logged.
 */
export async function sendResetEmail(user: { id: number; name: string; email: string }, baseUrl: string): Promise<ResetSendResult> {
  const recent = await prisma.passwordResetToken.findFirst({ where: { userId: user.id, otpType: null, createdAt: { gt: new Date(Date.now() - RESET_COOLDOWN_MS) } } });
  if (recent) return { status: "cooldown" };

  const { raw, hash } = newResetToken();
  await prisma.$transaction([
    prisma.passwordResetToken.updateMany({ where: { userId: user.id, usedAt: null, otpType: null }, data: { usedAt: new Date() } }),
    prisma.passwordResetToken.create({ data: { userId: user.id, token: hash, expiresAt: new Date(Date.now() + RESET_TOKEN_TTL_MS) } }),
  ]);
  const link = `${baseUrl.replace(/\/+$/, "")}/reset-password/${raw}`;
  const shop = await getShop();
  const mail = passwordResetEmail({ shopName: shop.shopName, userName: user.name, link });
  const sent = await sendEmail({ to: user.email, subject: `Reset your ${shop.shopName} password`, ...mail });
  return sent.ok ? { status: "sent", via: sent.via } : { status: "failed", error: sent.error };
}
