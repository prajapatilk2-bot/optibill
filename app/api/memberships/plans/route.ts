import { NextRequest } from "next/server";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { handle, ok, HttpError, round2 } from "@/lib/http";
import { getSessionUser } from "@/lib/session";
import { canManage, planSchema } from "@/lib/membershipPlans";
import { resolveBenefits } from "@/lib/planBenefits";

export const dynamic = "force-dynamic";

// GET /api/memberships/plans — every plan (managers), or only the sellable ones with ?active=1 (billing staff)
export const GET = handle(async (req: NextRequest) => {
  const user = await getSessionUser();
  if (!user) throw new HttpError(401, "Not authenticated");
  const onlyActive = req.nextUrl.searchParams.get("active") === "1";
  if (!onlyActive && !canManage(user.role)) throw new HttpError(403, "Only managers and owners can see all plans");
  const rows = await prisma.membershipPlan.findMany({
    where: onlyActive ? { isActive: true } : undefined,
    orderBy: [{ isActive: "desc" }, { name: "asc" }],
    include: { _count: { select: { memberships: true } } },
  });
  return ok(rows);
});

// POST /api/memberships/plans — create a plan (manager+)
export const POST = handle(async (req: Request) => {
  const user = await getSessionUser();
  if (!user) throw new HttpError(401, "Not authenticated");
  if (!canManage(user.role)) throw new HttpError(403, "Only managers and owners can create membership plans");
  const body = planSchema.parse(await req.json());
  const benefits = await resolveBenefits(body.benefits);
  const plan = await prisma.membershipPlan.create({
    data: {
      name: body.name, description: body.description || null, durationValue: body.durationValue, durationUnit: body.durationUnit,
      price: round2(body.price), maxUses: body.maxUses ?? null, benefits: benefits as unknown as Prisma.InputJsonValue, isActive: body.isActive,
    },
  });
  return ok(plan, 201);
});
