import type { Category } from "@prisma/client";
import { HttpError, round2, str } from "@/lib/http";
import { amountFromPercent, lineDiscountAmount, percentFromAmount } from "@/lib/discount";

/** Validate the bill lines. Category names are snapshotted onto each line. */
export function parseItems(raw: unknown, categories: Category[]) {
  const rawItems = Array.isArray(raw) ? raw : [];
  if (rawItems.length === 0) throw new HttpError(400, "Add at least one item");
  if (rawItems.length > 100) throw new HttpError(400, "Too many items");
  const catName = new Map(categories.map((c) => [c.id, c.name]));

  return rawItems.map((item, i) => {
    const r = (item ?? {}) as Record<string, unknown>;
    const price = Number(r.price);
    const quantity = Number(r.quantity);
    const categoryId = r.categoryId == null || r.categoryId === "" ? null : Number(r.categoryId);
    const description = str(r.description) ?? "";
    const categoryName = categoryId != null ? catName.get(categoryId) ?? null : null;
    const row = i + 1;
    if (!Number.isFinite(price) || price < 0) throw new HttpError(400, `Item ${row}: enter a valid price`);
    if (!Number.isInteger(quantity) || quantity < 1) throw new HttpError(400, `Item ${row}: quantity must be 1 or more`);
    if (!description && !categoryName) throw new HttpError(400, `Item ${row}: choose a category or enter a description`);

    // Optional discount on this line: the value typed + whether it was a % or a ₹ amount
    const gross = round2(price * quantity);
    const type = r.itemDiscountType === "AMOUNT" ? "AMOUNT" : "PERCENT";
    const value = r.itemDiscountValue == null || r.itemDiscountValue === "" ? 0 : Number(r.itemDiscountValue);
    if (!Number.isFinite(value) || value < 0) throw new HttpError(400, `Item ${row}: enter a valid discount`);
    if (type === "PERCENT" && value > 100) throw new HttpError(400, `Item ${row}: discount % must be between 0 and 100`);
    if (type === "AMOUNT" && value > gross) throw new HttpError(400, `Item ${row}: the discount can't be more than the item amount`);
    const itemDiscount = lineDiscountAmount(gross, type, value);

    return {
      categoryId: categoryName ? categoryId : null,
      categoryName,
      description,
      price: round2(price),
      quantity,
      itemDiscount,
      itemDiscountType: type,
      total: round2(gross - itemDiscount),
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

const RX_FIELDS = ["odSph", "odCyl", "odAxis", "osSph", "osCyl", "osAxis", "add", "pd", "remarks"] as const;
export type BillPrescription = Record<(typeof RX_FIELDS)[number], string | null>;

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
  return any ? data : null;
}

export function parseGender(v: unknown): string | null {
  const g = str(v);
  if (g && !["Male", "Female", "Other"].includes(g)) throw new HttpError(400, "Invalid gender");
  return g;
}
