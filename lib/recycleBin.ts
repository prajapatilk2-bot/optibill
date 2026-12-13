import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { HttpError } from "@/lib/http";
import { moveBillStock } from "@/lib/billStock";
import { cleanName } from "@/lib/categoryDelete";
import { DELETED_CUSTOMER } from "@/lib/billCustomerMask";
import { findByNameAndMobile } from "@/lib/customers";
import { addPurchaseStock } from "@/lib/purchases";

// The Recycle Bin: what is behind /recycle-bin and the daily purge. Deleted things are only marked (deletedAt); here they are
// listed, restored, or removed for good. Customers, categories and sub-categories were soft-deleted before the bin existed;
// bills, prescriptions, stock lines, suppliers and purchases got the same treatment (see lib/softDelete.ts).

export const BIN_TYPES = ["customer", "bill", "prescription", "stock", "supplier", "purchase", "category", "subcategory", "variant"] as const;
export type BinType = (typeof BIN_TYPES)[number];
export const isBinType = (v: unknown): v is BinType => typeof v === "string" && (BIN_TYPES as readonly string[]).includes(v);

export const RETENTION_DAYS = 30;

export interface BinItem {
  type: BinType;
  id: string;
  /** the name or number people know it by (customer name, "Bill 20261202-0001", ...) */
  label: string;
  /** a second line: phone, amount, category ... */
  detail: string;
  deletedAt: string;
}

const MOBILE_SUFFIX = /#deleted-\d+$/;
const cleanMobile = (m: string) => m.replace(MOBILE_SUFFIX, "");
const money = (n: number) => `₹${new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n || 0)}`;

function intId(id: string): number {
  if (!/^\d{1,10}$/.test(id)) throw new HttpError(400, "Invalid id");
  return Number(id);
}
function strId(id: string): string {
  if (typeof id !== "string" || !/^[\w-]{1,60}$/.test(id)) throw new HttpError(400, "Invalid id");
  return id;
}

// ------------------------------------------------------------------------------------------------ listing
export interface BinFilter {
  types?: BinType[];
  from?: Date;
  /** exclusive */
  to?: Date;
  q?: string;
}

