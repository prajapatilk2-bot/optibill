import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { handle, ok, HttpError, round2 } from "@/lib/http";
import { getSessionUser } from "@/lib/session";
import { canManage, offerSchema } from "@/lib/membershipPlans";
import { resolveOfferLinks } from "@/lib/planBenefits";

export const dynamic = "force-dynamic";

// GET /api/offers — list all offers (managers+), or only the ones billing may use right now with ?active=1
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
          type: { in: ["OFFER", "COUPON"] },
          AND: [{ OR: [{ validFrom: null }, { validFrom: { lte: now } }] }, { OR: [{ validTo: null }, { validTo: { gte: now } }] }],
        }
      : { type: { in: ["OFFER", "COUPON"] } },
    orderBy: [{ isActive: "desc" }, { type: "asc" }, { name: "asc" }],
  });
  return ok(rows);
});

// POST /api/offers — create a new offer or coupon (manager+)
export const POST = handle(async (req: Request) => {
  const user = await getSessionUser();
  if (!user) throw new HttpError(401, "Not authenticated");
  if (!canManage(user.role)) throw new HttpError(403, "Only managers and owners can create offers");
  const body = offerSchema.parse(await req.json());
  const links = await resolveOfferLinks(body);
  const { scopeType: _s, scopeId: _i, giftStockItemId: _g, ...rest } = body;
  const offer = await prisma.storeOffer.create({
    data: { ...rest, ...links, discountValue: round2(body.discountValue), giftPrice: round2(body.giftPrice), code: body.type === "COUPON" ? body.code || null : null, updatedAt: new Date() },
  });
  return ok(offer, 201);
});
