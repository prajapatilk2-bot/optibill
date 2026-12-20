import type { Category, SubCategory, Variant } from "@prisma/client";
import { HttpError, round2, str } from "@/lib/http";
import { cleanName } from "@/lib/categoryDelete";
import { amountFromPercent, lineDiscountAmount, percentFromAmount } from "@/lib/discount";
import type { GstSlab } from "@/lib/gst";

/** Validate the bill lines. Category / sub-category names are snapshotted onto each line (internal reference only). */
export function parseItems(raw: unknown, categories: Category[], subCategories: SubCategory[], gst: { enabled: boolean; slabs: GstSlab[] }, variants: Variant[] = []) {
  const rawItems = Array.isArray(raw) ? raw : [];
  if (rawItems.length === 0) throw new HttpError(400, "Add at least one item");
  if (rawItems.length > 100) throw new HttpError(400, "Too many items");
  const catName = new Map(categories.map((c) => [c.id, cleanName(c.name)])); // a deleted category keeps its real name on old bills
  const subById = new Map(subCategories.map((sc) => [sc.id, sc]));
  const variantById = new Map(variants.map((v) => [v.id, v]));

  return rawItems.map((item, i) => {
    const r = (item ?? {}) as Record<string, unknown>;
    const price = Number(r.price);
    const quantity = Number(r.quantity);
    const categoryId = r.categoryId == null || r.categoryId === "" ? null : Number(r.categoryId);
    const description = str(r.description) ?? "";
    const categoryName = categoryId != null ? catName.get(categoryId) ?? null : null;
    const subRaw = r.subCategoryId == null || r.subCategoryId === "" ? null : Number(r.subCategoryId);
    const sub = subRaw != null ? subById.get(subRaw) : undefined;
    const variantRaw = r.variantId == null || r.variantId === "" ? null : Number(r.variantId);
    const variant = variantRaw != null ? variantById.get(variantRaw) : undefined;
    const row = i + 1;
    // An offer / free item belongs to an earlier, normal line (parentIndex = that line's position in the list). One level only.
    const parentRaw = r.parentIndex == null || r.parentIndex === "" ? null : Number(r.parentIndex);
    if (parentRaw != null) {
      const parent = Number.isInteger(parentRaw) && parentRaw >= 0 && parentRaw < i ? ((rawItems[parentRaw] ?? {}) as Record<string, unknown>) : null;
      if (!parent) throw new HttpError(400, `Item ${row}: an offer item must come after the item it belongs to`);
      if (parent.parentIndex != null && parent.parentIndex !== "") throw new HttpError(400, `Item ${row}: an offer item can't belong to another offer item`);
    }
    const isOffer = parentRaw != null;
    const stockRaw = r.stockItemId == null || r.stockItemId === "" ? null : Number(r.stockItemId);
    const stockItemId = stockRaw != null && Number.isInteger(stockRaw) && stockRaw > 0 ? stockRaw : null; // checked against the database when the bill is saved
    if (!Number.isFinite(price) || price < 0) throw new HttpError(400, `Item ${row}: enter a valid price`);
    if (!Number.isInteger(quantity) || quantity < 1) throw new HttpError(400, `Item ${row}: quantity must be 1 or more`);
    // The description is what customers see on their bill, so it is required (category / sub-category are internal)
    if (!description) throw new HttpError(400, `Item ${row}: enter a description`);
    if (subRaw != null && (!sub || !categoryName || sub.categoryId !== categoryId)) {
      throw new HttpError(400, `Item ${row}: that sub-category does not belong to the chosen category`);
    }
    // the third level: a variant must belong to the chosen sub-category (a variant can't be given without one)
    if (variantRaw != null && (!variant || !sub || variant.subCategoryId !== sub.id)) {
      throw new HttpError(400, `Item ${row}: that variant does not belong to the chosen sub-category`);
    }

    // Optional discount on this line: the value typed + whether it was a % or a ₹ amount
    const gross = round2(price * quantity);
    const type = r.itemDiscountType === "AMOUNT" ? "AMOUNT" : "PERCENT";
    const value = r.itemDiscountValue == null || r.itemDiscountValue === "" ? 0 : Number(r.itemDiscountValue);
    if (!Number.isFinite(value) || value < 0) throw new HttpError(400, `Item ${row}: enter a valid discount`);
    if (type === "PERCENT" && value > 100) throw new HttpError(400, `Item ${row}: discount % must be between 0 and 100`);
    if (type === "AMOUNT" && value > gross) throw new HttpError(400, `Item ${row}: the discount can't be more than the item amount`);
    const itemDiscount = lineDiscountAmount(gross, type, value);

    // GST % included in this line's price. Only meaningful while GST is switched on, and only the configured slab rates.
    let gstRate: number | null = null;
    const gstRaw = r.gstRate == null || r.gstRate === "" ? 0 : Number(r.gstRate);
    if (gst.enabled && gstRaw !== 0) {
      if (!Number.isFinite(gstRaw) || !gst.slabs.some((s) => Math.abs(s.rate - gstRaw) < 1e-9)) {
        throw new HttpError(400, `Item ${row}: that GST rate is not in your GST slabs`);
      }
      gstRate = gstRaw;
    }

    return {
      // an offer item is filed under no category: it only takes stock when a stock product was chosen for it
      categoryId: !isOffer && categoryName ? categoryId : null,
      categoryName: isOffer ? null : categoryName,
      subCategoryId: !isOffer && sub ? sub.id : null,
      subCategoryName: !isOffer && sub ? cleanName(sub.name) : null,
      variantId: !isOffer && variant ? variant.id : null,
      variantName: !isOffer && variant ? cleanName(variant.name) : null,
      parentIndex: parentRaw,
      stockItemId,
      description,
      price: round2(price),
      quantity,
      itemDiscount,
      itemDiscountType: type,
      gstRate,
      total: round2(gross - itemDiscount),
      // display only: nothing in any total reads these
      hidePrice: r.hidePrice === true,
      listPrice: r.listPrice == null || r.listPrice === "" || !Number.isFinite(Number(r.listPrice)) || Number(r.listPrice) <= 0 ? null : round2(Number(r.listPrice)),
    };
  });
}

