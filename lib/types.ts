export const PAYMENT_MODES = ["Cash", "UPI", "Card", "Other"] as const;
export type PaymentMode = (typeof PAYMENT_MODES)[number];

export interface Category {
  id: number;
  name: string;
  createdAt?: string;
  stockEnabled: boolean;
  currentStock: number;
  lowStockAlert: number;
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
  description: string;
  price: number;
  quantity: number;
  itemDiscount: number; // rupees off this line
  itemDiscountType: string; // PERCENT | AMOUNT (how it was entered)
  total: number; // after the item discount
}

export interface Bill {
  id: number;
  billNo: string;
  date: string;
  customerId: number | null;
  customerName: string | null;
  customerMobile: string | null;
  total: number;
  primaryPaymentMode: string | null;
  amountPaid: number;
  amountDue: number;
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
  subStoreId?: number | null;
  subStore?: { name: string } | null;
  deliveryRequests?: DeliveryRequest[];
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
  remarks: string | null;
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
  logo: string | null; // base64 data URL
  deliveryEnabled: boolean;
  deliveryPerKm: number;
  deliveryMinOrder: number | null;
  deliveryNote: string | null;
}

export interface SubStore {
  id: number;
  name: string;
  address: string | null;
  phone: string | null;
}

export interface UserRow {
  id: number;
  name: string;
  username: string;
  role: import("@/lib/roles").Role;
  subStoreId: number | null;
  subStore: { name: string } | null;
  isActive: boolean;
  createdAt: string;
}
