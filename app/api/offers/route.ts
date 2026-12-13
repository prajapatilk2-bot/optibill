import { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { handle, ok, HttpError } from "@/lib/http";
import { getSessionUser } from "@/lib/session";
import { isSuperAdmin, isManager, type Role } from "@/lib/roles";

export const dynamic = "force-dynamic";

const canManage = (role: Role) => isSuperAdmin(role) || isManager(role);

const offerSchema = z.object({
  name: z.string().min(1).max(100).trim(),
  type: z.enum(["OFFER", "COUPON", "MEMBERSHIP"]).default("OFFER"),
  description: z.string().max(300).trim().optional().nullable(),
  discountType: z.enum(["PERCENT", "AMOUNT"]).default("PERCENT"),
  discountValue: z.number().min(0.01).max(100000),
  code: z.string().max(50).trim().toUpperCase().optional().nullable(),
  isActive: z.boolean().default(false),
  validFrom: z.string().datetime().optional().nullable(),
  validTo: z.string().datetime().optional().nullable(),
});

// GET /api/offers — list all offers (managers+), or only active ones for staff
export const GET = handle(async (req: NextRequest) => {
  const user = await getSessionUser();
  if (!user) throw new HttpError(401, "Not authenticated");
  const onlyActive = req.nextUrl.searchParams.get("active") === "1";
  const now = new Date();
  // Billing only sees offers that are switched on AND inside their validity window.
  const rows = await prisma.storeOffer.findMany({
    where: onlyActive
      ? {
          isActive: true,
          AND: [
            { OR: [{ validFrom: null }, { validFrom: { lte: now } }] },
            { OR: [{ validTo: null }, { validTo: { gte: now } }] },
          ],
        }
      : undefined,
    orderBy: [{ isActive: "desc" }, { type: "asc" }, { name: "asc" }],
  });
  return ok(rows);
});

// POST /api/offers — create a new offer (manager+)
export const POST = handle(async (req: Request) => {
  const user = await getSessionUser();
  if (!user) throw new HttpError(401, "Not authenticated");
  if (!canManage(user.role)) throw new HttpError(403, "Only managers and owners can create offers");
  const body = offerSchema.parse(await req.json());
  const offer = await prisma.storeOffer.create({ data: { ...body, updatedAt: new Date() } });
  return ok(offer, 201);
});