export async function listBin(f: BinFilter = {}): Promise<{ groups: Record<BinType, BinItem[]>; total: number }> {
  const want = new Set<BinType>(f.types && f.types.length > 0 ? f.types : BIN_TYPES);
  const when = { not: null, ...(f.from ? { gte: f.from } : {}), ...(f.to ? { lt: f.to } : {}) } as Prisma.DateTimeNullableFilter;
  const order = { deletedAt: "desc" as const };
  const take = 1000;
  const groups = Object.fromEntries(BIN_TYPES.map((t) => [t, [] as BinItem[]])) as Record<BinType, BinItem[]>;
  const at = (d: Date | null) => (d ?? new Date(0)).toISOString();

  const jobs: Promise<void>[] = [];
  if (want.has("customer"))
    jobs.push(
      prisma.customer.findMany({ where: { deletedAt: when }, orderBy: order, take, select: { id: true, name: true, mobile: true, deletedAt: true } }).then((rows) => {
        groups.customer = rows.map((c) => ({ type: "customer", id: String(c.id), label: c.name, detail: cleanMobile(c.mobile), deletedAt: at(c.deletedAt) }));
      })
    );
  if (want.has("bill"))
    jobs.push(
      prisma.bill.findMany({ where: { deletedAt: when }, orderBy: order, take, select: { id: true, billNo: true, type: true, customerName: true, total: true, deletedAt: true } }).then((rows) => {
        groups.bill = rows.map((b) => ({
          type: "bill",
          id: String(b.id),
          label: `${b.type === "QUOTATION" ? "Quotation" : "Bill"} ${b.billNo}`,
          detail: [b.customerName?.trim(), money(b.total)].filter(Boolean).join(" · "),
          deletedAt: at(b.deletedAt),
        }));
      })
    );
  if (want.has("prescription"))
    jobs.push(
      prisma.prescription.findMany({ where: { deletedAt: when }, orderBy: order, take, select: { id: true, name: true, mobile: true, date: true, deletedAt: true } }).then((rows) => {
        groups.prescription = rows.map((p) => ({ type: "prescription", id: String(p.id), label: p.name, detail: [p.mobile, `Prescription of ${p.date}`].filter(Boolean).join(" · "), deletedAt: at(p.deletedAt) }));
      })
    );
  if (want.has("stock"))
    jobs.push(
      prisma.stockItem.findMany({ where: { deletedAt: when }, orderBy: order, take, select: { id: true, productName: true, currentStock: true, deletedAt: true, category: { select: { name: true } }, subCategory: { select: { name: true } }, variant: { select: { name: true } } } }).then((rows) => {
        groups.stock = rows.map((s) => ({
          type: "stock",
          id: String(s.id),
          label: s.productName,
          detail: [[cleanName(s.category.name), s.subCategory ? cleanName(s.subCategory.name) : null, s.variant ? cleanName(s.variant.name) : null].filter(Boolean).join(" › "), `${s.currentStock} in stock`].join(" · "),
          deletedAt: at(s.deletedAt),
        }));
      })
    );
  if (want.has("supplier"))
    jobs.push(
      prisma.supplier.findMany({ where: { deletedAt: when }, orderBy: order, take, select: { id: true, name: true, phone: true, city: true, deletedAt: true } }).then((rows) => {
        groups.supplier = rows.map((s) => ({ type: "supplier", id: s.id, label: s.name, detail: [s.phone, s.city].filter(Boolean).join(" · "), deletedAt: at(s.deletedAt) }));
      })
    );
  if (want.has("purchase"))
    jobs.push(
      prisma.purchase.findMany({ where: { deletedAt: when }, orderBy: order, take, select: { id: true, invoiceNo: true, totalAmount: true, deletedAt: true, supplier: { select: { name: true } } } }).then((rows) => {
        groups.purchase = rows.map((p) => ({ type: "purchase", id: p.id, label: p.invoiceNo ? `Purchase ${p.invoiceNo}` : "Purchase", detail: `${p.supplier.name} · ${money(p.totalAmount)}`, deletedAt: at(p.deletedAt) }));
      })
    );
  if (want.has("category"))
    jobs.push(
      prisma.category.findMany({ where: { deletedAt: when }, orderBy: order, take, select: { id: true, name: true, deletedAt: true } }).then((rows) => {
        groups.category = rows.map((c) => ({ type: "category", id: String(c.id), label: cleanName(c.name), detail: "Category", deletedAt: at(c.deletedAt) }));
      })
    );
  if (want.has("subcategory"))
    jobs.push(
      prisma.subCategory.findMany({ where: { deletedAt: when }, orderBy: order, take, select: { id: true, name: true, deletedAt: true, category: { select: { name: true } } } }).then((rows) => {
        groups.subcategory = rows.map((s) => ({ type: "subcategory", id: String(s.id), label: cleanName(s.name), detail: `Sub-category of ${cleanName(s.category.name)}`, deletedAt: at(s.deletedAt) }));
      })
    );
  if (want.has("variant"))
    jobs.push(
      prisma.variant.findMany({ where: { deletedAt: when }, orderBy: order, take, select: { id: true, name: true, deletedAt: true, subCategory: { select: { name: true, category: { select: { name: true } } } } } }).then((rows) => {
        groups.variant = rows.map((v) => ({ type: "variant", id: String(v.id), label: cleanName(v.name), detail: `Variant of ${cleanName(v.subCategory.category.name)} › ${cleanName(v.subCategory.name)}`, deletedAt: at(v.deletedAt) }));
      })
    );
  await Promise.all(jobs);

  const q = f.q?.trim().toLowerCase();
  let total = 0;
  for (const t of BIN_TYPES) {
    if (q) groups[t] = groups[t].filter((i) => `${i.label} ${i.detail}`.toLowerCase().includes(q));
    total += groups[t].length;
  }
  return { groups, total };
}

