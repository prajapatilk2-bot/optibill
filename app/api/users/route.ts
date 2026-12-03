import bcrypt from "bcryptjs";
import { prisma } from "@/lib/db";
import { handle, ok, requiredStr, HttpError } from "@/lib/http";
import { requirePermission } from "@/lib/session";
import { assertNotMorePowerful, needsEmail, parseEmail, parsePassword, parsePermissionsInput, parseRole, parseUsername } from "@/lib/users";
import { readBody, userCreateSchema } from "@/lib/schemas";

export const dynamic = "force-dynamic";

export const GET = handle(async () => {
  const me = await requirePermission("manage_users");
  const users = await prisma.user.findMany({
    where: me.role === "MASTER_ADMIN" ? {} : { role: { not: "MASTER_ADMIN" } }, // the vendor's login isn't listed for shop owners
    select: { id: true, name: true, username: true, email: true, role: true, isActive: true, createdAt: true, permissions: true },
    orderBy: [{ isActive: "desc" }, { createdAt: "asc" }],
  });
  return ok(users);
});

export const POST = handle(async (req: Request) => {
  const me = await requirePermission("manage_users");
  const body = await readBody(req, userCreateSchema);
  const name = requiredStr(body.name, "Name");
  const username = parseUsername(body.username);
  const password = parsePassword(body.password);
  const role = parseRole(body.role);
  // A shop owner (Super Admin) creates Managers and Staff only; another Super Admin can only come from the Master Admin.
  if (role === "SUPER_ADMIN" && me.role !== "MASTER_ADMIN") throw new HttpError(403, "You can only create Manager or Staff accounts");
  const permissions = parsePermissionsInput(body.permissions, role);
  assertNotMorePowerful(me, role, permissions, "create this account");
  const isActive = typeof body.isActive === "boolean" ? body.isActive : true;
  // Super Admins and Managers must have an email (for "Forgot password"); staff don't use one
  const email = needsEmail(role) ? parseEmail(body.email) : null;
  if (needsEmail(role) && !email) throw new HttpError(400, "Email is required for Super Admins and Managers");
  if (await prisma.user.findFirst({ where: { username: { equals: username, mode: "insensitive" } } })) {
    throw new HttpError(409, "That username is already taken");
  }
  if (email && (await prisma.user.findUnique({ where: { email } }))) throw new HttpError(409, "That email is already used by another user");
  const user = await prisma.user.create({
    data: { name, username, email, passwordHash: await bcrypt.hash(password, 10), role, isActive, mustChangePassword: true, ...(permissions ? { permissions } : {}) }, // the password typed here is temporary: the new user must choose their own
    select: { id: true, name: true, username: true, email: true, role: true, isActive: true, permissions: true },
  });
  return ok(user, 201);
});
