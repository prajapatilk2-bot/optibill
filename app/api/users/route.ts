import bcrypt from "bcryptjs";
import { prisma } from "@/lib/db";
import { handle, ok, readJson, requiredStr, HttpError } from "@/lib/http";
import { requireUser } from "@/lib/session";
import { parsePassword, parseRoleAndStore, parseUsername } from "@/lib/users";

export const dynamic = "force-dynamic";

export const GET = handle(async () => {
  await requireUser("SUPER_ADMIN");
  const users = await prisma.user.findMany({
    select: { id: true, name: true, username: true, role: true, subStoreId: true, subStore: { select: { name: true } }, isActive: true, createdAt: true },
    orderBy: [{ isActive: "desc" }, { createdAt: "asc" }],
  });
  return ok(users);
});

export const POST = handle(async (req: Request) => {
  await requireUser("SUPER_ADMIN");
  const body = await readJson(req);
  const name = requiredStr(body.name, "Name");
  const username = parseUsername(body.username);
  const password = parsePassword(body.password);
  const { role, subStoreId } = await parseRoleAndStore(body.role, body.subStoreId);
  if (await prisma.user.findFirst({ where: { username: { equals: username, mode: "insensitive" } } })) {
    throw new HttpError(409, "That username is already taken");
  }
  const user = await prisma.user.create({
    data: { name, username, passwordHash: await bcrypt.hash(password, 10), role, subStoreId },
    select: { id: true, name: true, username: true, role: true, subStoreId: true, isActive: true },
  });
  return ok(user, 201);
});
