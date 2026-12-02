import { toCsv } from "@/lib/csv";
import { billAmounts } from "@/lib/discount";
import { gstBreakdown } from "@/lib/gst";
import { effectiveCost } from "@/lib/gstCost";
import { CHANNELS, CHANNEL_LABELS, type SalesReport } from "@/lib/salesReport";
import type { Bill, Customer, Prescription, StockItem } from "@/lib/types";

// CSV exports: every list / report page builds its rows here and hands them to downloadCsv().
// Pure functions (no network), so they are easy to test. Amounts are plain numbers, dates are YYYY-MM-DD.

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const pad = (n: number) => String(n).padStart(2, "0");

/** YYYY-MM-DD in the viewer's time zone (an empty cell for a missing date). */
export function csvDate(v: string | Date | null | undefined): string {
  if (!v) return "";
  const d = typeof v === "string" ? new Date(v) : v;
  if (isNaN(d.getTime())) return typeof v === "string" ? v.slice(0, 10) : "";
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** YYYY-MM-DD HH:MM */
export function csvDateTime(v: string | Date | null | undefined): string {
  if (!v) return "";
  const d = typeof v === "string" ? new Date(v) : v;
  return isNaN(d.getTime()) ? "" : `${csvDate(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** `customers-2026-12-01.csv`: the section name and today's date. */
export const csvFilename = (section: string, today = new Date()) => `${section}-${csvDate(today)}.csv`;

/** Download a CSV in the browser (a Blob and a temporary link: no server round trip). */
export function downloadCsv<T extends Record<string, unknown>>(section: string, rows: T[], columns: (keyof T & string)[]) {
  const url = URL.createObjectURL(new Blob([toCsv(rows, columns)], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = csvFilename(section);
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

// ---------------------------------------------------------------- customers
export const CUSTOMER_COLUMNS = ["Name", "Mobile", "Email", "City", "Created Date", "Total Bills", "Total Spent"] as const;
/** The app does not store a customer's email or city, so those two columns are always empty. */
export function customerRows(list: (Customer & { billCount?: number; totalSpent?: number })[]) {
  return list.map((c) => ({ Name: c.name, Mobile: c.mobile, Email: "", City: "", "Created Date": csvDate(c.createdAt), "Total Bills": c.billCount ?? 0, "Total Spent": c.totalSpent ?? 0 }));
}

// ---------------------------------------------------------------- prescriptions
export const PRESCRIPTION_COLUMNS = ["Customer Name", "Mobile", "Date", "OD SPH", "OD CYL", "OD AXIS", "OD ADD", "OS SPH", "OS CYL", "OS AXIS", "OS ADD", "PD Far", "PD Near", "Doctor Name", "Notes"] as const;
export function prescriptionRows(list: Prescription[]) {
  return list.map((p) => ({
    "Customer Name": p.name,
    Mobile: p.mobile ?? "",
    Date: csvDate(p.date),
    "OD SPH": p.odSph ?? "",
    "OD CYL": p.odCyl ?? "",
    "OD AXIS": p.odAxis ?? "",
    "OD ADD": p.odAdd ?? p.add ?? "",
    "OS SPH": p.osSph ?? "",
    "OS CYL": p.osCyl ?? "",
    "OS AXIS": p.osAxis ?? "",
    "OS ADD": p.osAdd ?? p.add ?? "",
    "PD Far": p.pdFar ?? p.pd ?? "",
    "PD Near": p.pdNear ?? "",
    "Doctor Name": p.doctorName ?? "",
    Notes: p.remarks ?? "",
  }));
}

// ---------------------------------------------------------------- bills
export const BILL_COLUMNS = ["Bill No", "Date", "Customer Name", "Mobile", "Items", "Subtotal", "Discount", "GST", "Total", "Cash", "UPI", "Card", "Due", "Payment Status", "Walk-in"] as const;
/** Subtotal = before any discount; Discount = item + bill discounts; GST = the GST included in the total; Total = what the customer pays. */
export function billRows(list: Bill[]) {
  return list.map((b) => {
    const items = b.items ?? [];
    const a = billAmounts({ total: b.total, discountAmount: b.discountAmount, items });
    const quotation = b.type === "QUOTATION";
    return {
      "Bill No": b.billNo,
      Date: csvDateTime(b.date),
      "Customer Name": b.customerName ?? "",
      Mobile: b.customerMobile ?? "",
      Items: items.map((it) => `${it.description || it.categoryName || "Item"} x${it.quantity}${it.parentItemId != null ? " (offer)" : ""}`).join("; "),
      Subtotal: a.gross,
      Discount: a.savings,
      GST: r2(gstBreakdown(items.map((it) => ({ total: it.total, gstRate: it.gstRate })), b.total).totalGst),
      Total: b.total,
      Cash: b.cashAmount ?? 0,
      UPI: b.upiAmount ?? 0,
      Card: b.cardAmount ?? 0,
      Due: b.amountDue,
      "Payment Status": quotation ? "Quotation" : b.paymentStatus,
      "Walk-in": b.isWalkin ? "Yes" : "No",
    };
  });
}

// ---------------------------------------------------------------- daily sales
export const DAILY_COLUMNS = ["Date", "Total Bills", "Total Sales", "Cash", "UPI", "Online UPI", "Card", "Due Collected", "New Dues", "Net Revenue"] as const;
export interface DailyForCsv {
  date: string;
  totalBills: number;
  totalRevenue: number;
  cashTotal: number;
  upiTotal: number;
  onlineUpiTotal?: number;
  cardTotal: number;
  creditGiven: number;
  dueCollected?: number;
  receivedTotal?: number;
}
/**
 * One row for the chosen day. Cash / UPI / Card are the money received that day (dues collected on older bills included),
 * Due Collected is the part of it that paid older bills, New Dues is what is unpaid on the day's bills, and
 * Net Revenue is all the money received that day (every payment mode).
 */
export function dailyRows(d: DailyForCsv) {
  return [{ Date: d.date, "Total Bills": d.totalBills, "Total Sales": d.totalRevenue, Cash: d.cashTotal, UPI: d.upiTotal, "Online UPI": d.onlineUpiTotal ?? 0, Card: d.cardTotal, "Due Collected": d.dueCollected ?? 0, "New Dues": d.creditGiven, "Net Revenue": d.receivedTotal ?? r2(d.cashTotal + d.upiTotal + (d.onlineUpiTotal ?? 0) + d.cardTotal) }];
}

// ---------------------------------------------------------------- outstanding dues
export const OUTSTANDING_COLUMNS = ["Customer Name", "Mobile", "Bill No", "Bill Date", "Total Amount", "Amount Paid", "Due Amount", "Days Overdue"] as const;
export interface OutstandingForCsv {
  billNo: string;
  date: string;
  customerName: string | null;
  customerPhone: string | null;
  totalAmount: number;
  paidAmount: number;
  dueAmount: number;
  daysOverdue: number;
}
export function outstandingRows(list: OutstandingForCsv[]) {
  return list.map((r) => ({ "Customer Name": r.customerName ?? "", Mobile: r.customerPhone ?? "", "Bill No": r.billNo, "Bill Date": csvDate(r.date), "Total Amount": r.totalAmount, "Amount Paid": r.paidAmount, "Due Amount": r.dueAmount, "Days Overdue": r.daysOverdue }));
}

// ---------------------------------------------------------------- profit by product
export const PROFIT_COLUMNS = ["Product Name", "Category", "Quantity Sold", "Sale Price", "Cost Price", "Profit per Unit", "Total Profit"] as const;
/**
 * Profit per product over a set of bills (the same rules as the bill profit shown elsewhere: item and bill discounts taken
 * off, GST taken out, cost price from the item). Lines are grouped by product name + category. Sale Price and Cost Price are
 * per-unit averages; an item with no cost price counts as cost 0 (so its profit is overstated, as in the reports).
 */
export function profitRows(bills: Bill[]) {
  const groups = new Map<string, { name: string; category: string; qty: number; revenue: number; cost: number }>();
  for (const b of bills) {
    if (b.type === "QUOTATION") continue;
    const items = b.items ?? [];
    const itemsTotal = items.reduce((s, i) => s + i.total, 0);
    const ratio = itemsTotal > 0 ? b.total / itemsTotal : 1; // spreads the bill-level discount over the lines
    for (const it of items) {
      const name = (it.description || it.categoryName || "Item").trim();
      const category = it.categoryName ?? "";
      const key = `${name.toLowerCase()}|${category.toLowerCase()}`;
      const rate = it.gstRate ?? 0;
      const revenue = (it.total * ratio) / (1 + rate / 100); // without GST
      const g = groups.get(key) ?? { name, category, qty: 0, revenue: 0, cost: 0 };
      g.qty += it.quantity;
      g.revenue += revenue;
      g.cost += (it.costPrice ?? 0) * it.quantity;
      groups.set(key, g);
    }
  }
  return Array.from(groups.values())
    .map((g) => {
      const sale = g.qty > 0 ? g.revenue / g.qty : 0;
      const cost = g.qty > 0 ? g.cost / g.qty : 0;
      return { "Product Name": g.name, Category: g.category, "Quantity Sold": g.qty, "Sale Price": r2(sale), "Cost Price": r2(cost), "Profit per Unit": r2(sale - cost), "Total Profit": r2(g.revenue - g.cost) };
    })
    .sort((a, b) => b["Total Profit"] - a["Total Profit"]);
}

// ---------------------------------------------------------------- stock
export const STOCK_COLUMNS = ["Product Name", "Category", "Subcategory", "SKU/Barcode", "Current Stock", "Minimum Stock", "Cost Price", "Selling Price", "Last Updated"] as const;
/** The app has no SKU / barcode or selling price for stock lines, so those columns are empty. Last Updated = the latest manual correction, else when the line was added. */
export function stockRows(list: StockItem[]) {
  return list.map((s) => ({
    "Product Name": s.productName,
    Category: s.category?.name ?? "",
    Subcategory: s.subCategory?.name ?? "",
    "SKU/Barcode": "",
    "Current Stock": s.currentStock,
    "Minimum Stock": s.lowStockAlert,
    "Cost Price": s.costPrice === undefined ? "" : effectiveCost({ costPrice: s.costPrice, costPriceIncludesGst: s.costPriceIncludesGst, costGstRate: s.costGstRate }), // always the GST-exclusive cost
    "Selling Price": "",
    "Last Updated": csvDateTime(s.adjustments?.[0]?.createdAt ?? s.createdAt),
  }));
}

// ---------------------------------------------------------------- sales report
export const SALES_COLUMNS = ["Bill No", "Date", "Customer", "Total", "Paid", "Balance", "Payment Methods"] as const;
type SalesCsvRow = Record<(typeof SALES_COLUMNS)[number], string | number>;
/** One row per bill, a TOTAL row, then one row per payment method with the money received (in the Paid column). */
export function salesRows(report: SalesReport): SalesCsvRow[] {
  const rows: SalesCsvRow[] = report.rows.map((r) => ({
    "Bill No": r.billNo, Date: csvDate(r.date), Customer: r.customerName ?? "Walk-in", Total: r.total, Paid: r.paid, Balance: r.balance, "Payment Methods": r.methods,
  }));
  const s = report.summary;
  const blank = { Date: "", Customer: "", Total: "", Balance: "", "Payment Methods": "" };
  rows.push({ ...blank, "Bill No": "TOTAL", Date: `${s.bills} bills`, Total: s.total, Paid: s.collected, Balance: s.outstanding });
  for (const c of CHANNELS) rows.push({ ...blank, "Bill No": `Received by ${CHANNEL_LABELS[c]}`, Paid: s.byChannel[c] });
  return rows;
}
