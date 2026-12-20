import { z } from "zod";
import { HttpError, readJson } from "@/lib/http";
import { ISSUE_TYPES } from "@/lib/issueTypes";

// Request-body schemas (Zod). Every POST / PUT / PATCH route checks its body here BEFORE doing anything with it:
//  - the shape and the types of every field, with a maximum length on every string and sensible bounds on every number
//  - no unknown fields (strict objects): a body carrying anything the route does not know is refused
// The route's own parsers still do the business checks (does that category exist, GST slabs, optical ranges…): this is the first gate.
// The body that was sent is passed on unchanged (schemas validate, they don't rewrite), so numbers typed as text in a form keep working.

// ---------------------------------------------------------------- limits
export const LIMITS = { name: 100, phone: 15, address: 500, description: 1000, notes: 2000, email: 120, short: 60 } as const;
export const MAX_AMOUNT = 10_000_000;
export const MAX_QTY = 100_000;

// ---------------------------------------------------------------- primitives
const str = (max: number) => z.string().max(max, `must be at most ${max} characters`);
/** a string that may be missing, null or empty */
const optStr = (max: number) => str(max).nullish();
const bool = z.boolean();
const toNumber = (v: unknown): number => (typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN);
/** A number, or a number typed as text ("12.50"), between min and max. `blank` allows "" / null / missing (means "not given"). */
const numeric = (min: number, max: number, o: { int?: boolean; blank?: boolean } = {}) =>
  z.unknown().superRefine((v, ctx) => {
    if (o.blank && (v === undefined || v === null || v === "")) return;
    const n = toNumber(v);
    if (!Number.isFinite(n)) return void ctx.addIssue({ code: "custom", message: "must be a number" });
    if (o.int && !Number.isInteger(n)) return void ctx.addIssue({ code: "custom", message: "must be a whole number" });
    if (n < min || n > max) ctx.addIssue({ code: "custom", message: `must be between ${min} and ${max}` });
  });
const amount = (o: { blank?: boolean } = {}) => numeric(0, MAX_AMOUNT, o);
const qty = () => numeric(0, MAX_QTY, { int: true });
const id = (o: { blank?: boolean } = {}) => numeric(1, 2_000_000_000, { int: true, ...o });
const dateStr = () => z.string().regex(/^\d{4}-\d{2}-\d{2}/, "must be a date (YYYY-MM-DD)").max(40);
/** a phone number as typed: spaces, dashes and brackets are allowed; once stripped it must be 10 digits, or + and 8–15 digits */
export const phone = () =>
  z
    .string()
    .max(25, "is too long")
    .refine((v) => {
      const s = v.replace(/[\s\-()]/g, "");
      return s === "" || /^\d{10}$/.test(s) || /^\+\d{8,15}$/.test(s);
    }, "must be a 10-digit number (or + and the country code)");
const strict = z.strictObject;

// ---------------------------------------------------------------- auth
export const loginSchema = strict({ username: str(120).min(1), password: str(200).min(1) });
export const changePasswordSchema = strict({ currentPassword: optStr(200), password: str(100), confirm: str(100), otp: optStr(10) });
export const verifyPasswordSchema = strict({ password: optStr(200) });
export const forgotPasswordSchema = strict({ email: str(200) });
export const resetPasswordSchema = strict({ token: str(100), password: str(100), confirm: str(100) });
export const ownerResetSchema = strict({ licenseKey: str(100) });

// ---------------------------------------------------------------- users
const permissionsMap = z.record(z.string().max(40), z.boolean()).nullable();
export const userCreateSchema = strict({ name: str(LIMITS.name), username: str(30), password: str(100), role: str(20), email: optStr(LIMITS.email), isActive: bool.optional(), permissions: permissionsMap.optional() });
export const userUpdateSchema = strict({ name: str(LIMITS.name).optional(), password: optStr(100), role: str(20).optional(), email: optStr(LIMITS.email), isActive: bool.optional(), permissions: permissionsMap.optional() });

