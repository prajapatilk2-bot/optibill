import bcrypt from "bcryptjs";
import { cookies } from "next/headers";
import { prisma } from "@/lib/db";
import { COOKIE_NAME, cookieOptions, signToken } from "@/lib/auth";
import { handle, ok, readJson, HttpError } from "@/lib/http";
import { requireUserAllowingPasswordChange } from "@/lib/session";
import { checkOwnPassword } from "@/lib/passwordGuard";
import { parsePassword } from "@/lib/users";
import { emailConfigured } from "@/lib/email";
import { checkPasswordOtp, maskEmail, sendPasswordOtp } from "@/lib/passwordOtp";

export const dynamic = "force-dynamic";

// Change your own password.
//  - a new account (mustChangePassword): no current password is needed, and the new one must differ from the temporary one
//  - everyone else (Settings → Account): the current password is required
// Email check: a user with an email address (and email sending set up) must also enter a 6-digit code emailed to them.
//   first call (no `otp`): everything is checked, then the code is emailed and { otpRequired: true, email, expiresInSec, resendInSec } comes back
//   second call (with `otp`): the code is checked (3 wrong = locked for 10 minutes) and then the password changes
//   Without an email address (or without email sending) the password changes straight away, as before.
// Every older login stops working; this one is re-issued so you stay signed in.
export const POST = handle(async (req: Request) => {
  const user = await requireUserAllowingPasswordChange();
  const body = await readJson(req);
  const password = parsePassword(body.password);
  if (password !== body.confirm) throw new HttpError(400, "The two passwords don't match");

  const row = await prisma.user.findUnique({ where: { id: user.id }, select: { passwordHash: true, name: true, email: true } });
  if (!row) throw new HttpError(401, "Unauthorized");
  if (!user.mustChangePassword) {
    if (!(await checkOwnPassword(user.id, body.currentPassword))) throw new HttpError(400, "Your current password is not correct");
  }
  if (await bcrypt.compare(password, row.passwordHash)) throw new HttpError(400, "Choose a password different from the current one");

  // Email check
  const mustVerify = !!row.email && emailConfigured();
  const hasCode = body.otp !== undefined && body.otp !== null && body.otp !== "";
  if (mustVerify && !hasCode) {
    const sent = await sendPasswordOtp({ id: user.id, name: row.name, email: row.email! });
    if (sent.status === "locked") throw new HttpError(429, `Too many wrong codes. Try again in ${sent.minutes} minute${sent.minutes === 1 ? "" : "s"}.`);
    if (sent.status === "failed") throw new HttpError(502, "We could not email the verification code. Please try again in a moment.");
    return ok({ otpRequired: true, sent: sent.status === "sent", email: maskEmail(row.email!), expiresInSec: sent.expiresInSec, resendInSec: sent.resendInSec });
  }
  if (mustVerify) await checkPasswordOtp(user.id, body.otp); // wrong / expired / locked: throws

  const now = new Date();
  const [updated] = await prisma.$transaction([
    prisma.user.update({ where: { id: user.id }, data: { passwordHash: await bcrypt.hash(password, 10), passwordChangedAt: now, mustChangePassword: false } }),
    prisma.passwordResetToken.updateMany({ where: { userId: user.id, usedAt: null }, data: { usedAt: now } }), // open reset links and the used code are no longer needed
  ]);
  const secure = new URL(req.url).protocol === "https:" || req.headers.get("x-forwarded-proto") === "https";
  cookies().set(COOKIE_NAME, await signToken(updated), cookieOptions(secure));
  return ok({ ok: true });
});
