import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { activeStock, cleanName } from "@/lib/categoryDelete";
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
  const [categories, subCategories, variants] = await Promise.all([prisma.category.findMany(), prisma.subCategory.findMany(), prisma.variant.findMany()]);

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

    // the third level (optional, and only under a chosen sub-category)
    const variantId = r.variantId === null || r.variantId === undefined || r.variantId === "" ? null : Number(r.variantId);
    const variant = variantId === null ? null : variants.find((v) => v.id === variantId && sub && v.subCategoryId === sub.id);
    if (variantId !== null && !variant) throw new HttpError(400, `${n}: that variant doesn't belong to the sub-category`);

    const line = purchaseLine(costPrice, qty, gstRate);
    subtotal += line.base;
    totalGst += line.gstAmount;
    return {
      productName,
      categoryId: cat?.id ?? null,
      categoryName: cat ? cleanName(cat.name) : null,
      subCategoryId: sub?.id ?? null,
      variantId: variant?.id ?? null,
      updateStock: r.updateStock !== false, // "Update stock on receive" (default on)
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
      noStockUpdate: body.noStockUpdate === true, // "This purchase does not update stock": no line of it touches stock
      notes: optionalText(body.notes, 1000, "Notes"),
      subtotal,
      totalGst,
      totalAmount: r2(subtotal + totalGst),
    },
    items,
  };
}

// ------------------------------------------------------------------------------------------------ stock
export interface PurchaseStockResult {
  /** existing stock lines that got more stock */
  updated: number;
  /** new stock lines made for products that were not in Stock yet */
  created: number;
  /** lines that wanted a stock update but could not get one (see notes) */
  skipped: number;
  notes: { product: string; reason: string }[];
}

type DbItem = {
  id: string;
  productName: string;
  categoryId: number | null;
  subCategoryId: number | null;
  variantId: number | null;
  updateStock: boolean;
  stockItemId: number | null;
  stockQty: number | null;
  qty: number;
  unit: string | null;
  costPrice: number;
};

/**
 * The goods of a RECEIVED purchase come into Stock. For every line that has "Update stock on receive" ticked (and unless the whole
 * purchase says it does not update stock): a stock line with the same product name is increased (the one in the chosen category /
 * sub-category / variant first), otherwise a new stock line is created in the chosen category. A line without a category can
 * only add to an existing product of that name. Only whole-count units (pcs, pairs, boxes, sets) move stock. The latest received cost
 * (GST-exclusive) becomes the line's cost price, and every change is logged in the stock history. What each line did is
 * remembered on it (stockItemId / stockQty) so that editing the purchase can take exactly that back.
 */
export async function addPurchaseStock(tx: Prisma.TransactionClient, purchase: { noStockUpdate: boolean; items: DbItem[] }, user: { name: string }): Promise<PurchaseStockResult> {
  const res: PurchaseStockResult = { updated: 0, created: 0, skipped: 0, notes: [] };
  if (purchase.noStockUpdate) return res;
  const wanting = purchase.items.filter((i) => i.updateStock);
  if (wanting.length === 0) return res;
  await tx.$queryRaw`SELECT 1 AS locked FROM (SELECT pg_advisory_xact_lock(481517)) AS l`; // the same lock as adding a stock line by hand
  for (const it of wanting) {
    const whole = Math.round(it.qty);
    if (!COUNT_UNITS.includes(it.unit ?? "pcs") || whole <= 0) {
      res.skipped++;
      res.notes.push({ product: it.productName, reason: "Stock only changes for pcs / pairs / boxes / sets" });
      continue;
    }
    // 1. the product by name (the chosen category first; a same-named product that lives in another category is another product)
    let candidates = await tx.stockItem.findMany({ where: { productName: { equals: it.productName, mode: "insensitive" }, ...activeStock }, orderBy: { id: "asc" } });
    if (it.categoryId != null) candidates = candidates.filter((c) => c.categoryId === it.categoryId);
    const exact = candidates.find((c) => c.subCategoryId === (it.subCategoryId ?? null) && c.variantId === (it.variantId ?? null));
    const line = exact ?? candidates[0];

    let stockId: number;
    if (line) {
      stockId = line.id;
      const next = line.currentStock + whole;
      // goods coming in also tell us what they cost: the latest received cost (without GST) wins
      await tx.stockItem.update({ where: { id: line.id }, data: { currentStock: next, ...(it.costPrice > 0 ? { costPrice: it.costPrice, costPriceIncludesGst: false, costGstRate: null } : {}) } });
      await tx.stockAdjustment.create({ data: { stockItemId: line.id, previousStock: line.currentStock, newStock: next, reason: "Restock", userName: user.name } });
      res.updated++;
    } else if (it.categoryId != null) {
      const made = await tx.stockItem.create({
        data: { categoryId: it.categoryId, subCategoryId: it.subCategoryId, variantId: it.variantId, productName: it.productName, currentStock: whole, lowStockAlert: 5, costPrice: it.costPrice > 0 ? it.costPrice : 0 },
      });
      await tx.stockAdjustment.create({ data: { stockItemId: made.id, previousStock: 0, newStock: whole, reason: "Restock", userName: user.name } });
      stockId = made.id;
      res.created++;
    } else {
      res.skipped++;
      res.notes.push({ product: it.productName, reason: "Not in Stock yet: choose a category to create it" });
      continue;
    }
    await tx.purchaseItem.update({ where: { id: it.id }, data: { stockItemId: stockId, stockQty: whole } });
  }
  return res;
}

