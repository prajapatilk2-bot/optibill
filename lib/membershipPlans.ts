import { z } from "zod";
import { OFFER_SCOPES } from "@/lib/offerScopes";
import { hasPermission, type PermissionSubject } from "@/lib/permissions";

/** Who may create / edit membership plans and offers: the owner, and anyone with the "Create / Edit Offers, Coupons & Membership Plans" permission (managers by default). */
export const canManage = (user: PermissionSubject) => hasPermission(user, "manage_offers");

const planFields = {
  name: z.string().trim().min(1).max(100),
  description: z.string().trim().max(300).nullish(),
  durationValue: z.number().int().min(1).max(3650),
  durationUnit: z.enum(["DAYS", "MONTHS", "YEARS"]),
  price: z.number().min(0).max(10_000_000),
  maxUses: z.number().int().min(1).max(1000).nullish(),
  benefits: z.array(z.unknown()).max(30),
};
/** Creating a plan: a new plan starts switched off unless said otherwise. */
export const planSchema = z.strictObject({ ...planFields, isActive: z.boolean().default(false) });
/** Editing: only the fields sent change (a missing isActive must NOT switch the plan off). */
export const planPatchSchema = z.strictObject({ ...planFields, isActive: z.boolean().optional() }).partial();

// Offers and coupons. (Memberships are sold plans with their own section: see /api/memberships.)
export const offerSchema = z
  .strictObject({
    name: z.string().min(1).max(100).trim(),
    type: z.enum(["OFFER", "COUPON"]).default("OFFER"),
    description: z.string().max(300).trim().optional().nullable(),
    discountType: z.enum(["PERCENT", "AMOUNT"]).default("PERCENT"),
    discountValue: z.number().min(0).max(100000).default(0),
    code: z.string().max(50).trim().toUpperCase().optional().nullable(),
    isActive: z.boolean().default(false),
    validFrom: z.string().datetime().optional().nullable(),
    validTo: z.string().datetime().optional().nullable(),
    scopeType: z.enum(OFFER_SCOPES).default("ALL"),
    scopeId: z.number().int().positive().optional().nullable(),
    giftStockItemId: z.number().int().positive().optional().nullable(),
    giftQuantity: z.number().int().min(1).max(100).default(1),
    giftPrice: z.number().min(0).max(10_000_000).default(0),
    giftChargeInBill: z.boolean().default(true),
    giftShowPrice: z.boolean().default(true),
  })
  .refine((o) => o.discountValue > 0 || !!o.giftStockItemId, { message: "Give a discount, a gift product, or both", path: ["discountValue"] })
  .refine((o) => o.discountType !== "PERCENT" || o.discountValue <= 100, { message: "A percentage discount can't be more than 100%", path: ["discountValue"] })
  .refine((o) => !o.validFrom || !o.validTo || new Date(o.validFrom) <= new Date(o.validTo), { message: "The end date is before the start date", path: ["validTo"] });

