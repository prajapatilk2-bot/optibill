import { prisma } from "@/lib/db";
import { Prisma } from "@prisma/client";
import { handle, ok, HttpError, parseId } from "@/lib/http";
import { requireUser } from "@/lib/session";
import { isSuperAdmin } from "@/lib/roles";
import { getShop } from "@/lib/shop";
import { cleanHiddenSections } from "@/lib/dashboardSections";

export const dynamic = "force-dynamic";

// Which dashboard sections each staff member sees. Owner only (by ROLE: a staff member with the "Change Settings" permission cannot widen their own view).
// A person with no setting of their own (hide: null) follows the shop-wide default (Settings -> Dashboard).
async function owner() {
  const user = await requireUser();
  if (!isSuperAdmin(user.role)) throw new HttpError(403, "Only the owner can change what staff see on the dashboard");
  return user;
}

// GET -> { defaultHide: string[], users: [{ id, name, role, hide: string[] | null }] }
export const GET = handle(async () => {
  await owner();
  const [shop, users] = await Promise.all([
    getShop(),
    prisma.user.findMany({ where: { role: { in: ["MANAGER", "STAFF"] }, isActive: true }, select: { id: true, name: true, username: true, role: true, dashboardHide: true }, orderBy: { name: "asc" } }),
  ]);
  return ok({
    defaultHide: shop.staffDashboardHide ?? [],
    users: users.map((u) => ({ id: u.id, name: u.name, username: u.username, role: u.role, hide: u.dashboardHide == null ? null : cleanHiddenSections(u.dashboardHide) })),
  });
});

// PUT { userId, hide: string[] | null } -> sets this person's hidden sections; null = back to the shop-wide default
export const PUT = handle(async (req: Request) => {
  await owner();
  const body = (await req.json().catch(() => null)) as { userId?: unknown; hide?: unknown } | null;
  if (!body || (body.hide !== null && !Array.isArray(body.hide))) throw new HttpError(400, "hide must be a list of sections, or null");
  const id = parseId(String(body.userId ?? ""));
  const target = await prisma.user.findUnique({ where: { id }, select: { id: true, role: true } });
  if (!target || (target.role !== "MANAGER" && target.role !== "STAFF")) throw new HttpError(404, "Staff member not found");
  const hide = body.hide === null ? null : cleanHiddenSections(body.hide);
  await prisma.user.update({ where: { id }, data: { dashboardHide: hide === null ? Prisma.DbNull : hide } });
  return ok({ userId: id, hide });
});
