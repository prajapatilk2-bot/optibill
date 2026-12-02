import bcrypt from "bcryptjs";
import { cookies } from "next/headers";
import { prisma } from "@/lib/db";
import { COOKIE_NAME, cookieOptions, signToken } from "@/lib/auth";
import { handle, ok, readJson, HttpError } from "@/lib/http";
import { requireUserAllowingPasswordChange } from "@/lib/session";
import { checkOwnPassword } from "@/lib/passwordGuard";
import { parsePassword } from "@/lib/users";

export const dynamic = "force-dynamic";

// Change your own password.
//  - a new account (mustChangePassword): no current password is needed, and the new one must differ from the temporary one
//  - everyone else (Settings → Account): the current password is required
// Every older login stops working; this one is re-issued so you stay signed in.
export const POST = handle(async (req: Request) => {
  const user = await requireUserAllowingPasswordChange();
  const body = await readJson(req);
  const password = parsePassword(body.password);
  if (password !== body.confirm) throw new HttpError(400, "The two passwords don't match");

  const row = await prisma.user.findUnique({ where: { id: user.id }, select: { passwordHash: true } });
  if (!row) throw new HttpError(401, "Unauthorized");
  if (!user.mustChangePassword) {
    if (!(await checkOwnPassword(user.id, body.currentPassword))) throw new HttpError(400, "Your current password is not correct");
  }
  if (await bcrypt.compare(password, row.passwordHash)) throw new HttpError(400, "Choose a password different from the current one");

  const now = new Date();
  const [updated] = await prisma.$transaction([
    prisma.user.update({ where: { id: user.id }, data: { passwordHash: await bcrypt.hash(password, 10), passwordChangedAt: now, mustChangePassword: false } }),
    prisma.passwordResetToken.updateMany({ where: { userId: user.id, usedAt: null }, data: { usedAt: now } }), // open reset links are no longer needed
  ]);
  const secure = new URL(req.url).protocol === "https:" || req.headers.get("x-forwarded-proto") === "https";
  cookies().set(COOKIE_NAME, await signToken(updated), cookieOptions(secure));
  return ok({ ok: true });
});
