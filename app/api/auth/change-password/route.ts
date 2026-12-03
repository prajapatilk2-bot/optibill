import bcrypt from "bcryptjs";
import { cookies } from "next/headers";
import { prisma } from "@/lib/db";
import { COOKIE_NAME, cookieOptions, signToken } from "@/lib/auth";
import { handle, ok, HttpError } from "@/lib/http";
import { requireUserAllowingPasswordChange } from "@/lib/session";
import { checkOwnPassword } from "@/lib/passwordGuard";
import { parsePassword } from "@/lib/users";
import { EMAIL_NOT_CONFIGURED, emailConfigured } from "@/lib/email";
import { checkPasswordOtp, maskEmail, sendPasswordOtp } from "@/lib/passwordOtp";
import { clientIp, rateLimit } from "@/lib/rateLimit";
import { logSecurity } from "@/lib/securityLog";
import { readBody, changePasswordSchema } from "@/lib/schemas";

export const dynamic = "force-dynamic";

// Change your own password.
//  - a new account (mustChangePassword): no current password is needed, and the new one must differ from the temporary one
//  - everyone else (Settings → Account): the current password is required
// Email check: a user with an email address (and email sending set up) must also enter a 6-digit code emailed to them.
//   first call (no `otp`): everything is checked, then the code is emailed and { requiresOtp: true, email, expiresInSec, resendInSec } comes back
//   second call (with `otp`): the code is checked (3 wrong = locked for 10 minutes) and then the password changes
//   Without an email address (or without email sending) the password changes straight away, as before.
// Every older login stops working; this one is re-issued so you stay signed in.
export const POST = handle(async (req: Request) => {
  const user = await requireUserAllowingPasswordChange();
  rateLimit(req, "change-password", 10, 15 * 60_000, user.id); // 10 tries per 15 minutes (each try also checks the current password / a code)
  const body = await readBody(req, changePasswordSchema);
  const password = parsePassword(body.password);
  if (password !== body.confirm) throw new HttpError(400, "The two passwords don't match");

  const row = await prisma.user.findUnique({ where: { id: user.id }, select: { passwordHash: true, name: true, email: true } });
  if (!row) throw new HttpError(401, "Unauthorized");
  if (!user.mustChangePassword) {
    if (!(await checkOwnPassword(user.id, body.currentPassword))) throw new HttpError(400, "Your current password is not correct");
  }
  if (await bcrypt.compare(password, row.passwordHash)) throw new HttpError(400, "Choose a password different from the current one");

  // Email check
  // The first-login change (a new account with a temporary password) never needs a code: the temporary password is the proof. Only an existing
  // user changing their own password in Settings → Account is asked for the emailed code.
  const mustVerify = !!row.email && emailConfigured() && !user.mustChangePassword;
  const hasCode = body.otp !== undefined && body.otp !== null && body.otp !== "";
  if (mustVerify && !hasCode) {
    rateLimit(req, "otp-send", 5, 60 * 60_000, user.id); // at most 5 codes an hour
    const sent = await sendPasswordOtp({ id: user.id, name: row.name, email: row.email! });
    if (sent.status === "failed") {
      throw sent.error === EMAIL_NOT_CONFIGURED
        ? new HttpError(503, "Email service not configured for this shop. Please contact support.")
        : new HttpError(502, "We could not email the verification code. Please try again in a moment.");
    }
    return ok({ requiresOtp: true, sent: sent.status === "sent", email: maskEmail(row.email!), expiresInSec: sent.expiresInSec, resendInSec: sent.resendInSec });
  }
  let otpRowId: number | null = null;
  if (mustVerify) otpRowId = await checkPasswordOtp(user.id, body.otp); // wrong / expired / burnt: throws

  // single use: the code is marked used BEFORE the password changes, so one code can never be spent twice
  if (otpRowId !== null) {
    const claimed = await prisma.passwordResetToken.updateMany({ where: { id: otpRowId, usedAt: null }, data: { usedAt: new Date() } });
    if (claimed.count !== 1) throw new HttpError(400, "That code has already been used. Click Resend to get a new one.");
  }
  const now = new Date();
  const [updated] = await prisma.$transaction([
    prisma.user.update({ where: { id: user.id }, data: { passwordHash: await bcrypt.hash(password, 10), passwordChangedAt: now, mustChangePassword: false, tokenVersion: { increment: 1 }, lockedUntil: null } }),
    prisma.passwordResetToken.updateMany({ where: { userId: user.id, usedAt: null }, data: { usedAt: now } }), // open reset links and the used code are no longer needed
  ]);
  const secure = new URL(req.url).protocol === "https:" || req.headers.get("x-forwarded-proto") === "https";
  cookies().set(COOKIE_NAME, await signToken(updated), cookieOptions(secure));
  logSecurity("PASSWORD_CHANGED", { ip: clientIp(req), userId: String(user.id), details: "password changed by the user" });
  return ok({ ok: true });
});
