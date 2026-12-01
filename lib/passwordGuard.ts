import bcrypt from "bcryptjs";
import { prisma } from "@/lib/db";
import { HttpError } from "@/lib/http";

// "Confirm your password" for sensitive changes (UPI QR codes). The password is only ever compared with the stored bcrypt
// hash: it is never logged or returned. Wrong guesses are limited per user (best effort: kept in the server's memory).
const MAX_FAILS = 5;
const WINDOW_MS = 10 * 60_000;
const fails = new Map<number, { count: number; since: number }>();

/** true = this is the logged-in user's password. Throws 429 after too many wrong guesses in a short time. */
export async function checkOwnPassword(userId: number, password: unknown): Promise<boolean> {
  const now = Date.now();
  const rec = fails.get(userId);
  if (rec && now - rec.since >= WINDOW_MS) fails.delete(userId);
  const live = fails.get(userId);
  if (live && live.count >= MAX_FAILS) throw new HttpError(429, "Too many wrong passwords. Please wait a few minutes and try again.");

  const pw = typeof password === "string" ? password : "";
  const user = pw.length > 0 && pw.length <= 200 ? await prisma.user.findUnique({ where: { id: userId }, select: { passwordHash: true } }) : null;
  const valid = !!user && (await bcrypt.compare(pw, user.passwordHash));
  if (valid) fails.delete(userId);
  else fails.set(userId, { count: (live?.count ?? 0) + 1, since: live?.since ?? now });
  return valid;
}