/**
 * Discount on the items subtotal. The browser may send a fixed `discountAmount` or a `discountPercent`;
 * the amount wins when both are present. The percent that is stored is always derived from the final amount.
 */
export function parseDiscount(body: Record<string, unknown>, subtotal: number) {
  const hasAmount = body.discountAmount !== undefined && body.discountAmount !== null && body.discountAmount !== "";
  const hasPercent = body.discountPercent !== undefined && body.discountPercent !== null && body.discountPercent !== "";
  let amount = 0;
  if (hasAmount) {
    amount = Number(body.discountAmount);
    if (!Number.isFinite(amount) || amount < 0) throw new HttpError(400, "Enter a valid discount amount");
  } else if (hasPercent) {
    const pct = Number(body.discountPercent);
    if (!Number.isFinite(pct) || pct < 0 || pct > 100) throw new HttpError(400, "Discount % must be between 0 and 100");
    amount = amountFromPercent(subtotal, pct);
  }
  amount = round2(amount);
  if (amount > subtotal) throw new HttpError(400, "The discount can't be more than the bill subtotal");
  return { discountAmount: amount, discountPercent: percentFromAmount(subtotal, amount) };
}

const RX_FIELDS = ["odSph", "odCyl", "odAxis", "osSph", "osCyl", "osAxis", "odAdd", "osAdd", "pd", "remarks"] as const;
export type BillPrescription = Record<(typeof RX_FIELDS)[number], string | null> & { add: string | null; pdFar: string | null };

/** Optional prescription typed on the bill form. Returns null when every field is empty. */
export function parseBillPrescription(raw: unknown): BillPrescription | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const data = {} as BillPrescription;
  let any = false;
  for (const f of RX_FIELDS) {
    const v = str(r[f]);
    if (v && v.length > (f === "remarks" ? 1000 : 30)) throw new HttpError(400, "A prescription value is too long");
    data[f] = v;
    if (v) any = true;
  }
  // Older callers send one ADD for both eyes: it fills whichever eye wasn't given its own
  const legacyAdd = str(r.add);
  if (legacyAdd && legacyAdd.length > 30) throw new HttpError(400, "A prescription value is too long");
  if (legacyAdd) {
    if (r.odAdd === undefined) data.odAdd = legacyAdd;
    if (r.osAdd === undefined) data.osAdd = legacyAdd;
    any = true;
  }
  // the older single ADD column keeps the right eye's value (the left eye's when only that is filled); PD is also the far PD
  data.add = data.odAdd ?? data.osAdd;
  data.pdFar = data.pd;
  return any ? data : null;
}

export function parseGender(v: unknown): string | null {
  const g = str(v);
  if (g && !["Male", "Female", "Other"].includes(g)) throw new HttpError(400, "Invalid gender");
  return g;
}
