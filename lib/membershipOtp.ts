import bcrypt from "bcryptjs";
import { createHash, randomBytes, randomInt, timingSafeEqual } from "crypto";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { HttpError } from "@/lib/http";
import { getShop } from "@/lib/shop";
import { sendWhatsAppDetailed } from "@/lib/whatsappServer";
import { mobileKey } from "@/lib/benefits";

// WhatsApp one-time codes that confirm the CUSTOMER is using their membership. Flow:
//   1. sendMembershipOtp   -> a 6-digit code goes to the customer's WhatsApp (valid 10 min, a new one at most once a minute,
//                             5 an hour per number). Only a bcrypt hash of it is stored.
//   2. verifyMembershipOtp -> the code the customer read out. 3 wrong codes burn it. A right one returns a one-time token
//                             (valid 20 min, stored hashed) that the bill must present.
//   3. consumeOtpToken     -> inside the bill's own transaction: the token is checked against the number and the membership / plan
//                             it was issued for and used up, so one OTP can pay for ONE bill only (and a failed bill gives it back).
/** Daily clean-up: one-time codes are useless after minutes, so anything older than 2 days goes; reset links a week after they expired. */
export async function purgeStaleCodes(): Promise<{ otp: number; resets: number }> {
  const now = Date.now();
  const otp = (await prisma.otpChallenge.deleteMany({ where: { createdAt: { lt: new Date(now - 2 * 86_400_000) } } })).count;
  const resets = (await prisma.passwordResetToken.deleteMany({ where: { expiresAt: { lt: new Date(now - 7 * 86_400_000) } } })).count;
  return { otp, resets };
}

export const OTP_TTL_MS = 10 * 60_000;
export const TOKEN_TTL_MS = 20 * 60_000;
export const OTP_COOLDOWN_MS = 60_000;
export const OTP_MAX_ATTEMPTS = 3;
export const OTP_MAX_PER_HOUR = 5;

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

export type OtpTarget = { membershipId?: number; planId?: number };

export type MembershipOtpSend = { challengeId: number; expiresInSec: number; resendInSec: number; reused: boolean };

/** Sends a fresh code to the customer's WhatsApp. Throws a plain-language HttpError when it can't. */
export async function sendMembershipOtp(mobile: string, target: OtpTarget): Promise<MembershipOtpSend> {
  const key = mobileKey(mobile);
  if (key.length < 10) throw new HttpError(400, "Enter the customer's 10-digit mobile number first");
  if ((target.membershipId == null) === (target.planId == null)) throw new HttpError(400, "Choose a membership or a plan");
  const now = Date.now();

  const last = await prisma.otpChallenge.findFirst({ where: { mobileKey: key }, orderBy: { id: "desc" } });
  if (last && now - last.createdAt.getTime() < OTP_COOLDOWN_MS) {
    const sameTarget = (last.membershipId ?? null) === (target.membershipId ?? null) && (last.planId ?? null) === (target.planId ?? null);
    const live = !last.consumedAt && !last.verifiedAt && last.expiresAt.getTime() > now && last.attempts < OTP_MAX_ATTEMPTS;
    const wait = Math.ceil((OTP_COOLDOWN_MS - (now - last.createdAt.getTime())) / 1000);
    if (sameTarget && live) return { challengeId: last.id, expiresInSec: Math.ceil((last.expiresAt.getTime() - now) / 1000), resendInSec: wait, reused: true }; // the code sent a moment ago is still the one to use
    throw new HttpError(429, `A code was sent a moment ago. Please wait ${wait} seconds before asking for another.`);
  }
  const lastHour = await prisma.otpChallenge.count({ where: { mobileKey: key, createdAt: { gt: new Date(now - 3_600_000) } } });
  if (lastHour >= OTP_MAX_PER_HOUR) throw new HttpError(429, "Too many codes were requested for this number. Please try again in an hour.");

  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  const row = await prisma.otpChallenge.create({
    data: { mobileKey: key, membershipId: target.membershipId ?? null, planId: target.planId ?? null, codeHash: await bcrypt.hash(code, 10), expiresAt: new Date(now + OTP_TTL_MS) },
  });
  const shop = await getShop();
  const sent = await sendWhatsAppDetailed(mobile, `*${shop.shopName}*\n\nYour membership verification code is *${code}*.\n\nShare it with our staff only to use your membership benefits on today's bill. It is valid for 10 minutes. If you did not ask for this, please ignore it.`);
  if (!sent.ok) {
    await prisma.otpChallenge.delete({ where: { id: row.id } }).catch(() => {});
    throw new HttpError(sent.connection ? 503 : 400, `The code could not be sent on WhatsApp. ${sent.error}`);
  }
  return { challengeId: row.id, expiresInSec: OTP_TTL_MS / 1000, resendInSec: OTP_COOLDOWN_MS / 1000, reused: false };
}

