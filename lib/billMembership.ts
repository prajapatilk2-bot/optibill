import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { HttpError, round2 } from "@/lib/http";
import type { SessionUser } from "@/lib/session";
import { benefitDiscounts, discountRules, durationLabel, mobileKey, membershipEnd, parseBenefits, type Benefit, type DurationUnit } from "@/lib/benefits";
import { consumeOtpToken } from "@/lib/membershipOtp";

// Everything the SERVER decides about memberships when a bill is saved. The browser only asks ("sell plan 3", "use membership 7,
// here is the customer's OTP"); the price of the plan, who the membership belongs to, whether it is still valid and exactly how many
// rupees of discount it gives are all worked out here from the database, never taken from the request.

/** What the bill form sends (see membershipRequest in lib/schemas.ts). */
export interface MembershipRequest {
  sellPlanId?: unknown;
  useMembershipId?: unknown;
  applyBenefits?: boolean;
  otpChallengeId?: unknown;
  otpToken?: string;
}

/** The fields of a parsed bill line this file reads and writes. */
export interface DiscountableItem {
  categoryId: number | null;
  subCategoryId: number | null;
  stockItemId: number | null;
  price: number;
  quantity: number;
  itemDiscount: number;
  itemDiscountType: string;
  total: number;
  parentIndex?: number | null;
}

const num = (v: unknown): number | null => (v == null || v === "" ? null : Number.isFinite(Number(v)) ? Number(v) : null);

/** Memberships of a number that can be used today: ACTIVE, inside their dates, sold on a bill that still exists, with uses left. */
export async function usableMemberships(mobile: string) {
  const key = mobileKey(mobile);
  if (key.length < 10) return [];
  const now = new Date();
  const rows = await prisma.customerMembership.findMany({
    where: { mobileKey: key, status: "ACTIVE", startsAt: { lte: now }, endsAt: { gte: now }, soldBill: { is: { deletedAt: null, type: "BILL" } } },
    include: { _count: { select: { redemptions: { where: { bill: { is: { deletedAt: null } } } } } } },
    orderBy: { endsAt: "asc" },
  });
  return rows
    .map((m) => ({ ...m, usesCount: m._count.redemptions, usesLeft: m.maxUses == null ? null : Math.max(0, m.maxUses - m._count.redemptions) }))
    .filter((m) => m.usesLeft == null || m.usesLeft > 0);
}

export interface PreparedMembership {
  /** the membership fee line to add to the bill (null when only using an existing membership) */
  feeItem: Record<string, unknown> | null;
  /** rupees of membership discount added to the lines */
  discountTotal: number;
  /** Inside the bill's transaction, BEFORE the bill is created: uses the OTP up (throws if it doesn't fit). */
  consumeOtp: (tx: Prisma.TransactionClient) => Promise<void>;
  /** Inside the bill's transaction, AFTER the bill exists: records the sale and / or the use. */
  record: (tx: Prisma.TransactionClient, bill: { id: number; date: Date }, customer: { id: number } | null, customerName: string | null, customerMobile: string, user: SessionUser) => Promise<void>;
}

/**
 * Validates the membership part of a new bill, adds the membership discount to the parsed `items` (in place) and builds the fee line.
 * `items` must be the bill's own lines only (the fee line is returned separately and is never discounted).
 */
