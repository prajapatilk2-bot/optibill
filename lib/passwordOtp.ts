import { createHmac, randomInt, timingSafeEqual } from "crypto";
import { prisma } from "@/lib/db";
import { HttpError } from "@/lib/http";
import { getShop } from "@/lib/shop";
import { sendEmail } from "@/lib/email";
import { passwordOtpEmail } from "@/lib/emailTemplates";

// Email confirmation of a password change: a 6-digit code (valid 10 minutes, a new one at most once a minute). It lives in a
// PasswordResetToken row with otpType "OTP"; only an HMAC of the code (keyed with the app secret and the user's id) is stored.
// 3 wrong codes burn the code completely: the user has to ask for a new one (a new one is at most one a minute).
export const OTP_TTL_MS = 10 * 60_000;
export const OTP_COOLDOWN_MS = 60_000;
export const OTP_MAX_ATTEMPTS = 3;
const OTP = "OTP";

const hashOtp = (userId: number, code: string) => createHmac("sha256", process.env.JWT_SECRET ?? "").update(`password-change-otp:${userId}:${code}`).digest("hex");

/** j***@gmail.com: the address the code went to, without giving all of it away on screen. */
export function maskEmail(email: string): string {
  const [name, domain] = email.split("@");
  return `${name.slice(0, 1)}***@${domain ?? ""}`;
}

export type OtpSendResult =
  | { status: "sent"; resendInSec: number; expiresInSec: number }
  | { status: "cooldown"; resendInSec: number; expiresInSec: number } // a code was sent less than a minute ago: it is still the one to use
  | { status: "failed"; error: string };

const latestOtp = (userId: number) => prisma.passwordResetToken.findFirst({ where: { userId, otpType: OTP }, orderBy: { id: "desc" } });

/** Emails a fresh code (older ones stop working). Not more than one a minute; not while locked. */
export async function sendPasswordOtp(user: { id: number; name: string; email: string }): Promise<OtpSendResult> {
  const now = Date.now();
  const last = await latestOtp(user.id);
  const live = !!last && !last.usedAt && last.expiresAt.getTime() > now;
  if (last && live && now - last.createdAt.getTime() < OTP_COOLDOWN_MS) {
    return { status: "cooldown", resendInSec: Math.ceil((OTP_COOLDOWN_MS - (now - last.createdAt.getTime())) / 1000), expiresInSec: Math.ceil((last.expiresAt.getTime() - now) / 1000) };
  }
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  const row = await prisma.$transaction(async (tx) => {
    await tx.passwordResetToken.deleteMany({ where: { userId: user.id, otpType: OTP } });
    return tx.passwordResetToken.create({ data: { userId: user.id, otpType: OTP, token: hashOtp(user.id, code), expiresAt: new Date(now + OTP_TTL_MS) } });
  });
  const shop = await getShop();
  const mail = passwordOtpEmail({ shopName: shop.shopName, userName: user.name, code });
  const sent = await sendEmail({ to: user.email, subject: `${code} is your ${shop.shopName} verification code`, ...mail });
  if (!sent.ok) {
    await prisma.passwordResetToken.delete({ where: { id: row.id } }).catch(() => {});
    return { status: "failed", error: sent.error };
  }
  return { status: "sent", resendInSec: OTP_COOLDOWN_MS / 1000, expiresInSec: OTP_TTL_MS / 1000 };
}

/** Checks the code the user typed. Returns the row's id (to mark it used); throws a 400 (wrong / expired) or 429 (locked) with a plain message. */
export async function checkPasswordOtp(userId: number, raw: unknown): Promise<number> {
  const now = Date.now();
  const last = await latestOtp(userId);
  if (!last || last.usedAt || last.expiresAt.getTime() <= now) throw new HttpError(400, "That code has expired or is no longer valid. Click Resend to get a new one.");
  const code = typeof raw === "string" ? raw.replace(/\s+/g, "") : "";
  const given = Buffer.from(hashOtp(userId, /^\d{6}$/.test(code) ? code : "invalid"));
  const stored = Buffer.from(last.token);
  if (/^\d{6}$/.test(code) && given.length === stored.length && timingSafeEqual(given, stored)) return last.id;

  const attempts = last.attempts + 1;
  if (attempts >= OTP_MAX_ATTEMPTS) {
    // the code is dead for good: whoever typed the guesses needs a brand new one
    await prisma.passwordResetToken.update({ where: { id: last.id }, data: { attempts, usedAt: new Date() } });
    throw new HttpError(400, "Too many wrong codes. That code is no longer valid: click Resend to get a new one.");
  }
  await prisma.passwordResetToken.update({ where: { id: last.id }, data: { attempts } });
  const left = OTP_MAX_ATTEMPTS - attempts;
  throw new HttpError(400, `That code is not correct. ${left} ${left === 1 ? "try" : "tries"} left.`);
}
