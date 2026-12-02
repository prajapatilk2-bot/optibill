import { prisma } from "@/lib/db";
import { activeStock } from "@/lib/categoryDelete";
import { toCsv } from "@/lib/csv";
import { toDateStr } from "@/lib/dates";
import { gstBreakdown } from "@/lib/gst";

// Real-time exports straight from the database (nothing is pre-generated). Each returns the CSV text.

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export async function billsCsv(): Promise<string> {
  const bills = await prisma.bill.findMany({
    where: { type: "BILL" },
    orderBy: { date: "desc" },
    select: {
      billNo: true, date: true, customerName: true, customerMobile: true, total: true, amountPaid: true, amountDue: true, paymentStatus: true,
      items: { orderBy: { id: "asc" }, select: { description: true, quantity: true, total: true, gstRate: true, parentItemId: true } },
    },
  });
  const rows = bills.map((b) => ({
    "Bill No": b.billNo,
    Date: toDateStr(b.date),
    "Customer Name": b.customerName ?? "",
    "Customer Phone": b.customerMobile ?? "",
    "Items": b.items.map((i) => `${i.description} x${i.quantity}${i.parentItemId != null ? " (offer)" : ""}`).join(", "),
    Total: b.total,
    GST: gstBreakdown(b.items, b.total).totalGst, // tax included in the total (prices are GST-inclusive)
    Paid: b.amountPaid,
    Balance: b.amountDue,
    Status: b.paymentStatus,
  }));
  return toCsv(rows, ["Bill No", "Date", "Customer Name", "Customer Phone", "Items", "Total", "GST", "Paid", "Balance", "Status"]);
}

export async function customersCsv(): Promise<string> {
  const [customers, stats] = await Promise.all([
    prisma.customer.findMany({ where: { deletedAt: null }, orderBy: { name: "asc" }, select: { id: true, name: true, mobile: true, address: true } }),
    prisma.bill.groupBy({ by: ["customerId"], where: { type: "BILL", customerId: { not: null } }, _count: { _all: true }, _sum: { total: true }, _max: { date: true } }),
  ]);
  const byId = new Map(stats.map((s) => [s.customerId, s]));
  const rows = customers.map((c) => {
    const s = byId.get(c.id);
    return {
      Name: c.name,
      Phone: c.mobile,
      Address: c.address ?? "",
      "Total Bills": s?._count._all ?? 0,
      "Total Amount": r2(s?._sum.total ?? 0),
      "Last Visit Date": s?._max.date ? toDateStr(s._max.date) : "",
    };
  });
  return toCsv(rows, ["Name", "Phone", "Address", "Total Bills", "Total Amount", "Last Visit Date"]);
}

// The inventory is the Stock module: one line per tracked category / sub-category. The app stores no product price (bill
// prices are typed on each bill), so the Price column is left empty for you to fill in.
export async function productsCsv(): Promise<string> {
  const lines = await prisma.stockItem.findMany({
    where: activeStock,
    orderBy: [{ category: { name: "asc" } }, { productName: "asc" }],
    select: { productName: true, currentStock: true, lowStockAlert: true, category: { select: { name: true } }, subCategory: { select: { name: true } } },
  });
  const rows = lines.map((l) => ({
    Name: l.productName,
    Category: l.category.name,
    Subcategory: l.subCategory?.name ?? "",
    Price: "",
    Stock: l.currentStock,
    "Low Stock Alert Level": l.lowStockAlert,
  }));
  return toCsv(rows, ["Name", "Category", "Subcategory", "Price", "Stock", "Low Stock Alert Level"]);
}

export async function suppliersCsv(): Promise<string> {
  const [suppliers, totals] = await Promise.all([
    prisma.supplier.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true, phone: true, gstin: true, city: true } }),
    prisma.purchase.groupBy({ by: ["supplierId"], _sum: { totalAmount: true } }),
  ]);
  const byId = new Map(totals.map((t) => [t.supplierId, t._sum.totalAmount ?? 0]));
  const rows = suppliers.map((s) => ({ Name: s.name, Phone: s.phone ?? "", GSTIN: s.gstin ?? "", City: s.city ?? "", "Total Purchases": r2(byId.get(s.id) ?? 0) }));
  return toCsv(rows, ["Name", "Phone", "GSTIN", "City", "Total Purchases"]);
}

export const EXPORTS = {
  bills: { file: "bills", build: billsCsv },
  customers: { file: "customers", build: customersCsv },
  products: { file: "products-inventory", build: productsCsv },
  suppliers: { file: "suppliers", build: suppliersCsv },
} as const;
export type ExportKind = keyof typeof EXPORTS;

/** Response for a CSV download */
export function csvResponse(csv: string, filename: string): Response {
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}

export const stamp = () => toDateStr();