// ---------------------------------------------------------------- customers / prescriptions
const customerFields = {
  name: str(LIMITS.name),
  mobile: phone(),
  dob: optStr(10),
  gender: optStr(10),
  address: optStr(LIMITS.address),
  notes: optStr(LIMITS.notes),
};
export const customerSchema = strict(customerFields);
const rxValue = optStr(30);
export const prescriptionSchema = strict({
  customerId: id({ blank: true }).optional(), name: optStr(LIMITS.name), mobile: phone().nullish(), date: optStr(10), examDate: optStr(10),
  odSph: rxValue, odCyl: rxValue, odAxis: rxValue, odAdd: rxValue, odVision: rxValue, osSph: rxValue, osCyl: rxValue, osAxis: rxValue, osAdd: rxValue, osVision: rxValue,
  pdFar: rxValue, pdNear: rxValue, pd: rxValue, add: rxValue, lensType: optStr(40), lensCoating: optStr(40), frameSize: optStr(40), doctorName: optStr(LIMITS.name),
  notes: optStr(LIMITS.notes), remarks: optStr(LIMITS.notes), billNo: optStr(40),
});
export const idListSchema = strict({ ids: z.array(id()).min(1).max(500) });
export const reminderSendSchema = strict({ customerId: id().optional(), customerIds: z.array(id()).max(500).optional() });

// ---------------------------------------------------------------- bills
const itemSchema = strict({
  parentIndex: numeric(0, 100, { int: true, blank: true }).optional(), categoryId: id({ blank: true }).optional(), subCategoryId: id({ blank: true }).optional(),
  variantId: id({ blank: true }).optional(), stockItemId: id({ blank: true }).optional(), description: str(LIMITS.description), price: amount(), quantity: qty(),
  gstRate: numeric(0, 100, { blank: true }).optional(), itemDiscountType: str(10).optional(), itemDiscountValue: numeric(0, MAX_AMOUNT, { blank: true }).optional(),
  hidePrice: z.boolean().optional(), listPrice: numeric(0, MAX_AMOUNT, { blank: true }).nullish(),
});
const paymentEntry = strict({
  mode: str(10), amount: amount(), note: optStr(200), notes: optStr(200), paidAt: optStr(40), source: optStr(20), via: optStr(20), ref: optStr(80), claimedAt: optStr(40), channel: optStr(10),
});
const billPrescription = strict({
  odSph: rxValue, odCyl: rxValue, odAxis: rxValue, odAdd: rxValue, osSph: rxValue, osCyl: rxValue, osAxis: rxValue, osAdd: rxValue, pd: rxValue, remarks: optStr(LIMITS.notes), add: rxValue,
});
// Membership part of a new bill. The server works out prices and discounts itself: this only says WHICH plan / membership and carries the OTP proof.
const membershipRequest = strict({
  sellPlanId: id({ blank: true }).optional(), useMembershipId: id({ blank: true }).optional(), applyBenefits: bool.optional(),
  otpChallengeId: id({ blank: true }).optional(), otpToken: str(80).optional(),
});
export const billSchema = strict({
  membership: membershipRequest.nullish(),
  type: str(12).optional(), quotationValidDays: numeric(1, 365, { int: true, blank: true }).optional(), isWalkin: bool.optional(),
  customerId: id({ blank: true }).optional(), customerName: optStr(LIMITS.name), customerMobile: phone().nullish(), customerGender: optStr(10),
  discountAmount: amount({ blank: true }).optional(), discountPercent: numeric(0, 100, { blank: true }).optional(),
  cashAmount: amount({ blank: true }).optional(), upiAmount: amount({ blank: true }).optional(), cardAmount: amount({ blank: true }).optional(), dueAmount: amount({ blank: true }).optional(), paymentMode: optStr(10),
  payments: z.array(paymentEntry).max(20).optional(), dueDate: optStr(10), prescription: billPrescription.nullish(), prescriptionId: id({ blank: true }).optional(),
  items: z.array(itemSchema).min(1, "Add at least one item").max(100),
});
export const billPatchSchema = strict({ orderStatus: str(30) });
export const paymentSchema = paymentEntry;
export const billWhatsappSchema = strict({ phone: optStr(25), message: optStr(4000) });
export const deliveryActionSchema = strict({ action: str(10), zone: numeric(0, 10, { int: true, blank: true }).optional() });
export const balanceActionSchema = strict({ action: str(10) });