/** Checks the code the customer read out. Returns the one-time token the bill must carry. */
export async function verifyMembershipOtp(challengeId: number, mobile: string, rawCode: unknown): Promise<{ token: string; validForSec: number }> {
  const key = mobileKey(mobile);
  const ch = await prisma.otpChallenge.findUnique({ where: { id: challengeId } });
  const now = Date.now();
  if (!ch || ch.mobileKey !== key || ch.consumedAt || ch.verifiedAt || ch.expiresAt.getTime() <= now) throw new HttpError(400, "That code has expired or is no longer valid. Ask for a new one.");

  // Every guess is counted BEFORE the code is compared, in one atomic step: any number of simultaneous requests together
  // still get only OTP_MAX_ATTEMPTS guesses (a guess that finds the limit already reached is refused without being checked).
  const claimed = await prisma.otpChallenge.updateMany({
    where: { id: ch.id, attempts: { lt: OTP_MAX_ATTEMPTS }, verifiedAt: null, consumedAt: null, expiresAt: { gt: new Date() } },
    data: { attempts: { increment: 1 } },
  });
  if (claimed.count !== 1) throw new HttpError(400, "Too many wrong codes. That code no longer works: ask for a new one.");

  const code = typeof rawCode === "string" ? rawCode.replace(/\s+/g, "") : "";
  if (/^\d{6}$/.test(code) && (await bcrypt.compare(code, ch.codeHash))) {
    const token = randomBytes(24).toString("hex");
    // only the first correct entry can win (two staff members typing the same code at once cannot both get a token)
    const won = await prisma.otpChallenge.updateMany({ where: { id: ch.id, verifiedAt: null, consumedAt: null }, data: { verifiedAt: new Date(), tokenHash: sha256(token), expiresAt: new Date(now + TOKEN_TTL_MS) } });
    if (won.count !== 1) throw new HttpError(400, "That code was already used. Ask for a new one.");
    return { token, validForSec: TOKEN_TTL_MS / 1000 };
  }
  const now2 = await prisma.otpChallenge.findUnique({ where: { id: ch.id }, select: { attempts: true } });
  const used = now2?.attempts ?? OTP_MAX_ATTEMPTS;
  if (used >= OTP_MAX_ATTEMPTS) {
    await prisma.otpChallenge.updateMany({ where: { id: ch.id, verifiedAt: null }, data: { expiresAt: new Date() } }); // burnt for good
    throw new HttpError(400, "Too many wrong codes. That code no longer works: ask for a new one.");
  }
  const left = OTP_MAX_ATTEMPTS - used;
  throw new HttpError(400, `Wrong code. ${left} ${left === 1 ? "attempt" : "attempts"} left.`);
}

/**
 * Inside the bill's transaction: the verified token for THIS number and THIS membership / plan is used up.
 * Throws (so the whole bill is rolled back and the token stays unused) when anything does not match.
 */
export async function consumeOtpToken(tx: Prisma.TransactionClient, p: { challengeId: number; token: string; mobile: string } & OtpTarget): Promise<number> {
  const bad = () => new HttpError(400, "The customer's OTP is missing, wrong or has expired. Verify it again before saving the bill.");
  const ch = await tx.otpChallenge.findUnique({ where: { id: p.challengeId } });
  if (!ch || !ch.tokenHash || !ch.verifiedAt || ch.consumedAt || ch.expiresAt.getTime() <= Date.now()) throw bad();
  if (ch.mobileKey !== mobileKey(p.mobile)) throw bad();
  if ((ch.membershipId ?? null) !== (p.membershipId ?? null) || (ch.planId ?? null) !== (p.planId ?? null)) throw bad();
  const given = Buffer.from(sha256(String(p.token)), "hex");
  const stored = Buffer.from(ch.tokenHash, "hex");
  if (given.length !== stored.length || !timingSafeEqual(given, stored)) throw bad();
  const used = await tx.otpChallenge.updateMany({ where: { id: ch.id, consumedAt: null }, data: { consumedAt: new Date() } });
  if (used.count !== 1) throw bad();
  return ch.id;
}
