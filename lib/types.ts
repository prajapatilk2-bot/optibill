export const PAYMENT_MODES = ["Cash", "UPI", "Card", "Other"] as const;
export type PaymentMode = (typeof PAYMENT_MODES)[number];

export interface Variant {
  id: number;
  name: string;
  subCategoryId: number;
}

export interface SubCategory {
  id: number;
  name: string;
  categoryId: number;
  variants?: Variant[];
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
  variantId?: number | null;
  productName: string;
  currentStock: number;
  lowStockAlert: number;
  costPrice?: number; // per unit as entered (Super Admin / Manager only); see costPriceIncludesGst
  costPriceIncludesGst?: boolean; // the entered price includes GST
  costGstRate?: number | null; // the GST % taken out of it for the effective (GST-exclusive) cost
  sellingPrice?: number | null; // filled in on a bill line when the product is picked
  category?: { name: string };
  subCategory?: { name: string } | null;
  variant?: { name: string } | null;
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
  sameNumber?: number; // how many OTHER customers share this mobile number (family / friends)
}

export interface BillItem {
  id: number;
  categoryId: number | null;
  categoryName: string | null;
  subCategoryId: number | null;
  subCategoryName: string | null;
  variantId?: number | null;
  variantName?: string | null;
  description: string;
  price: number;
  quantity: number;
  itemDiscount: number; // rupees off this line
  itemDiscountType: string; // PERCENT | AMOUNT (how it was entered)
  gstRate: number | null; // GST % included in the price (null = no GST)
  costPrice?: number; // what the shop paid per unit; only sent to Super Admin
  total: number; // after the item discount
  stockItemId?: number | null; // the stock line (product) picked on the bill
  parentItemId?: number | null; // set on an offer / free item: the main line it is printed under
  hidePrice?: boolean; // print no price for this line
  listPrice?: number | null; // what a free line is worth (printed next to "Free")
}

export interface BillReturnRow {
  id: number;
  returnNo: string;
  type: "REFUND" | "RETURN" | "EXCHANGE";
  date: string;
  reason: string | null;
  creditAmount: number;
  newItemsAmount: number;
  refundAmount: number;
  extraAmount: number;
  refundCash: number;
  refundUpi: number;
  refundCard: number;
  refundOther: number;
  dueAfter: number;
  createdByName: string | null;
  items: { id: number; direction: "IN" | "OUT"; description: string; quantity: number; value: number; disposition: "INVENTORY" | "SCRAP" | null }[];
}

export interface Bill {
  id: number;
  billNo: string;
  date: string;
  customerId: number | null;
  customerName: string | null;
  customerMobile: string | null;
  customerDeleted?: boolean; // the linked customer was deleted: customerName reads "Deleted Customer"
  sameNumber?: boolean; // other customers share this bill's mobile number (bill list only)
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
  /** Home delivery asked for by the customer on the tracking page */
  deliveryRequested?: boolean;
  deliveryAddress?: string | null;
  deliveryPaymentMethod?: "COD" | "UPI" | null;
  deliveryStatus?: "REQUESTED" | "CONFIRMED" | "OUT" | "DELIVERED" | null;
  deliveryCharge?: number | null;
  deliveryDistanceKm?: number | null;
  deliveryRequestedAt?: string | null;
  /** Balance paid from the tracking page: UPI claim / cash at the shop / cash on delivery (the shop confirms) */
  balancePaymentMethod?: "UPI" | "COD" | "STORE" | null;
  balancePaymentStatus?: "PENDING" | "CONFIRMED" | "REJECTED" | null;
  balancePaymentAmount?: number | null;
  balancePaidWithDelivery?: boolean;
  balancePaymentAt?: string | null;
  /** BILL (default) or QUOTATION (an estimate: no payments, no stock) */
  type?: string;
  quotationValidDays?: number | null;
  quotationStatus?: string | null; // OPEN | CONVERTED | EXPIRED
  convertedToBillId?: number | null;
  createdAt?: string;
  /** for a bill made from a quotation: where it came from */
  convertedFrom?: { id: number; billNo: string } | null;
  /** Admin-only: which staff member created this bill */
  createdBy?: { name: string; username: string } | null;
  membershipSold?: { planName: string; endsAt: string } | null; // a membership sold on this bill
  returnCredit?: number; // value credited back after the sale (returns / refunds), minus exchange goods given
  refundedAmount?: number; // money paid back
  returns?: BillReturnRow[];
  membershipUses?: { discountAmount: number; membership: { planName: string } }[]; // memberships whose benefits this bill used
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
  printerWidth?: string | null; // "58mm" for a narrow thermal roll (a setting to add later: until it exists the 58mm button is simply not shown)
  shopLat?: number | null; // the shop's position (Settings → Shop), for the GPS delivery distance
  shopLng?: number | null;
  gstNumber: string | null;
  logo: string | null; // base64 data URL
  favicon: string | null; // base64 data URL (browser tab icon)
  shopAppIconVersion?: number | null; // set when the shop uploaded an app icon (served by /api/favicon?v=<this>)
  upiId: string | null;
  upiName: string | null;
  upiQrEnabled: boolean; // "Show UPI on bills"
  upiId2: string | null; // second UPI slot (optional)
  upiName2: string | null;
  upiQrPrimary?: 1 | 2; // which UPI the bill form QR shows first
  bankAlertNumbers?: string | null; // bank WhatsApp numbers whose credit alerts auto-confirm payment requests (owner only)
  gstEnabled: boolean;
  gstSlabs: import("@/lib/gst").GstSlab[];
  defaultGstRate: number | null;
  deliveryEnabled: boolean;
  deliveryChargeType: "fixed" | "per_km" | "tiered";
  deliveryChargeTiers?: import("@/lib/delivery").DeliveryTier[] | null;
  deliveryFixedCharge: number | null;
  deliveryPerKm: number;
  deliveryMinOrder: number | null;
  deliveryNote: string | null;
  staffDashboardHide?: string[] | null; // section keys hidden from non-owner staff; null/empty = show all (owner only)
}

export interface UserRow {
  id: number;
  name: string;
  username: string;
  email: string | null;
  role: import("@/lib/roles").Role;
  isActive: boolean;
  createdAt: string;
  /** per-user permission overrides (null = the role's defaults); see lib/permissions.ts */
  permissions?: Partial<import("@/lib/permissions").PermissionMap> | null;
}