// ---------------------------------------------------------------- stock / inventory
const sellingPrice = amount({ blank: true }).optional();
export const stockCreateSchema = strict({
  categoryId: id(), subCategoryId: id({ blank: true }).optional(), variantId: id({ blank: true }).optional(), productName: str(LIMITS.name), currentStock: qty().optional(), lowStockAlert: qty().optional(),
  costPrice: amount({ blank: true }).optional(), costPriceIncludesGst: bool.optional(), costGstRate: numeric(0, 100, { blank: true }).optional(), sellingPrice,
});
export const stockUpdateSchema = strict({ productName: str(LIMITS.name).optional(), lowStockAlert: qty().optional(), costPrice: amount({ blank: true }).optional(), costPriceIncludesGst: bool.optional(), costGstRate: numeric(0, 100, { blank: true }).optional(), sellingPrice });
export const stockAdjustSchema = strict({ delta: numeric(-MAX_QTY, MAX_QTY, { int: true }).optional(), quantity: qty().optional(), reason: optStr(LIMITS.short) });
export const supplierSchema = strict({
  name: str(LIMITS.name), phone: optStr(30), email: optStr(LIMITS.email), gstin: optStr(20), address: optStr(LIMITS.address), city: optStr(LIMITS.short), state: optStr(LIMITS.short),
  bankName: optStr(80), bankAccount: optStr(40), bankIFSC: optStr(20), notes: optStr(1000), isActive: bool.optional(),
});
export const supplierToggleSchema = strict({ isActive: bool });
const purchaseItem = strict({
  productName: str(120), categoryId: id({ blank: true }).optional(), subCategoryId: id({ blank: true }).optional(), variantId: id({ blank: true }).optional(), updateStock: bool.optional(),
  qty: numeric(0, 1_000_000), unit: str(20).optional(), costPrice: amount(), gstRate: numeric(0, 100, { blank: true }).optional(),
});
export const purchaseSchema = strict({ supplierId: str(60), invoiceNo: optStr(60), invoiceDate: optStr(10), status: optStr(20), notes: optStr(1000), noStockUpdate: bool.optional(), items: z.array(purchaseItem).min(1).max(200) });
export const expenseSchema = strict({ name: str(LIMITS.name), amount: amount(), date: optStr(10), note: optStr(LIMITS.notes) });
export const nameSchema = strict({ name: str(LIMITS.short) });
export const subCategoryCreateSchema = strict({ categoryId: id(), name: str(LIMITS.short) });
export const subCategoryUpdateSchema = strict({ name: str(LIMITS.short).optional(), categoryId: id().optional() });
export const variantCreateSchema = strict({ subCategoryId: id(), name: str(LIMITS.short) });

// ---------------------------------------------------------------- bulk delete (every list)
export const bulkIdsSchema = strict({ ids: z.array(z.union([z.number(), z.string().max(40)])).min(1).max(200), deletePrescriptions: bool.optional() });

// ---------------------------------------------------------------- recycle bin / misc
export const binItemSchema = strict({ type: str(20), id: z.union([z.string().max(40), z.number()]) });
export const passwordOnlySchema = strict({ password: optStr(200) });
export const trackDeliverySchema = strict({ address: str(LIMITS.address), paymentMethod: str(10), distanceKm: numeric(0, 200, { blank: true }).optional() });
export const trackBalanceSchema = strict({ method: str(10) });
// advance payment asked for before the bill is saved (see PendingPayment)
export const pendingPaymentCreateSchema = strict({ customerPhone: str(LIMITS.phone), customerName: optStr(LIMITS.name), amount: numeric(1, MAX_AMOUNT), sessionKey: str(40), shopId: optStr(40), sendWhatsapp: bool.optional() });
export const pendingPaymentLinkSchema = strict({ sessionKey: str(40), billId: numeric(1, 2_000_000_000, { int: true }) });
export const paymentNotificationSchema = strict({ amount: numeric(0.01, MAX_AMOUNT), sourceApp: str(120), notificationText: optStr(400), detectedAt: numeric(0, 4_102_444_800_000, { blank: true }).optional() });
export const whatsappSettingsSchema = strict({ autoSend: bool.optional(), autoSendStatus: bool.optional(), regenerateSessionId: bool.optional(), whatsappAutoSend: bool.optional(), whatsappAutoSendStatus: bool.optional() });