// ------------------------------------------------------------------------------------------------ restore
/** Brings back the variants that were deleted together with their sub-category (same time), unless the name has been taken meanwhile. */
async function restoreVariantsTx(tx: Prisma.TransactionClient, subCategoryId: number, variants: { id: number; name: string; deletedAt: Date | null }[], at: Date | null) {
  for (const v of variants.filter((x) => x.deletedAt && at && x.deletedAt.getTime() === at.getTime())) {
    const vn = cleanName(v.name);
    if (!(await tx.variant.findFirst({ where: { subCategoryId, name: vn, deletedAt: null }, select: { id: true } }))) await tx.variant.update({ where: { id: v.id }, data: { deletedAt: null, name: vn } });
  }
}

/** Puts one item back. Throws 404 when it isn't in the bin and 409 (with a plain explanation) when something blocks it. */
export async function restoreItem(type: BinType, rawId: string): Promise<{ type: BinType; id: string; label: string }> {
  switch (type) {
    case "customer": {
      const id = intId(rawId);
      return prisma.$transaction(async (tx) => {
        const c = await tx.customer.findFirst({ where: { id, deletedAt: { not: null } } });
        if (!c) throw new HttpError(404, "Not found in the Recycle Bin");
        const mobile = cleanMobile(c.mobile);
        const clash = await findByNameAndMobile(tx, c.name, mobile, id); // the same name on the same number (other people may share the number)
        if (clash) throw new HttpError(409, `${clash.name} is already registered on ${mobile}. Change or delete that customer first.`);
        // the prescriptions that were deleted together with the customer (same timestamp) come back with them
        await tx.prescription.updateMany({ where: { customerId: id, deletedAt: c.deletedAt }, data: { deletedAt: null } });
        await tx.customer.update({ where: { id }, data: { deletedAt: null, mobile } });
        return { type, id: String(id), label: c.name };
      });
    }
    case "bill": {
      const id = intId(rawId);
      return prisma.$transaction(async (tx) => {
        const b = await tx.bill.findFirst({ where: { id, deletedAt: { not: null } }, include: { items: true } });
        if (!b) throw new HttpError(404, "Not found in the Recycle Bin");
        // a bill that used a membership's visit must not take it back if the membership has been used up meanwhile
        const uses = await tx.membershipRedemption.findMany({ where: { billId: id }, select: { membershipId: true, membership: { select: { maxUses: true, planName: true } } } });
        for (const u of uses) {
          if (u.membership.maxUses == null) continue;
          const live = await tx.membershipRedemption.count({ where: { membershipId: u.membershipId, billId: { not: id }, bill: { is: { deletedAt: null } } } });
          if (live >= u.membership.maxUses) throw new HttpError(409, `Restoring this bill would use more visits of the "${u.membership.planName}" membership than it allows.`);
        }
        if (b.type !== "QUOTATION") await moveBillStock(tx, b.items, "deduct"); // deleting it put the stock back: it is sold again now
        await tx.bill.update({ where: { id }, data: { deletedAt: null } }); // its items, payments and delivery requests never left
        return { type, id: String(id), label: `${b.type === "QUOTATION" ? "Quotation" : "Bill"} ${b.billNo}` };
      });
    }
    case "prescription": {
      const id = intId(rawId);
      const p = await prisma.prescription.findFirst({ where: { id, deletedAt: { not: null } }, include: { customer: { select: { name: true, deletedAt: true } } } });
      if (!p) throw new HttpError(404, "Not found in the Recycle Bin");
      if (p.customer?.deletedAt) throw new HttpError(409, `${p.customer.name} is in the Recycle Bin. Restore the customer first (their prescriptions come back with them).`);
      await prisma.prescription.update({ where: { id }, data: { deletedAt: null } });
      return { type, id: String(id), label: p.name };
    }
    case "stock": {
      const id = intId(rawId);
      return prisma.$transaction(async (tx) => {
        const s = await tx.stockItem.findFirst({ where: { id, deletedAt: { not: null } }, include: { category: true, subCategory: true, variant: true } });
        if (!s) throw new HttpError(404, "Not found in the Recycle Bin");
        if (s.category.deletedAt) throw new HttpError(409, `The category "${cleanName(s.category.name)}" is in the Recycle Bin. Restore it first.`);
        if (s.subCategory?.deletedAt) throw new HttpError(409, `The sub-category "${cleanName(s.subCategory.name)}" is in the Recycle Bin. Restore it first.`);
        if (s.variant?.deletedAt) throw new HttpError(409, `The variant "${cleanName(s.variant.name)}" is in the Recycle Bin. Restore it first.`);
        // one stock line per category / sub-category / variant: a new one may have been made meanwhile
        const clash = await tx.stockItem.findFirst({ where: { categoryId: s.categoryId, subCategoryId: s.subCategoryId, variantId: s.variantId, productName: s.productName, NOT: { id } }, select: { id: true } });
        if (clash) throw new HttpError(409, `A stock line "${s.productName}" already exists in that category. Rename or delete it first.`);
        await tx.stockItem.update({ where: { id }, data: { deletedAt: null } });
        return { type, id: String(id), label: s.productName };
      });
    }
    case "supplier": {
      const id = strId(rawId);
      const s = await prisma.supplier.findFirst({ where: { id, deletedAt: { not: null } } });
      if (!s) throw new HttpError(404, "Not found in the Recycle Bin");
      await prisma.supplier.update({ where: { id }, data: { deletedAt: null } });
      return { type, id, label: s.name };
    }
    case "purchase": {
      const id = strId(rawId);
      const p = await prisma.purchase.findFirst({ where: { id, deletedAt: { not: null } }, include: { supplier: { select: { name: true, deletedAt: true } } } });
      if (!p) throw new HttpError(404, "Not found in the Recycle Bin");
      if (p.supplier.deletedAt) throw new HttpError(409, `The supplier ${p.supplier.name} is in the Recycle Bin. Restore the supplier first.`);
      await prisma.$transaction(async (tx) => {
        await tx.purchase.update({ where: { id }, data: { deletedAt: null } });
        // deleting a received purchase took its stock back: it counts again now
        if (p.status === "RECEIVED") {
          const full = await tx.purchase.findUniqueOrThrow({ where: { id }, include: { items: true } });
          await addPurchaseStock(tx, full, { name: "Recycle Bin restore" });
        }
      });
      return { type, id, label: p.invoiceNo ? `Purchase ${p.invoiceNo}` : "Purchase" };
    }
    case "category": {
      const id = intId(rawId);
      return prisma.$transaction(async (tx) => {
        const c = await tx.category.findFirst({ where: { id, deletedAt: { not: null } }, include: { subCategories: { include: { variants: true } } } });
        if (!c) throw new HttpError(404, "Not found in the Recycle Bin");
        const name = cleanName(c.name);
        if (await tx.category.findFirst({ where: { name, deletedAt: null }, select: { id: true } })) throw new HttpError(409, `A category named "${name}" already exists. Rename or delete it first.`);
        await tx.category.update({ where: { id }, data: { deletedAt: null, name } });
        // the sub-categories that went with it (same timestamp) come back too
        for (const s of c.subCategories.filter((x) => x.deletedAt && c.deletedAt && x.deletedAt.getTime() === c.deletedAt.getTime())) {
          const sn = cleanName(s.name);
          const taken = await tx.subCategory.findFirst({ where: { categoryId: id, name: sn, deletedAt: null }, select: { id: true } });
          if (!taken) {
            await tx.subCategory.update({ where: { id: s.id }, data: { deletedAt: null, name: sn } });
            await restoreVariantsTx(tx, s.id, s.variants, s.deletedAt);
          }
        }
        return { type, id: String(id), label: name };
      });
    }
    case "subcategory": {
      const id = intId(rawId);
      const s = await prisma.subCategory.findFirst({ where: { id, deletedAt: { not: null } }, include: { category: true, variants: true } });
      if (!s) throw new HttpError(404, "Not found in the Recycle Bin");
      if (s.category.deletedAt) throw new HttpError(409, `The category "${cleanName(s.category.name)}" is in the Recycle Bin. Restore it first.`);
      const name = cleanName(s.name);
      if (await prisma.subCategory.findFirst({ where: { categoryId: s.categoryId, name, deletedAt: null }, select: { id: true } })) throw new HttpError(409, `A sub-category named "${name}" already exists there. Rename or delete it first.`);
      await prisma.$transaction(async (tx) => {
        await tx.subCategory.update({ where: { id }, data: { deletedAt: null, name } });
        await restoreVariantsTx(tx, id, s.variants, s.deletedAt); // the variants that were deleted with it come back too
      });
      return { type, id: String(id), label: name };
    }
    case "variant": {
      const id = intId(rawId);
      const v = await prisma.variant.findFirst({ where: { id, deletedAt: { not: null } }, include: { subCategory: true } });
      if (!v) throw new HttpError(404, "Not found in the Recycle Bin");
      if (v.subCategory.deletedAt) throw new HttpError(409, `The sub-category "${cleanName(v.subCategory.name)}" is in the Recycle Bin. Restore it first.`);
      const name = cleanName(v.name);
      if (await prisma.variant.findFirst({ where: { subCategoryId: v.subCategoryId, name, deletedAt: null }, select: { id: true } })) throw new HttpError(409, `A variant named "${name}" already exists there. Rename or delete it first.`);
      await prisma.variant.update({ where: { id }, data: { deletedAt: null, name } });
      return { type, id: String(id), label: name };
    }
  }
}

