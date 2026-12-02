import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { cleanName } from "@/lib/categoryDelete";
import { HttpError, isDateStr, requiredStr, str } from "@/lib/http";
import { dayStart } from "@/lib/dates";
import { optionalText } from "@/lib/users";
import { COUNT_UNITS, GSTIN_RE, UNITS, isPurchaseStatus, purchaseLine, type PurchaseStatus } from "@/lib/purchaseTypes";

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** Supplier form body -> Prisma data. GSTIN (optional) must be 15 letters / digits. */
export function parseSupplierBody(body: Record<string, unknown>) {
  const gstin = optionalText(body.gstin, 20, "GSTIN")?.toUpperCase().replace(/\s/g, "") ?? null;
  if (gstin && !GSTIN_RE.test(gstin)) throw new HttpError(400, "GSTIN must be 15 letters / digits, like 29ABCDE1234F1Z5");
  const email = optionalText(body.email, 120, "Email")?.toLowerCase() ?? null;
  if (email && !EMAIL.test(email)) throw new HttpError(400, "Enter a valid email address");
  const ifsc = optionalText(body.bankIFSC, 20, "IFSC code")?.toUpperCase() ?? null;
  return {
    name: requiredStr(body.name, "Name").slice(0, 100),
    phone: optionalText(body.phone, 30, "Phone"),
    email,
    gstin,
    address: optionalText(body.address, 500, "Address"),
    city: optionalText(body.city, 60, "City"),
    state: optionalText(body.state, 60, "State"),
    bankName: optionalText(body.bankName, 80, "Bank name"),
    bankAccount: optionalText(body.bankAccount, 40, "Account number"),
    bankIFSC: ifsc,
    notes: optionalText(body.notes, 1000, "Notes"),
  };
}

const num = (v: unknown, label: string, max = 100_000_000) => {
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || n > max) throw new HttpError(400, `${label} must be a number, 0 or more`);
  return n;
};

/** Purchase form body -> header + computed items. GST amounts and totals are always calculated here, never trusted. */
export async function parsePurchaseBody(body: Record<string, unknown>) {
  const supplierId = requiredStr(body.supplierId, "Supplier");
  const supplier = await prisma.supplier.findUnique({ where: { id: supplierId } });
  if (!supplier) throw new HttpError(400, "Choose a supplier");

  const dateStr = str(body.invoiceDate);
  if (dateStr && !isDateStr(dateStr)) throw new HttpError(400, "Invalid invoice date");
  const status: PurchaseStatus = isPurchaseStatus(body.status) ? body.status : "RECEIVED";

  if (!Array.isArray(body.items) || body.items.length === 0) throw new HttpError(400, "Add at least one item");
  if (body.items.length > 200) throw new HttpError(400, "Too many items (200 at most)");
  const [categories, subCategories] = await Promise.all([prisma.category.findMany(), prisma.subCategory.findMany()]);

  let subtotal = 0;
  let totalGst = 0;
  const items = body.items.map((raw, i) => {
    const r = (raw ?? {}) as Record<string, unknown>;
    const n = `Item ${i + 1}`;
    const productName = requiredStr(r.productName, `${n}: product name`).slice(0, 120);
    const qty = num(r.qty, `${n}: quantity`, 1_000_000);
    if (qty <= 0) throw new HttpError(400, `${n}: quantity must be more than 0`);
    const costPrice = num(r.costPrice, `${n}: cost price`);
    const gstRate = num(r.gstRate ?? 0, `${n}: GST rate`, 100);
    const unit = str(r.unit) ?? "pcs";
    if (!(UNITS as readonly string[]).includes(unit)) throw new HttpError(400, `${n}: choose a unit`);

    const categoryId = r.categoryId === null || r.categoryId === undefined || r.categoryId === "" ? null : Number(r.categoryId);
    const cat = categoryId === null ? null : categories.find((c) => c.id === categoryId);
    if (categoryId !== null && !cat) throw new HttpError(400, `${n}: that category no longer exists`);
    const subId = r.subCategoryId === null || r.subCategoryId === undefined || r.subCategoryId === "" ? null : Number(r.subCategoryId);
    const sub = subId === null ? null : subCategories.find((s) => s.id === subId && s.categoryId === categoryId);
    if (subId !== null && !sub) throw new HttpError(400, `${n}: that sub-category doesn't belong to the category`);

    const line = purchaseLine(costPrice, qty, gstRate);
    subtotal += line.base;
    totalGst += line.gstAmount;
    return {
      productName,
      categoryId: cat?.id ?? null,
      categoryName: cat ? cleanName(cat.name) : null,
      subCategoryId: sub?.id ?? null,
      qty,
      unit,
      costPrice: r2(costPrice),
      gstRate: r2(gstRate),
      gstAmount: line.gstAmount,
      totalAmount: line.totalAmount,
    };
  });
  subtotal = r2(subtotal);
  totalGst = r2(totalGst);
  return {
    supplier,
    header: {
      supplierId,
      invoiceNo: optionalText(body.invoiceNo, 60, "Invoice number"),
      invoiceDate: dateStr ? dayStart(dateStr) : new Date(),
      status,
      notes: optionalText(body.notes, 1000, "Notes"),
      subtotal,
      totalGst,
      totalAmount: r2(subtotal + totalGst),
    },
    items,
  };
}