/**
 * Takes back what a RECEIVED purchase added (before it is edited): exactly the quantity each line added to the stock line it
 * touched (never below 0). A stock line that the purchase created stays (with its history). Purchases saved before lines
 * remembered this are undone the old way, by category.
 */
export async function undoPurchaseStock(tx: Prisma.TransactionClient, purchase: { noStockUpdate: boolean; items: DbItem[] }, user: { name: string }): Promise<void> {
  const remembered = purchase.items.filter((i) => i.stockItemId != null && (i.stockQty ?? 0) > 0);
  for (const it of remembered) {
    const before = await tx.stockItem.findUnique({ where: { id: it.stockItemId! } });
    if (!before) continue; // the stock line was removed meanwhile
    const next = Math.max(0, before.currentStock - it.stockQty!);
    await tx.stockItem.update({ where: { id: before.id }, data: { currentStock: next } });
    await tx.stockAdjustment.create({ data: { stockItemId: before.id, previousStock: before.currentStock, newStock: next, reason: "Correction", userName: user.name } });
  }
  // older purchases: nothing was remembered, but their category lines were increased
  if (!purchase.noStockUpdate) {
    const legacy = purchase.items.filter((i) => i.updateStock && i.stockQty == null && i.stockItemId == null && i.categoryId != null);
    if (legacy.length > 0) await legacyRemoveByCategory(tx, legacy, user);
  }
}

type StockLine = { categoryId: number | null; subCategoryId: number | null; qty: number; unit: string | null; costPrice?: number };

async function legacyRemoveByCategory(tx: Prisma.TransactionClient, items: StockLine[], user: { name: string }) {
  const catIds = [...new Set(items.map((i) => i.categoryId).filter((v): v is number => v != null))];
  const lines = catIds.length > 0 ? await tx.stockItem.findMany({ where: { categoryId: { in: catIds } } }) : [];
  const qtyByLine = new Map<number, number>();
  for (const it of items) {
    const whole = Math.round(it.qty);
    const line =
      it.categoryId == null || !COUNT_UNITS.includes(it.unit ?? "pcs") || whole <= 0
        ? undefined
        : (it.subCategoryId != null ? lines.find((l) => l.subCategoryId === it.subCategoryId && l.variantId == null) : undefined) ??
          lines.find((l) => l.categoryId === it.categoryId && l.subCategoryId === null);
    if (line) qtyByLine.set(line.id, (qtyByLine.get(line.id) ?? 0) + whole);
  }
  for (const [id, qty] of qtyByLine) {
    const before = await tx.stockItem.findUniqueOrThrow({ where: { id } });
    const next = Math.max(0, before.currentStock - qty);
    await tx.stockItem.update({ where: { id }, data: { currentStock: next } });
    await tx.stockAdjustment.create({ data: { stockItemId: id, previousStock: before.currentStock, newStock: next, reason: "Correction", userName: user.name } });
  }
}