// ------------------------------------------------------------------------------------------------ delete forever
/** Removes one item from the database for good (it must be in the bin). 404 / 409 like restoreItem. */
export async function purgeItem(type: BinType, rawId: string): Promise<void> {
  switch (type) {
    case "customer": {
      const id = intId(rawId);
      const c = await prisma.customer.findFirst({ where: { id, deletedAt: { not: null } }, select: { id: true } });
      if (!c) throw new HttpError(404, "Not found in the Recycle Bin");
      await prisma.$transaction([
        // their bills stay, and must keep showing "Deleted Customer" once the customer row (and so the link) is gone
        prisma.bill.updateMany({ where: { customerId: id }, data: { customerName: DELETED_CUSTOMER, customerMobile: null } }),
        prisma.customer.delete({ where: { id } }), // their prescriptions go with them (database cascade)
      ]);
      return;
    }
    case "bill": {
      const id = intId(rawId);
      if (!(await prisma.bill.findFirst({ where: { id, deletedAt: { not: null } }, select: { id: true } }))) throw new HttpError(404, "Not found in the Recycle Bin");
      await prisma.bill.delete({ where: { id } }); // items and delivery requests go with it
      return;
    }
    case "prescription": {
      const id = intId(rawId);
      if (!(await prisma.prescription.findFirst({ where: { id, deletedAt: { not: null } }, select: { id: true } }))) throw new HttpError(404, "Not found in the Recycle Bin");
      await prisma.prescription.delete({ where: { id } });
      return;
    }
    case "stock": {
      const id = intId(rawId);
      if (!(await prisma.stockItem.findFirst({ where: { id, deletedAt: { not: null } }, select: { id: true } }))) throw new HttpError(404, "Not found in the Recycle Bin");
      await prisma.stockItem.delete({ where: { id } }); // its adjustment log goes with it; bill lines just lose the link
      return;
    }
    case "supplier": {
      const id = strId(rawId);
      if (!(await prisma.supplier.findFirst({ where: { id, deletedAt: { not: null } }, select: { id: true } }))) throw new HttpError(404, "Not found in the Recycle Bin");
      const live = await prisma.purchase.count({ where: { supplierId: id } }); // purchases still in use
      if (live > 0) throw new HttpError(409, `This supplier still has ${live} purchase(s). They must be deleted first.`);
      await prisma.$transaction([prisma.purchase.deleteMany({ where: { supplierId: id } }), prisma.supplier.delete({ where: { id } })]); // only bin purchases are left
      return;
    }
    case "purchase": {
      const id = strId(rawId);
      if (!(await prisma.purchase.findFirst({ where: { id, deletedAt: { not: null } }, select: { id: true } }))) throw new HttpError(404, "Not found in the Recycle Bin");
      await prisma.purchase.delete({ where: { id } });
      return;
    }
    case "category": {
      const id = intId(rawId);
      const c = await prisma.category.findFirst({ where: { id, deletedAt: { not: null } }, select: { id: true } });
      if (!c) throw new HttpError(404, "Not found in the Recycle Bin");
      if (await categoryInUse(id)) throw new HttpError(409, "Past bills, purchases or stock still use this category, so it is kept (hidden) to keep their history.");
      await prisma.category.delete({ where: { id } }); // its sub-categories go with it
      return;
    }
    case "subcategory": {
      const id = intId(rawId);
      if (!(await prisma.subCategory.findFirst({ where: { id, deletedAt: { not: null } }, select: { id: true } }))) throw new HttpError(404, "Not found in the Recycle Bin");
      if (await subCategoryInUse(id)) throw new HttpError(409, "Past bills, purchases or stock still use this sub-category, so it is kept (hidden) to keep their history.");
      await prisma.subCategory.delete({ where: { id } }); // its variants go with it
      return;
    }
    case "variant": {
      const id = intId(rawId);
      if (!(await prisma.variant.findFirst({ where: { id, deletedAt: { not: null } }, select: { id: true } }))) throw new HttpError(404, "Not found in the Recycle Bin");
      if ((await prisma.billItem.count({ where: { variantId: id } })) + (await prisma.stockItem.count({ where: { variantId: id, deletedAt: undefined } })) > 0) {
        throw new HttpError(409, "Past bills or stock still use this variant, so it is kept (hidden) to keep their history.");
      }
      await prisma.variant.delete({ where: { id } });
      return;
    }
  }
}

