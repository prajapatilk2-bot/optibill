// Supplier / purchase shapes and constants shared by the server and the screens.

export const PURCHASE_STATUSES = ["RECEIVED", "PARTIAL", "PENDING"] as const;
export type PurchaseStatus = (typeof PURCHASE_STATUSES)[number];
export const PURCHASE_STATUS_LABELS: Record<PurchaseStatus, string> = { RECEIVED: "Received", PARTIAL: "Partial", PENDING: "Pending" };
export const PURCHASE_STATUS_STYLES: Record<PurchaseStatus, string> = {
  RECEIVED: "bg-green-100 text-green-800",
  PARTIAL: "bg-orange-100 text-orange-800",
  PENDING: "bg-gray-100 text-gray-800",
};

export const UNITS = ["pcs", "pairs", "boxes", "sets", "dozen", "kg", "litre", "metre"] as const;
/** Units that count whole items: only these move the stock numbers (which are whole counts). */
export const COUNT_UNITS: readonly string[] = ["pcs", "pairs", "boxes", "sets"];

export interface SupplierRow {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  gstin: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  bankName: string | null;
  bankAccount: string | null;
  bankIFSC: string | null;
  notes: string | null;
  isActive: boolean;
  createdAt: string;
  purchaseCount?: number;
}

export interface PurchaseItemRow {
  id: string;
  productName: string;
  categoryId: number | null;
  categoryName: string | null;
  subCategoryId: number | null;
  variantId?: number | null;
  /** "Update stock on receive" for this line */
  updateStock?: boolean;
  /** the stock line this receipt added to / created */
  stockItemId?: number | null;
  stockQty?: number | null;
  qty: number;
  unit: string | null;
  costPrice: number;
  gstRate: number;
  gstAmount: number;
  totalAmount: number;
}

export interface PurchaseRow {
  id: string;
  invoiceNo: string | null;
  invoiceDate: string;
  supplierId: string;
  supplier: { id: string; name: string; gstin?: string | null; phone?: string | null; address?: string | null; city?: string | null; state?: string | null };
  items: PurchaseItemRow[];
  subtotal: number;
  totalGst: number;
  totalAmount: number;
  notes: string | null;
  status: string;
  /** "This purchase does not update stock" */
  noStockUpdate?: boolean;
  createdAt: string;
}

export const isPurchaseStatus = (v: unknown): v is PurchaseStatus => typeof v === "string" && (PURCHASE_STATUSES as readonly string[]).includes(v);

/** GSTIN: 15 letters / digits (shown in capitals) */
export const GSTIN_RE = /^[0-9A-Z]{15}$/;

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** One purchase line: GST is added ON TOP of the cost price (cost excludes GST). */
export function purchaseLine(costPrice: number, qty: number, gstRate: number) {
  const base = r2(costPrice * qty);
  const gstAmount = r2((base * gstRate) / 100);
  return { base, gstAmount, totalAmount: r2(base + gstAmount) };
}
