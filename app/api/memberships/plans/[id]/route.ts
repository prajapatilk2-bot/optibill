import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { handle, ok, parseId, HttpError, round2 } from "@/lib/http";
import { getSessionUser } from "@/lib/session";
import { isSuperAdmin } from "@/lib/roles";
import { resolveBenefits } from "@/lib/planBenefits";
import { canManage, planPatchSchema } from "@/lib/membershipPlans";

export const dynamic = "force-dynamic";

const patchSchema = planPatchSchema;

// PATCH /api/memberships/plans/[id] — edit a plan or switch it on / off (manager+). Memberships already sold keep the terms they were sold with.
export const PATCH = handle(async (req: Request, { params }: { params: { id: string } }) => {
  const user = await getSessionUser();
  if (!user) throw new HttpError(401, "Not authenticated");
  if (!canManage(user.role)) throw new HttpError(403, "Only managers and owners can edit membership plans");
  const id = parseId(params.id);
  const body = patchSchema.parse(await req.json());
  const existing = await prisma.membershipPlan.findUnique({ where: { id } });
  if (!existing) throw new HttpError(404, "Plan not found");
  const data: Prisma.MembershipPlanUpdateInput = {};
  if (body.name !== undefined) data.name = body.name;
  if (body.description !== undefined) data.description = body.description || null;
  if (body.durationValue !== undefined) data.durationValue = body.durationValue;
  if (body.durationUnit !== undefined) data.durationUnit = body.durationUnit;
  if (body.price !== undefined) data.price = round2(body.price);
  if (body.maxUses !== undefined) data.maxUses = body.maxUses ?? null;
  if (body.isActive !== undefined) data.isActive = body.isActive;
  if (body.benefits !== undefined) data.benefits = (await resolveBenefits(body.benefits)) as unknown as Prisma.InputJsonValue;
  const updated = await prisma.membershipPlan.update({ where: { id }, data });
  return ok(updated);
});

// DELETE /api/memberships/plans/[id] — owner only, and only while no membership was ever sold on it (otherwise switch it off)
export const DELETE = handle(async (_req: Request, { params }: { params: { id: string } }) => {
  const user = await getSessionUser();
  if (!user) throw new HttpError(401, "Not authenticated");
  if (!isSuperAdmin(user.role)) throw new HttpError(403, "Only the owner can delete membership plans");
  const id = parseId(params.id);
  const sold = await prisma.customerMembership.count({ where: { planId: id } });
  if (sold > 0) throw new HttpError(400, `${sold} membership${sold === 1 ? " was" : "s were"} sold on this plan, so it can't be deleted. Switch it off instead.`);
  await prisma.membershipPlan.delete({ where: { id } }).catch(() => { throw new HttpError(404, "Plan not found"); });
  return ok({ deleted: true });
});