// A category's history lives on bill / purchase lines (their category is cleared if it is removed): only remove it when nothing uses it.
// Bill lines of bills that are themselves in the bin still count: restoring such a bill must find its category.
const categoryInUse = async (id: number) =>
  (await prisma.billItem.count({ where: { categoryId: id } })) + (await prisma.purchaseItem.count({ where: { categoryId: id } })) + (await prisma.stockItem.count({ where: { categoryId: id, deletedAt: undefined } })) > 0;
const subCategoryInUse = async (id: number) =>
  (await prisma.billItem.count({ where: { subCategoryId: id } })) + (await prisma.purchaseItem.count({ where: { subCategoryId: id } })) + (await prisma.stockItem.count({ where: { subCategoryId: id, deletedAt: undefined } })) > 0;

// ------------------------------------------------------------------------------------------------ bulk
export interface BulkResult {
  done: number;
  skipped: { type: BinType; label: string; reason: string }[];
}

/** Every item currently in the bin (as BinItems, newest first). */
async function allItems(olderThan?: Date): Promise<BinItem[]> {
  const { groups } = await listBin(olderThan ? { to: olderThan } : {});
  return BIN_TYPES.flatMap((t) => groups[t]);
}

// Parents first on restore, children first on removal, so dependencies line up.
const RESTORE_ORDER: BinType[] = ["category", "subcategory", "variant", "supplier", "customer", "stock", "purchase", "prescription", "bill"];
const PURGE_ORDER: BinType[] = ["bill", "prescription", "purchase", "stock", "supplier", "customer", "variant", "subcategory", "category"];

