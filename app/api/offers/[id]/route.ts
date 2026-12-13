import { z } from "zod";
import { prisma } from "@/lib/db";
import { handle, ok, parseId, HttpError } from "@/lib/http";
import { getSessionUser } from "@/lib/session";
import { isSuperAdmin, isManager, type Role } from "@/lib/roles";

export const dynamic = "force-dynamic";

const canManage = (role: Role) => isSuperAdmin(role) || isManager(role);

const patchSchema = z.object({
  name: z.string().min(1).max(100).trim().optional(),
  type: z.enum(["OFFER", "COUPON", "MEMBERSHIP"]).optional(),
  description: z.string().max(300).trim().optional().nullable(),
  discountType: z.enum(["PERCENT", "AMOUNT"]).optional(),
  discountValue: z.number().min(0.01).max(100000).optional(),
  code: z.string().max(50).trim().toUpperCase().optional().nullable(),
  isActive: z.boolean().optional(),
  validFrom: z.string().datetime().optional().nullable(),
  validTo: z.string().datetime().optional().nullable(),
});

// PATCH /api/offers/[id] — update or toggle active/inactive
export const PATCH = handle(async (req: Request, { params }: { params: { id: string } }) => {
  const user = await getSessionUser();
  if (!user) throw new HttpError(401, "Not authenticated");
  if (!canManage(user.role)) throw new HttpError(403, "Only managers and owners can edit offers");
  const id = parseId(params.id);
  const data = patchSchema.parse(await req.json());
  const existing = await prisma.storeOffer.findUnique({ where: { id } });
  if (!existing) throw new HttpError(404, "Offer not found");
  const updated = await prisma.storeOffer.update({ where: { id }, data: { ...data, updatedAt: new Date() } });
  return ok(updated);
});

// DELETE /api/offers/[id] — delete an offer (super admin only)
export const DELETE = handle(async (_req: Request, { params }: { params: { id: string } }) => {
  const user = await getSessionUser();
  if (!user) throw new HttpError(401, "Not authenticated");
  if (!isSuperAdmin(user.role)) throw new HttpError(403, "Only the owner can delete offers");
  const id = parseId(params.id);
  const existing = await prisma.storeOffer.findUnique({ where: { id } });
  if (!existing) throw new HttpError(404, "Offer not found");
  await prisma.storeOffer.delete({ where: { id } });
  return ok({ deleted: true });
});