type StockLine = { categoryId: number | null; subCategoryId: number | null; qty: number; unit: string | null; costPrice?: number };

/**
 * Moves tracked stock for the items of a RECEIVED purchase. "add" = goods came in; "remove" = that receipt is undone
 * (the purchase is edited). A received item also sets the line's cost price (latest wins). Only whole-count units (pcs, pairs, boxes, sets) with a category whose stock line exists
 * are touched — a sub-category's own line first, else the category's. Stock never goes below 0. Each change is logged
 * in the stock history. Returns how many lines were changed and how many items were left alone.
 */
export async function movePurchaseStock(
  tx: Prisma.TransactionClient,
  items: StockLine[],
  direction: "add" | "remove",
  user: { name: string }
): Promise<{ updated: number; skipped: number }> {
  const catIds = [...new Set(items.map((i) => i.categoryId).filter((v): v is number => v != null))];
  const lines = catIds.length > 0 ? await tx.stockItem.findMany({ where: { categoryId: { in: catIds } } }) : [];
  const qtyByLine = new Map<number, number>();
  const costByLine = new Map<number, number>(); // latest cost per unit seen for each line
  let skipped = 0;
  for (const it of items) {
    const whole = Math.round(it.qty);
    const line =
      it.categoryId == null || !COUNT_UNITS.includes(it.unit ?? "pcs") || whole <= 0
        ? undefined
        : (it.subCategoryId != null ? lines.find((l) => l.subCategoryId === it.subCategoryId && l.variantId == null) : undefined) ??
          lines.find((l) => l.categoryId === it.categoryId && l.subCategoryId === null);
    if (!line) {
      skipped++;
      continue;
    }
    qtyByLine.set(line.id, (qtyByLine.get(line.id) ?? 0) + whole);
    if (it.costPrice !== undefined && it.costPrice > 0) costByLine.set(line.id, it.costPrice);
  }
  for (const [id, qty] of qtyByLine) {
    const before = await tx.stockItem.findUniqueOrThrow({ where: { id } });
    const next = Math.max(0, before.currentStock + (direction === "add" ? qty : -qty));
    // goods coming in also tell us what they cost (profit reports use it): the latest received cost wins
    const cost = direction === "add" ? costByLine.get(id) : undefined;
    await tx.stockItem.update({ where: { id }, data: { currentStock: next, ...(cost !== undefined ? { costPrice: cost } : {}) } });
    await tx.stockAdjustment.create({
      data: { stockItemId: id, previousStock: before.currentStock, newStock: next, reason: direction === "add" ? "Restock" : "Correction", userName: user.name },
    });
  }
  return { updated: qtyByLine.size, skipped };
}
