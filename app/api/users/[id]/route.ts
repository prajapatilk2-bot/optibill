import bcrypt from "bcryptjs";
import { prisma } from "@/lib/db";
import { handle, ok, readJson, requiredStr, parseId, HttpError } from "@/lib/http";
import { requireUser } from "@/lib/session";
import { parsePassword, parseRoleAndStore } from "@/lib/users";

// Edit name / role / branch, reset password, or (de)activate. Users are never deleted, to keep history.
export const PUT = handle(async (req: Request, { params }: { params: { id: string } }) => {
  const me = await requireUser("SUPER_ADMIN");
  const id = parseId(params.id);
  const body = await readJson(req);
  const target = await prisma.user.findUnique({ where: { id } });
  if (!target) throw new HttpError(404, "User not found");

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

  const passwordHash =
    typeof body.password === "string" && body.password !== "" ? await bcrypt.hash(parsePassword(body.password), 10) : undefined;

  const user = await prisma.user.update({
    where: { id },
    data: { name, role, subStoreId, isActive, ...(passwordHash ? { passwordHash } : {}) },
    select: { id: true, name: true, username: true, role: true, subStoreId: true, isActive: true },
  });
  return ok(user);
});
