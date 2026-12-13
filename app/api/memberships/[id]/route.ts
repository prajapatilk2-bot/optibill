import { z } from "zod";
import { handle, ok, parseId, HttpError } from "@/lib/http";
import { getSessionUser } from "@/lib/session";
import { prisma } from "@/lib/db";
import { canManage } from "@/lib/membershipPlans";

export const dynamic = "force-dynamic";

const schema = z.strictObject({ status: z.enum(["ACTIVE", "CANCELLED"]) });

// PATCH /api/memberships/[id] — cancel (or re-activate) one sold membership (manager+). A cancelled membership can't be used.
export const PATCH = handle(async (req: Request, { params }: { params: { id: string } }) => {
  const user = await getSessionUser();
  if (!user) throw new HttpError(401, "Not authenticated");
  if (!canManage(user.role)) throw new HttpError(403, "Only managers and owners can cancel memberships");
  const id = parseId(params.id);
  const { status } = schema.parse(await req.json());
  const found = await prisma.customerMembership.findUnique({ where: { id }, select: { id: true } });
  if (!found) throw new HttpError(404, "Membership not found");
  return ok(await prisma.customerMembership.update({ where: { id }, data: { status } }));
});
