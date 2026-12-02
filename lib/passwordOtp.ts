import { createHmac, randomInt, timingSafeEqual } from "crypto";
import { prisma } from "@/lib/db";
import { HttpError } from "@/lib/http";
import { getShop } from "@/lib/shop";
import { sendEmail } from "@/lib/email";
import { passwordOtpEmail } from "@/lib/emailTemplates";

// Email confirmation of a password change: a 6-digit code (valid 10 minutes, a new one at most once a minute). It lives in a
// PasswordResetToken row with otpType "OTP"; only an HMAC of the code (keyed with the app secret and the user's id) is stored.
// 3 wrong codes lock the user out of this for 10 minutes.
export const OTP_TTL_MS = 10 * 60_000;
export const OTP_COOLDOWN_MS = 60_000;
export const OTP_MAX_ATTEMPTS = 3;
export const OTP_LOCK_MS = 10 * 60_000;
const OTP = "OTP";

const hashOtp = (userId: number, code: string) => createHmac("sha256", process.env.JWT_SECRET ?? "").update(`password-change-otp:${userId}:${code}`).digest("hex");
const minutes = (ms: number) => Math.max(1, Math.ceil(ms / 60_000));

/** j***@gmail.com: the address the code went to, without giving all of it away on screen. */
export function maskEmail(email: string): string {
  const [name, domain] = email.split("@");
  return `${name.slice(0, 1)}***@${domain ?? ""}`;
}

export type OtpSendResult =
  | { status: "sent"; resendInSec: number; expiresInSec: number }
  | { status: "cooldown"; resendInSec: number; expiresInSec: number } // a code was sent less than a minute ago: it is still the one to use
  | { status: "locked"; minutes: number }
  | { status: "failed"; error: string };

const latestOtp = (userId: number) => prisma.passwordResetToken.findFirst({ where: { userId, otpType: OTP }, orderBy: { id: "desc" } });

/** Emails a fresh code (older ones stop working). Not more than one a minute; not while locked. */
export async function sendPasswordOtp(user: { id: number; name: string; email: string }): Promise<OtpSendResult> {
  const now = Date.now();
  const last = await latestOtp(user.id);
  if (last?.lockedUntil && last.lockedUntil.getTime() > now) return { status: "locked", minutes: minutes(last.lockedUntil.getTime() - now) };
  const live = !!last && !last.usedAt && last.expiresAt.getTime() > now;
  if (last && live && now - last.createdAt.getTime() < OTP_COOLDOWN_MS) {
    return { status: "cooldown", resendInSec: Math.ceil((OTP_COOLDOWN_MS - (now - last.createdAt.getTime())) / 1000), expiresInSec: Math.ceil((last.expiresAt.getTime() - now) / 1000) };
  }
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  // asking for a new code does not give back the wrong guesses already made on the old one
  const attempts = live ? last!.attempts : 0;
  const row = await prisma.$transaction(async (tx) => {
    await tx.passwordResetToken.deleteMany({ where: { userId: user.id, otpType: OTP } });
    return tx.passwordResetToken.create({ data: { userId: user.id, otpType: OTP, token: hashOtp(user.id, code), expiresAt: new Date(now + OTP_TTL_MS), attempts } });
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
  if (last?.lockedUntil && last.lockedUntil.getTime() > now) throw new HttpError(429, `Too many wrong codes. Try again in ${minutes(last.lockedUntil.getTime() - now)} minute${minutes(last.lockedUntil.getTime() - now) === 1 ? "" : "s"}.`);
  if (!last || last.usedAt || last.expiresAt.getTime() <= now) throw new HttpError(400, "That code has expired. Click Resend to get a new one.");
  const code = typeof raw === "string" ? raw.replace(/\s+/g, "") : "";
  const given = Buffer.from(hashOtp(userId, /^\d{6}$/.test(code) ? code : "invalid"));
  const stored = Buffer.from(last.token);
  if (/^\d{6}$/.test(code) && given.length === stored.length && timingSafeEqual(given, stored)) return last.id;

  const attempts = last.attempts + 1;
  if (attempts >= OTP_MAX_ATTEMPTS) {
    await prisma.passwordResetToken.update({ where: { id: last.id }, data: { attempts, lockedUntil: new Date(now + OTP_LOCK_MS) } });
    throw new HttpError(429, "Too many wrong codes. This is locked for 10 minutes.");
  }
  await prisma.passwordResetToken.update({ where: { id: last.id }, data: { attempts } });
  const left = OTP_MAX_ATTEMPTS - attempts;
  throw new HttpError(400, `That code is not correct. ${left} ${left === 1 ? "try" : "tries"} left.`);
}