export async function restoreAll(): Promise<BulkResult> {
  const items = await allItems();
  const res: BulkResult = { done: 0, skipped: [] };
  for (const t of RESTORE_ORDER) {
    for (const it of items.filter((i) => i.type === t)) {
      try {
        await restoreItem(t, it.id);
        res.done++;
      } catch (e) {
        res.skipped.push({ type: t, label: it.label, reason: e instanceof HttpError ? e.message : "Could not be restored" });
      }
    }
  }
  return res;
}

/** Removes everything in the bin (Empty Bin), or only what has been in it longer than `olderThan` (the daily purge). */
export async function purgeAll(olderThan?: Date): Promise<BulkResult & { byType: Record<BinType, number> }> {
  const items = await allItems(olderThan);
  const res = { done: 0, skipped: [] as BulkResult["skipped"], byType: Object.fromEntries(BIN_TYPES.map((t) => [t, 0])) as Record<BinType, number> };
  for (const t of PURGE_ORDER) {
    for (const it of items.filter((i) => i.type === t)) {
      try {
        await purgeItem(t, it.id);
        res.done++;
        res.byType[t]++;
      } catch (e) {
        res.skipped.push({ type: t, label: it.label, reason: e instanceof HttpError ? e.message : "Could not be removed" });
      }
    }
  }
  return res;
}

/** The daily job: everything that has been in the bin for more than 30 days is removed for good. */
export const purgeExpired = (now = new Date()) => purgeAll(new Date(now.getTime() - RETENTION_DAYS * 86_400_000));
