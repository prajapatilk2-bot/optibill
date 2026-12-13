import { prisma } from "@/lib/db";
import { HttpError } from "@/lib/http";
import { parseBenefits, type Benefit, type BenefitScope } from "@/lib/benefits";

/**
 * Benefits typed in the plan form -> what is stored. Every category / sub-category / product they point at must exist, and the names
 * saved next to them come from the database, not from the request.
 */
export async function resolveBenefits(raw: unknown): Promise<Benefit[]> {
  const parsed = parseBenefits(raw);
  if (Array.isArray(raw) && parsed.length !== raw.length) throw new HttpError(400, "One of the benefits is incomplete or invalid. Check each rule has a value, and a product / category where needed.");
  const ids = (kind: string) => [...new Set(parsed.flatMap((b) => (b.kind === "DISCOUNT" && b.scope === kind && b.targetId != null ? [b.targetId] : [])))];
  const [cats, subs, prods, gifts] = await Promise.all([
    ids("CATEGORY").length ? prisma.category.findMany({ where: { id: { in: ids("CATEGORY") }, deletedAt: null }, select: { id: true, name: true } }) : [],
    ids("SUBCATEGORY").length ? prisma.subCategory.findMany({ where: { id: { in: ids("SUBCATEGORY") }, deletedAt: null }, select: { id: true, name: true } }) : [],
    ids("PRODUCT").length ? prisma.stockItem.findMany({ where: { id: { in: ids("PRODUCT") }, deletedAt: null }, select: { id: true, productName: true } }) : [],
    parsed.some((b) => b.kind === "GIFT") ? prisma.stockItem.findMany({ where: { id: { in: parsed.flatMap((b) => (b.kind === "GIFT" ? [b.stockItemId] : [])) }, deletedAt: null }, select: { id: true, productName: true } }) : [],
  ]);
  const name = {
    CATEGORY: new Map<number, string>(cats.map((c) => [c.id, String(c.name)])),
    SUBCATEGORY: new Map<number, string>(subs.map((c) => [c.id, String(c.name)])),
    PRODUCT: new Map<number, string>(prods.map((c) => [c.id, String(c.productName)])),
  } as Record<Exclude<BenefitScope, "ALL">, Map<number, string>>;
  const giftName = new Map<number, string>(gifts.map((g) => [g.id, String(g.productName)]));
  return parsed.map((b) => {
    if (b.kind === "GIFT") {
      const n = giftName.get(b.stockItemId);
      if (!n) throw new HttpError(400, "A gift product no longer exists. Pick it again.");
      return { ...b, name: n };
    }
    if (b.scope === "ALL") return b;
    const n = name[b.scope].get(b.targetId!);
    if (!n) throw new HttpError(400, `The ${b.scope === "CATEGORY" ? "category" : b.scope === "SUBCATEGORY" ? "sub-category" : "product"} chosen for a discount no longer exists. Pick it again.`);
    return { ...b, targetName: n };
  });
}

import { OFFER_SCOPES } from "@/lib/offerScopes";

/**
 * The product links of an offer / coupon: which products the discount applies to, and an optional gift product.
 * Checked against the database; the names saved with them come from there.
 */
export async function resolveOfferLinks(input: { scopeType?: string; scopeId?: number | null; giftStockItemId?: number | null }) {
  const scopeType = (OFFER_SCOPES as readonly string[]).includes(input.scopeType ?? "ALL") ? (input.scopeType ?? "ALL") : "ALL";
  let scopeId: number | null = null;
  let scopeName: string | null = null;
  if (scopeType !== "ALL") {
    if (!input.scopeId) throw new HttpError(400, `Choose the ${scopeType === "CATEGORY" ? "category" : scopeType === "SUBCATEGORY" ? "sub-category" : "product"} this offer applies to`);
    const row =
      scopeType === "CATEGORY" ? await prisma.category.findFirst({ where: { id: input.scopeId, deletedAt: null }, select: { name: true } })
      : scopeType === "SUBCATEGORY" ? await prisma.subCategory.findFirst({ where: { id: input.scopeId, deletedAt: null }, select: { name: true } })
      : await prisma.stockItem.findFirst({ where: { id: input.scopeId, deletedAt: null }, select: { productName: true } });
    if (!row) throw new HttpError(400, "The category / product chosen for this offer no longer exists");
    scopeId = input.scopeId;
    scopeName = "productName" in row ? row.productName : row.name;
  }
  let giftStockItemId: number | null = null;
  let giftName: string | null = null;
  if (input.giftStockItemId) {
    const g = await prisma.stockItem.findFirst({ where: { id: input.giftStockItemId, deletedAt: null }, select: { productName: true } });
    if (!g) throw new HttpError(400, "The gift product no longer exists");
    giftStockItemId = input.giftStockItemId;
    giftName = g.productName;
  }
  return { scopeType, scopeId, scopeName, giftStockItemId, giftName };
}