export async function prepareMembership(req: MembershipRequest, ctx: { isQuotation: boolean; mobile: string | null; items: DiscountableItem[] }): Promise<PreparedMembership> {
  if (ctx.isQuotation) throw new HttpError(400, "Memberships can only be sold or used on a bill, not on a quotation");
  const sellPlanId = num(req.sellPlanId);
  const useMembershipId = num(req.useMembershipId);
  const apply = req.applyBenefits === true;
  if ((sellPlanId == null) === (useMembershipId == null)) throw new HttpError(400, "Choose either a membership to sell or a membership to use, not both");
  if (useMembershipId != null && !apply) throw new HttpError(400, "Verify the customer's OTP to use their membership");
  const mobile = ctx.mobile?.trim() ?? "";
  if (mobileKey(mobile).length < 10) throw new HttpError(400, "A membership needs the customer's 10-digit mobile number on the bill");

  let benefits: Benefit[] = [];
  let sell: { id: number; name: string; price: number; durationValue: number; durationUnit: DurationUnit; maxUses: number | null; benefits: Benefit[] } | null = null;
  let use: { id: number; maxUses: number | null } | null = null;

  if (sellPlanId != null) {
    const plan = await prisma.membershipPlan.findFirst({ where: { id: sellPlanId, isActive: true } });
    if (!plan) throw new HttpError(400, "That membership plan is not available any more");
    const unit = (["DAYS", "MONTHS", "YEARS"].includes(plan.durationUnit) ? plan.durationUnit : "MONTHS") as DurationUnit;
    sell = { id: plan.id, name: plan.name, price: round2(plan.price), durationValue: plan.durationValue, durationUnit: unit, maxUses: plan.maxUses, benefits: parseBenefits(plan.benefits) };
    if (apply) benefits = sell.benefits;
  } else {
    const m = (await usableMemberships(mobile)).find((x) => x.id === useMembershipId);
    if (!m) throw new HttpError(400, "That membership is not valid for this customer (expired, used up, cancelled or on another number)");
    use = { id: m.id, maxUses: m.maxUses };
    benefits = parseBenefits(m.benefits);
  }

  // ---- discounts: worked out here, on top of whatever discount was typed on each line
  const rules = discountRules(benefits);
  let discountTotal = 0;
  if (apply && rules.length > 0) {
    const ids = [...new Set(ctx.items.map((i) => i.stockItemId).filter((v): v is number => v != null))];
    const stock = ids.length ? await prisma.stockItem.findMany({ where: { id: { in: ids } }, select: { id: true, categoryId: true, subCategoryId: true } }) : [];
    const byId = new Map(stock.map((s) => [s.id, s]));
    const lines = ctx.items.map((it) => {
      const s = it.stockItemId != null ? byId.get(it.stockItemId) : undefined; // a picked product decides its own category
      return { categoryId: s?.categoryId ?? it.categoryId, subCategoryId: s ? s.subCategoryId : it.subCategoryId, stockItemId: it.stockItemId, base: it.parentIndex != null ? 0 : round2(it.price * it.quantity - it.itemDiscount) };
    });
    const extra = benefitDiscounts(lines, rules);
    ctx.items.forEach((it, i) => {
      if (extra[i] <= 0) return;
      it.itemDiscount = round2(it.itemDiscount + extra[i]);
      it.itemDiscountType = "AMOUNT";
      it.total = round2(it.price * it.quantity - it.itemDiscount);
    });
    discountTotal = round2(extra.reduce((s, v) => s + v, 0));
  }

  const feeItem = sell
    ? {
        categoryId: null, categoryName: "Membership", subCategoryId: null, subCategoryName: null, variantId: null, variantName: null, parentIndex: null, stockItemId: null,
        description: `Membership: ${sell.name} (${durationLabel(sell.durationValue, sell.durationUnit)})`,
        price: sell.price, quantity: 1, itemDiscount: 0, itemDiscountType: "PERCENT", gstRate: null, total: sell.price, costPrice: 0,
      }
    : null;

  const otpGiven = num(req.otpChallengeId) != null && typeof req.otpToken === "string" && req.otpToken.length > 0;
  if (apply && !otpGiven) throw new HttpError(400, "Verify the customer's OTP to use their membership benefits");

  return {
    feeItem,
    discountTotal,
    consumeOtp: async (tx) => {
      if (!apply) return;
      await consumeOtpToken(tx, { challengeId: num(req.otpChallengeId)!, token: req.otpToken!, mobile, ...(sell ? { planId: sell.id } : { membershipId: use!.id }) });
    },
    record: async (tx, bill, customer, customerName, customerMobile, user) => {
      let membershipId = use?.id ?? null;
      if (sell) {
        const created = await tx.customerMembership.create({
          data: {
            planId: sell.id, customerId: customer?.id ?? null, mobile: customerMobile, mobileKey: mobileKey(customerMobile), customerName,
            planName: sell.name, price: sell.price, maxUses: sell.maxUses, benefits: sell.benefits as unknown as Prisma.InputJsonValue,
            startsAt: bill.date, endsAt: membershipEnd(bill.date, sell.durationValue, sell.durationUnit), soldBillId: bill.id, soldById: user.id,
          },
        });
        membershipId = created.id;
      }
      if (apply && membershipId != null) {
        if (use && use.maxUses != null) {
          // checked again inside the transaction, in case another bill used the last visit a moment ago
          await tx.$queryRaw`SELECT "id" FROM "CustomerMembership" WHERE "id" = ${membershipId} FOR UPDATE`; // two bills can't take the last visit together
          const used = await tx.membershipRedemption.count({ where: { membershipId, bill: { is: { deletedAt: null } } } });
          if (used >= use.maxUses) throw new HttpError(400, "This membership has no visits left");
        }
        await tx.membershipRedemption.create({ data: { membershipId, billId: bill.id, discountAmount: discountTotal, otpChallengeId: num(req.otpChallengeId), userId: user.id } });
      }
    },
  };
}
