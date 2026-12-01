export const PAYMENT_MODES = ["Cash", "UPI", "Card", "Other"] as const;
export type PaymentMode = (typeof PAYMENT_MODES)[number];

export interface SubCategory {
  id: number;
  name: string;
  categoryId: number;
}

export interface Category {
  id: number;
  name: string;
  createdAt?: string;
  subCategories?: SubCategory[];
}

/** One tracked stock line: for a category, or for one of its sub-categories. */
export interface StockItem {
  id: number;
  categoryId: number;
  subCategoryId: number | null;
  productName: string;
  currentStock: number;
  lowStockAlert: number;
  costPrice?: number; // per unit, without GST (Super Admin / Manager only)
  sellingPrice?: number | null; // filled in on a bill line when the product is picked
  category?: { name: string };
  subCategory?: { name: string } | null;
  createdAt?: string;
  adjustments?: { createdAt: string }[]; // newest manual stock correction
}

export const GENDERS = ["Male", "Female", "Other"] as const;
export type Gender = (typeof GENDERS)[number];

export interface Customer {
  id: number;
  name: string;
  mobile: string;
  dob: string | null;
  gender: string | null;
  address: string | null;
  notes: string | null;
  createdAt: string;
  subStoreId?: number | null;
  subStore?: { name: string } | null;
}

export interface BillItem {
  id: number;
  categoryId: number | null;
  categoryName: string | null;
  subCategoryId: number | null;
  subCategoryName: string | null;
  description: string;
  price: number;
  quantity: number;
  itemDiscount: number; // rupees off this line
  itemDiscountType: string; // PERCENT | AMOUNT (how it was entered)
  gstRate: number | null; // GST % included in the price (null = no GST)
  costPrice?: number; // what the shop paid per unit; only sent to Super Admin
  total: number; // after the item discount
  stockItemId?: number | null; // the stock line (product) picked on the bill
}

export interface Bill {
  id: number;
  billNo: string;
  date: string;
  customerId: number | null;
  customerName: string | null;
  customerMobile: string | null;
  customerDeleted?: boolean; // the linked customer was deleted: customerName reads "Deleted Customer"
  total: number;
  primaryPaymentMode: string | null;
  amountPaid: number;
  amountDue: number;
  cashAmount?: number; // payments summed per mode (Other-mode money is only in amountPaid)
  upiAmount?: number;
  cardAmount?: number;
  dueAmount?: number;
  paymentStatus: string;
  payments: import("@/lib/payments").PaymentEntry[];
  dueDate: string | null;
  discountAmount: number;
  discountPercent: number;
  items?: BillItem[];
  /** Prescription(s) entered together with this bill */
  prescriptions?: PrescriptionLite[];
  trackingToken: string;
  orderStatus: string;
  statusUpdatedAt: string;
  /** Walk-in / items ready now: no automatic WhatsApp messages */
  isWalkin?: boolean;
  subStoreId?: number | null;
  subStore?: ({ name: string } & Partial<SubStoreBranding>) | null;
  deliveryRequests?: DeliveryRequest[];
  /** BILL (default) or QUOTATION (an estimate: no payments, no stock) */
  type?: string;
  quotationValidDays?: number | null;
  quotationStatus?: string | null; // OPEN | CONVERTED | EXPIRED
  convertedToBillId?: number | null;
  createdAt?: string;
  /** for a bill made from a quotation: where it came from */
  convertedFrom?: { id: number; billNo: string } | null;
}

/** A prescription as shown on a bill / the public tracking page (no customer details). */
export interface PrescriptionLite {
  id: number;
  date: string;
  odSph: string | null;
  odCyl: string | null;
  odAxis: string | null;
  osSph: string | null;
  osCyl: string | null;
  osAxis: string | null;
  add: string | null;
  pd: string | null;
  remarks: string | null;
  odAdd?: string | null;
  osAdd?: string | null;
  odVision?: string | null;
  osVision?: string | null;
  pdFar?: string | null;
  pdNear?: string | null;
  lensType?: string | null;
  lensCoating?: string | null;
  frameSize?: string | null;
  doctorName?: string | null;
}

export interface DeliveryRequest {
  id: number;
  billId: number;
  customerName: string;
  address: string;
  distanceKm: number;
  deliveryCharge: number;
  status: "PENDING" | "CONFIRMED" | "CANCELLED";
  requestedAt: string;
}

export interface Prescription {
  id: number;
  customerId: number | null;
  name: string;
  mobile: string | null;
  date: string;
  odSph: string | null;
  odCyl: string | null;
  odAxis: string | null;
  osSph: string | null;
  osCyl: string | null;
  osAxis: string | null;
  add: string | null;
  pd: string | null;
  remarks: string | null; // the notes
  odAdd: string | null;
  osAdd: string | null;
  odVision: string | null;
  osVision: string | null;
  pdFar: string | null;
  pdNear: string | null;
  lensType: string | null;
  lensCoating: string | null;
  frameSize: string | null;
  doctorName: string | null;
  customer?: { id: number; name: string; mobile: string; dob: string | null; gender: string | null } | null;
  linkedBillId?: number | null;
  linkedBill?: { id: number; billNo: string; date: string; total: number } | null;
  subStoreId?: number | null;
  subStore?: { name: string } | null;
}

export interface Expense {
  id: number;
  name: string;
  amount: number;
  date: string;
  note: string | null;
}

/** Shop profile + delivery options (the single ShopSettings row). */
export interface ShopInfo {
  shopName: string;
  tagline: string | null;
  phone: string | null;
  address: string | null;
  email?: string | null;
  gstNumber: string | null;
  logo: string | null; // base64 data URL
  favicon: string | null; // base64 data URL (browser tab icon)
  upiId: string | null;
  upiName: string | null;
  upiQrEnabled: boolean; // "Show UPI on bills"
  upiId2: string | null; // second UPI slot (optional)
  upiName2: string | null;
  upiQr1: string | null; // the shop's own QR image for slot 1 (data URL)
  upiQr2: string | null;
  upiQrPrimary?: 1 | 2; // which QR image the bill form shows first
  upiQr1Label?: string | null;
  upiQr2Label?: string | null;
  gstEnabled: boolean;
  gstSlabs: import("@/lib/gst").GstSlab[];
  defaultGstRate: number | null;
  deliveryEnabled: boolean;
  deliveryPerKm: number;
  deliveryMinOrder: number | null;
  deliveryNote: string | null;
}

/** What a branch overrides on its own bills, receipts and tracking pages. */
export interface SubStoreBranding {
  name: string;
  tagline: string | null;
  phone: string | null;
  address: string | null;
  email: string | null;
  gstNumber: string | null;
  logoBase64: string | null;
}

export interface SubStore extends SubStoreBranding {
  id: number;
  faviconBase64: string | null;
}

export interface UserRow {
  id: number;
  name: string;
  username: string;
  email: string | null;
  role: import("@/lib/roles").Role;
  subStoreId: number | null;
  subStore: { name: string } | null;
  isActive: boolean;
  createdAt: string;
}
