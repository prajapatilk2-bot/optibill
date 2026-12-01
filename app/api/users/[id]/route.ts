import bcrypt from "bcryptjs";
import { prisma } from "@/lib/db";
import { handle, ok, readJson, requiredStr, parseId, HttpError } from "@/lib/http";
import { requireUser } from "@/lib/session";
import { needsEmail, parseEmail, parsePassword, parseRoleAndStore } from "@/lib/users";

// Edit name / role / branch, reset password, or (de)activate. (DELETE removes the account for good.)
// A shop owner (Super Admin) manages Managers and Staff; other Super Admin accounts and the Master Admin are not theirs to change.
export const PUT = handle(async (req: Request, { params }: { params: { id: string } }) => {
  const me = await requireUser("SUPER_ADMIN");
  const id = parseId(params.id);
  const body = await readJson(req);
  const target = await prisma.user.findUnique({ where: { id } });
  if (!target || (target.role === "MASTER_ADMIN" && me.role !== "MASTER_ADMIN")) throw new HttpError(404, "User not found");
  if (target.role === "MASTER_ADMIN") throw new HttpError(400, "The Master Admin login can't be changed here");
  if (me.role !== "MASTER_ADMIN") {
    if (target.role === "SUPER_ADMIN" && id !== me.id) throw new HttpError(403, "Super Admin accounts can't be changed here");
    if (body.role === "SUPER_ADMIN" && target.role !== "SUPER_ADMIN") throw new HttpError(403, "You can only give the Manager or Staff role");
  }
  if (id === me.id && body.role !== undefined && body.role !== target.role) throw new HttpError(400, "You can't change your own role");

  const name = body.name !== undefined ? requiredStr(body.name, "Name") : target.name;
  const { role, subStoreId } =
    body.role !== undefined
      ? await parseRoleAndStore(body.role, body.subStoreId)
      : { role: target.role, subStoreId: target.subStoreId };
  const isActive = typeof body.isActive === "boolean" ? body.isActive : target.isActive;

  if (id === me.id && !isActive) throw new HttpError(400, "You can't deactivate your own account");
  // Never lock everyone out: at least one active Super Admin must remain.
  if (target.role === "SUPER_ADMIN" && (role !== "SUPER_ADMIN" || !isActive)) {
    const others = await prisma.user.count({ where: { role: "SUPER_ADMIN", isActive: true, NOT: { id } } });
    if (others === 0) throw new HttpError(400, "At least one active Super Admin is required");
  }

  // Email: kept for Super Admin / Manager (needed for "Forgot password"), cleared for staff roles
  let email = target.email;
  if (!needsEmail(role)) email = null;
  else if ("email" in body) email = parseEmail(body.email);
  if (needsEmail(role) && !email && ("email" in body || "role" in body)) {
    throw new HttpError(400, "Email is required for Super Admins and Managers");
  }
  if (email && email !== target.email && (await prisma.user.findFirst({ where: { email, NOT: { id } } }))) {
    throw new HttpError(409, "That email is already used by another user");
  }

  const newPassword = typeof body.password === "string" && body.password !== "" ? parsePassword(body.password) : null;
  const passwordHash = newPassword ? await bcrypt.hash(newPassword, 10) : undefined;

  const user = await prisma.user.update({
    where: { id },
    // A new password signs the user out everywhere (older logins stop working)
    data: { name, role, subStoreId, isActive, email, ...(passwordHash ? { passwordHash, passwordChangedAt: new Date() } : {}) },
    select: { id: true, name: true, username: true, email: true, role: true, subStoreId: true, isActive: true },
  });
  return ok(user);
});

// Delete a Manager / Staff account: they lose all access straight away (every request re-checks the account).
export const DELETE = handle(async (_req: Request, { params }: { params: { id: string } }) => {
  const me = await requireUser("SUPER_ADMIN");
  const id = parseId(params.id);
  if (id === me.id) throw new HttpError(400, "You can't delete your own account");
  const target = await prisma.user.findUnique({ where: { id } });
  if (!target || (target.role === "MASTER_ADMIN" && me.role !== "MASTER_ADMIN")) throw new HttpError(404, "User not found");
  if (target.role === "MASTER_ADMIN") throw new HttpError(400, "The Master Admin login can't be deleted here");
  if (target.role === "SUPER_ADMIN") {
    if (me.role !== "MASTER_ADMIN") throw new HttpError(403, "Super Admin accounts can't be deleted here");
    const others = await prisma.user.count({ where: { role: "SUPER_ADMIN", isActive: true, NOT: { id } } });
    if (others === 0) throw new HttpError(400, "At least one active Super Admin is required");
  }
  await prisma.user.delete({ where: { id } }); // password-reset links go with it
  return ok({ deleted: true });
});
