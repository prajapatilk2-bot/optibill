import { prisma } from "@/lib/db";
import { HttpError, handle, ok } from "@/lib/http";
import { requirePermission } from "@/lib/session";
import { rateLimit } from "@/lib/rateLimit";
import { MAX_IMPORT_ROWS, SAMPLE_PREFIX, readImportSheet } from "@/lib/stockImport";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

const MAX_BYTES = 4 * 1024 * 1024; // (a serverless host refuses bigger request bodies anyway)
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** A number cell: blank = not given (undefined); otherwise a number 0 or more (a "1,200" or "₹1200" typed as text is read too). */
function num(v: unknown, label: string, whole: boolean): number | undefined {
  if (v === undefined || v === null || (typeof v === "string" && v.trim() === "")) return undefined;
  const n = typeof v === "number" ? v : Number(String(v).replace(/[₹,\s]/g, ""));
  if (!Number.isFinite(n)) throw new Error(`${label} must be a number`);
  if (n < 0) throw new Error(`${label} cannot be negative`);
  if (n > 100_000_000) throw new Error(`${label} is too large`);
  if (whole && !Number.isInteger(n)) throw new Error(`${label} must be a whole number`);
  return whole ? n : Math.round(n * 100) / 100;
}

// POST /api/stock/bulk-upload (multipart/form-data, field "file": .xlsx / .xls / .csv, the layout of GET /api/stock/template)
// Per row: no Name -> skipped. Category / Subcategory / Variant are found by name (any letter case) and must exist. A stock line with the
// same name in the same place is UPDATED (quantity added; cost / selling price replaced when given), else a new line is CREATED.
// Reply: { created, updated, skipped, errors: [{ row, reason }] }. A bad row never stops the others.
export const POST = handle(async (req: Request) => {
  const user = await requirePermission("edit_stock");
  rateLimit(req, "stock-upload", 10, 10 * 60_000, user.id);
  let file: FormDataEntryValue | null = null;
  try {
    file = (await req.formData()).get("file");
  } catch {
    throw new HttpError(400, "Send the sheet as multipart/form-data in a field named \"file\"");
  }
  if (!file || typeof file === "string") throw new HttpError(400, "Choose an Excel (.xlsx, .xls) or .csv file");
  if (!/\.(xlsx|xls|csv)$/i.test(file.name)) throw new HttpError(400, "The file must be .xlsx, .xls or .csv");
  if (file.size > MAX_BYTES) throw new HttpError(400, "That file is too big (4 MB at most)");
  let rows;
  try {
    rows = readImportSheet(Buffer.from(await file.arrayBuffer()));
  } catch {
    throw new HttpError(400, "That file could not be read. Use the template from \"Download Template\".");
  }
  // rows that carry something at all (an entirely blank row is just the end of the sheet)
  const used = rows.filter((r) => r.name || r.category || r.subcategory || r.variant || (r.quantity !== "" && r.quantity != null));
  if (used.length > MAX_IMPORT_ROWS) throw new HttpError(400, `At most ${MAX_IMPORT_ROWS} rows per upload (this sheet has ${used.length}). Split it into smaller files.`);

  const errors: { row: number; reason: string }[] = [];
  let created = 0;
  let updated = 0;
  let skipped = 0;

  await prisma.$transaction(
    async (tx) => {
      await tx.$queryRaw`SELECT 1 AS locked FROM (SELECT pg_advisory_xact_lock(481517)) AS l`; // same lock as adding a stock line by hand
      const cats = await tx.category.findMany({ where: { deletedAt: null }, include: { subCategories: { where: { deletedAt: null }, include: { variants: { where: { deletedAt: null } } } } } });
      for (const r of used) {
        if (!r.name || SAMPLE_PREFIX.test(r.name)) {
          skipped++; // no name (or the template's own example / note row)
          continue;
        }
        try {
          if (r.name.length > 80) throw new Error("Name is too long (80 characters at most)");
          if (!r.category) throw new Error("Category is required");
          const cat = cats.find((c) => same(c.name, r.category));
          if (!cat) throw new Error(`Category "${r.category}" was not found`);
          let sub = null as (typeof cat.subCategories)[number] | null;
          if (r.subcategory) {
            sub = cat.subCategories.find((s) => same(s.name, r.subcategory)) ?? null;
            if (!sub) throw new Error(`Subcategory "${r.subcategory}" was not found under ${cat.name}`);
          }
          let variantId: number | null = null;
          if (r.variant) {
            if (!sub) throw new Error("A variant needs its subcategory");
            const v = sub.variants.find((x) => same(x.name, r.variant));
            if (!v) throw new Error(`Variant "${r.variant}" was not found under ${sub.name}`);
            variantId = v.id;
          }
          const quantity = num(r.quantity, "Quantity", true);
          if (quantity === undefined) throw new Error("Quantity is required (use 0 for none)");
          const cost = num(r.cost, "Cost price", false);
          const selling = num(r.selling, "Selling price", false);
          const low = num(r.low, "Low stock alert", true);

          const where = { categoryId: cat.id, subCategoryId: sub?.id ?? null, variantId, productName: { equals: r.name, mode: "insensitive" as const } };
          const existing = await tx.stockItem.findFirst({ where });
          if (existing) {
            const next = existing.currentStock + quantity;
            await tx.stockItem.update({
              where: { id: existing.id },
              data: { currentStock: next, ...(cost !== undefined ? { costPrice: cost, costPriceIncludesGst: false, costGstRate: null } : {}), ...(selling !== undefined ? { sellingPrice: selling } : {}), ...(low !== undefined ? { lowStockAlert: low } : {}) },
            });
            if (quantity > 0) await tx.stockAdjustment.create({ data: { stockItemId: existing.id, previousStock: existing.currentStock, newStock: next, reason: "Restock", userName: `${user.name} (Excel import)` } });
            updated++;
          } else {
            await tx.stockItem.create({ data: { categoryId: cat.id, subCategoryId: sub?.id ?? null, variantId, productName: r.name, currentStock: quantity, lowStockAlert: low ?? 5, costPrice: cost ?? 0, sellingPrice: selling ?? null } });
            created++;
          }
        } catch (e) {
          errors.push({ row: r.row, reason: (e as Error).message });
        }
      }
    },
    { timeout: 55_000, maxWait: 10_000 },
  );
  return ok({ created, updated, skipped, errors });
});
