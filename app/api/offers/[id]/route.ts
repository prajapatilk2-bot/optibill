import { prisma } from "@/lib/db";
import { handle, ok, parseId, HttpError, round2 } from "@/lib/http";
import { getSessionUser } from "@/lib/session";
import { isSuperAdmin } from "@/lib/roles";
import { canManage, offerSchema } from "@/lib/membershipPlans";
import { resolveOfferLinks } from "@/lib/planBenefits";

export const dynamic = "force-dynamic";

// PATCH /api/offers/[id] — send the whole offer to edit it, or just { isActive } to switch it on / off (manager+)
export const PATCH = handle(async (req: Request, { params }: { params: { id: string } }) => {
  const user = await getSessionUser();
  if (!user) throw new HttpError(401, "Not authenticated");
  if (!canManage(user.role)) throw new HttpError(403, "Only managers and owners can edit offers");
  const id = parseId(params.id);
  const existing = await prisma.storeOffer.findUnique({ where: { id } });
  if (!existing) throw new HttpError(404, "Offer not found");
  const raw = (await req.json()) as Record<string, unknown>;

  // a plain on / off switch
  if (Object.keys(raw).length === 1 && typeof raw.isActive === "boolean") {
    return ok(await prisma.storeOffer.update({ where: { id }, data: { isActive: raw.isActive, updatedAt: new Date() } }));
  }

  const body = offerSchema.parse(raw);
  const links = await resolveOfferLinks(body);
  const { scopeType: _s, scopeId: _i, giftStockItemId: _g, ...rest } = body;
  const updated = await prisma.storeOffer.update({
    where: { id },
    data: { ...rest, ...links, discountValue: round2(body.discountValue), giftPrice: round2(body.giftPrice), code: body.type === "COUPON" ? body.code || null : null, updatedAt: new Date() },
  });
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