// ---------------------------------------------------------------- settings (one object, every key optional)
const image = z.string().max(1_200_000).nullish(); // a data URL: the server decodes and re-checks it
export const settingsSchema = strict({
  shopName: str(80).optional(), tagline: optStr(120), email: optStr(LIMITS.email), shopLat: numeric(-90, 90, { blank: true }).optional(), shopLng: numeric(-180, 180, { blank: true }).optional(), phone: optStr(30), address: optStr(LIMITS.address), gstNumber: optStr(30), logo: image, faviconBase64: image, shopAppIcon: z.string().max(2_800_000).nullish(),
  upiId: optStr(80), upiName: optStr(60), upiId2: optStr(80), upiName2: optStr(60), upiQrEnabled: bool.optional(), upiQrPrimary: numeric(1, 2, { int: true }).optional(), bankAlertNumbers: optStr(120),
  confirmPassword: optStr(200),
  gstEnabled: bool.optional(), gstSlabs: z.array(strict({ name: str(40), rate: numeric(0, 100) })).max(20).optional(), defaultGstRate: numeric(0, 100, { blank: true }).optional(),
  deliveryEnabled: bool.optional(), deliveryChargeType: str(10).optional(), deliveryFixedCharge: amount({ blank: true }).optional(), deliveryPerKm: amount({ blank: true }).optional(), deliveryMinOrder: amount({ blank: true }).optional(),
  deliveryNote: optStr(1000), deliveryChargeTiers: z.array(strict({ upToKm: numeric(0, 1000, { blank: true }).nullish(), charge: amount() })).max(3).nullish(),
  lowStockAlerts: bool.optional(), annualReminderEnabled: bool.optional(), annualReminderDays: numeric(1, 3650, { int: true }).optional(),
  staffDashboardHide: z.array(z.string().max(60)).max(20).optional(),
  staffNavHide: z.array(z.string().max(60)).max(20).optional(),
});

// ---------------------------------------------------------------- vendor panel
export const clientCreateSchema = strict({ shopName: str(80), ownerName: str(80), ownerEmail: str(LIMITS.email), ownerPhone: str(25), notes: optStr(LIMITS.notes), settings: z.record(z.string().max(60), z.unknown()).nullish() });
export const clientUpdateSchema = strict({
  shopName: str(80).optional(), ownerName: str(80).optional(), ownerEmail: str(LIMITS.email).optional(), ownerPhone: str(25).optional(), notes: optStr(LIMITS.notes), status: str(20).optional(),
  endDate: optStr(12), subscriptionEnd: optStr(40), settings: z.record(z.string().max(60), z.unknown()).nullish(), settingsPrefill: z.record(z.string().max(60), z.unknown()).nullish(),
});

// ---------------------------------------------------------------- support tickets
export const ticketSchema = strict({ issueType: z.enum(ISSUE_TYPES), description: str(1000).min(1), contactEmail: optStr(LIMITS.email), screenshot: z.string().max(3_000_000).nullish() });
export const ticketUpdateSchema = strict({ status: z.enum(["OPEN", "IN_PROGRESS", "RESOLVED"]).optional(), masterNote: optStr(LIMITS.notes) });
export const incomingTicketSchema = strict({
  licenseKey: str(100), ticketCode: str(30), shopName: str(80), issueType: str(60), description: str(1000), contactEmail: optStr(LIMITS.email), createdAt: str(40), screenshot: z.string().max(3_000_000).nullish(),
});

// ---------------------------------------------------------------- the gate
/** "name: must be at most 100 characters" for the first problem found; unknown fields are named. */
export function describeIssue(err: z.ZodError): string {
  const i = err.issues[0];
  if (i.code === "unrecognized_keys") return `Unexpected field${i.keys.length > 1 ? "s" : ""}: ${i.keys.join(", ")}`;
  const path = i.path.map((p) => (typeof p === "number" ? `#${p + 1}` : String(p))).join(" › ");
  return path ? `${path}: ${i.message}` : i.message;
}

/** Reads the JSON body and checks it against the schema (400 with a plain message otherwise). Returns the body as sent. */
export async function readBody<S extends z.ZodTypeAny>(req: Request, schema: S): Promise<Record<string, unknown>> {
  const raw = await readJson(req);
  const r = schema.safeParse(raw);
  if (!r.success) throw new HttpError(400, describeIssue(r.error));
  return raw;
}
