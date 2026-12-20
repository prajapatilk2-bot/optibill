import { revalidateTag } from "next/cache";
import { normalizeBankNumbers } from "@/lib/bankAlert";
import { prisma } from "@/lib/db";
import { handle, ok, requiredStr, round2, HttpError } from "@/lib/http";
import { requireSettingsAccess, requireUser } from "@/lib/session";
import { settingsAccess } from "@/lib/permissions";
import { validLat, validLng } from "@/lib/distance";
import { isSuperAdmin } from "@/lib/roles";
import { getShop } from "@/lib/shop";
import { optionalText } from "@/lib/users";
import { MAX_FAVICON_CHARS, MAX_ICON_CHARS, MAX_LOGO_CHARS, MAX_UPI_QR_CHARS, parseImageDataUrl } from "@/lib/imageInput";
import { isValidUpiId } from "@/lib/upi";
import { checkTiers, isDeliveryChargeType, parseTiers } from "@/lib/delivery";
import { readSlabs, type GstSlab } from "@/lib/gst";
import { checkOwnPassword } from "@/lib/passwordGuard";
import { readBody, settingsSchema } from "@/lib/schemas";
import { cleanHiddenSections } from "@/lib/dashboardSections";

export const dynamic = "force-dynamic";

export const GET = handle(async () => {
  await requireUser();
  return ok(await getShop());
});

const num = (v: unknown, label: string) => {
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || n > 1_000_000) throw new HttpError(400, `${label} must be a number, 0 or more`);
  return round2(n);
};

// Keys a Manager may change besides the Tax / GST ones: the low-stock WhatsApp alert switch (Managers run WhatsApp too)
// WHERE CUSTOMERS PAY is the shop owner's money: only a Super Admin changes it, and must confirm their password. Every QR is drawn from the UPI IDs
// (no QR image is stored), so the UPI IDs and which one is primary are what that protects.
const QR_KEYS = ["upiId", "upiId2", "upiQrPrimary", "bankAlertNumbers"]; // (the bank numbers decide whose WhatsApp message can confirm a payment: same trust level)
const QR_PASSWORD_KEYS = ["upiId", "upiId2", "upiQrPrimary", "bankAlertNumbers"];

const GST_KEYS = ["gstEnabled", "gstSlabs", "defaultGstRate", "lowStockAlerts", "annualReminderEnabled", "annualReminderDays"];

/** Validates the GST slabs: 1–40 char name, rate above 0 up to 100, no repeated rate (items store the rate). */
function parseSlabs(raw: unknown): GstSlab[] {
  if (!Array.isArray(raw)) throw new HttpError(400, "GST slabs must be a list");
  if (raw.length > 20) throw new HttpError(400, "Too many GST slabs (20 at most)");
  const out: GstSlab[] = [];
  for (const [i, r] of raw.entries()) {
    const s = (r ?? {}) as { name?: unknown; rate?: unknown };
    const name = typeof s.name === "string" ? s.name.trim() : "";
    const rate = Number(s.rate);
    if (!name || name.length > 40) throw new HttpError(400, `Slab ${i + 1}: enter a name (up to 40 characters)`);
    if (!Number.isFinite(rate) || rate <= 0 || rate > 100) throw new HttpError(400, `Slab ${i + 1}: the rate must be above 0 and at most 100`);
    if (out.some((o) => Math.abs(o.rate - rate) < 1e-9)) throw new HttpError(400, `The ${round2(rate)}% rate is listed twice`);
    out.push({ name, rate: round2(rate) });
  }
  return out.sort((a, b) => a.rate - b.rate);
}

// Partial update: send only the fields you want to change.
// Super Admin: everything. Manager: only the Tax / GST fields and the low-stock and annual-reminder settings.
export const PUT = handle(async (req: Request) => {
  const user = await requireSettingsAccess(); // Change Settings (everything) or the Manager role (the limited part)
  const body = await readBody(req, settingsSchema);
  if (!isSuperAdmin(user.role) && QR_KEYS.some((k) => k in body)) throw new HttpError(403, "Only the shop owner can change the UPI details.");
  if (settingsAccess(user) !== "full" && Object.keys(body).some((k) => !GST_KEYS.includes(k))) {
    throw new HttpError(403, "Managers can only change the Tax / GST, low-stock alert and reminder settings");
  }
  const data: Record<string, unknown> = {};

  if ("shopName" in body) {
    const name = requiredStr(body.shopName, "Shop name");
    if (name.length > 80) throw new HttpError(400, "Shop name is too long");
    data.shopName = name;
  }
  if ("tagline" in body) data.tagline = optionalText(body.tagline, 120, "Tagline");
  if ("email" in body) {
    const e = optionalText(body.email, 120, "Email")?.toLowerCase() ?? null;
    if (e && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e)) throw new HttpError(400, "Enter a valid email address");
    data.email = e;
  }
  if ("shopLat" in body || "shopLng" in body) {
    // the shop's position: both or neither (null / "" clears it)
    const lat = body.shopLat === null || body.shopLat === "" || body.shopLat === undefined ? null : Number(body.shopLat);
    const lng = body.shopLng === null || body.shopLng === "" || body.shopLng === undefined ? null : Number(body.shopLng);
    if ((lat === null) !== (lng === null)) throw new HttpError(400, "Set both the latitude and the longitude (or neither)");
    if (lat !== null && (!validLat(lat) || !validLng(lng))) throw new HttpError(400, "That is not a valid position");
    data.shopLat = lat;
    data.shopLng = lng;
  }
  if ("phone" in body) data.phone = optionalText(body.phone, 30, "Phone");
  if ("address" in body) data.address = optionalText(body.address, 500, "Address");
  if ("logo" in body) data.logo = parseImageDataUrl(body.logo, "Logo", MAX_LOGO_CHARS);
  if ("faviconBase64" in body) data.faviconBase64 = parseImageDataUrl(body.faviconBase64, "Favicon", MAX_FAVICON_CHARS);
  if ("shopAppIcon" in body) {
    // the vendor's own (master) deployment keeps the OptiBill icon: the app icon belongs to the shops
    if (user.role === "MASTER_ADMIN") throw new HttpError(403, "The master deployment keeps the OptiBill icon");
    data.shopAppIcon = parseImageDataUrl(body.shopAppIcon, "App icon", MAX_ICON_CHARS);
    data.shopAppIconUpdatedAt = data.shopAppIcon ? new Date() : null; // the version that busts the browser's cache
  }
  if ("gstNumber" in body) data.gstNumber = optionalText(body.gstNumber, 30, "GST number")?.toUpperCase() ?? null;
  // Payments: free UPI QR codes
  if ("upiId" in body) {
    const id = optionalText(body.upiId, 80, "UPI ID");
    if (id && !isValidUpiId(id)) throw new HttpError(400, "Enter a valid UPI ID, like shopname@upi");
    data.upiId = id;
  }
  if ("upiName" in body) data.upiName = optionalText(body.upiName, 60, "UPI name");
  if ("upiId2" in body) {
    const id = optionalText(body.upiId2, 80, "Second UPI ID");
    if (id && !isValidUpiId(id)) throw new HttpError(400, "Enter a valid second UPI ID, like shopname@upi");
    data.upiId2 = id;
  }
  if ("upiName2" in body) data.upiName2 = optionalText(body.upiName2, 60, "Second UPI name");
  if ("upiQrPrimary" in body) {
    if (body.upiQrPrimary !== 1 && body.upiQrPrimary !== 2) throw new HttpError(400, "The primary UPI must be 1 or 2");
    data.upiQrPrimary = body.upiQrPrimary;
  }
  if ("bankAlertNumbers" in body) {
    const raw = typeof body.bankAlertNumbers === "string" ? body.bankAlertNumbers.trim() : "";
    const list = normalizeBankNumbers(raw);
    if (raw && list.length === 0) throw new HttpError(400, "Enter the bank's WhatsApp number with its country code, like 919876543210");
    if (list.length > 5) throw new HttpError(400, "At most 5 bank numbers");
    data.bankAlertNumbers = list.length ? list.join(",") : null;
  }
  if ("upiQrEnabled" in body) data.upiQrEnabled = body.upiQrEnabled === true;
  if ("deliveryEnabled" in body) data.deliveryEnabled = body.deliveryEnabled === true;
  if ("deliveryChargeType" in body) {
    if (!isDeliveryChargeType(body.deliveryChargeType)) throw new HttpError(400, 'The delivery charge type must be "fixed", "per_km" or "tiered"');
    data.deliveryChargeType = body.deliveryChargeType;
  }
  // Tiered zones: 2-3 zones, distances rising, the last one "beyond that". Stored as JSON.
  if ("deliveryChargeTiers" in body && body.deliveryChargeTiers !== null) {
    const checked = checkTiers(body.deliveryChargeTiers);
    if ("error" in checked) throw new HttpError(400, checked.error);
    data.deliveryChargeTiers = JSON.stringify(checked.tiers);
  } else if (data.deliveryChargeType === "tiered") {
    const cur = await prisma.shopSettings.findUnique({ where: { id: 1 }, select: { deliveryChargeTiers: true } });
    if (parseTiers(cur?.deliveryChargeTiers).length < 2) throw new HttpError(400, "Set up the delivery zones first");
  }
  if ("deliveryFixedCharge" in body) data.deliveryFixedCharge = body.deliveryFixedCharge === null || body.deliveryFixedCharge === "" ? null : num(body.deliveryFixedCharge, "Fixed delivery charge");
  if ("deliveryPerKm" in body) data.deliveryPerKm = num(body.deliveryPerKm, "Per-km charge");
  if ("deliveryMinOrder" in body) {
    data.deliveryMinOrder = body.deliveryMinOrder === null || body.deliveryMinOrder === "" ? null : num(body.deliveryMinOrder, "Minimum order amount");
  }
  if ("deliveryNote" in body) data.deliveryNote = optionalText(body.deliveryNote, 1000, "Delivery note");

  if ("lowStockAlerts" in body) data.lowStockAlerts = body.lowStockAlerts === true; // WhatsApp the owner when stock reaches its alert level

  // Dashboard visibility: which sections to hide from non-owner staff (array of section keys; only Super Admin can change this)
  if ("staffDashboardHide" in body) {
    if (!isSuperAdmin(user.role)) throw new HttpError(403, "Only the shop owner can choose which dashboard sections staff see.");
    if (!Array.isArray(body.staffDashboardHide)) throw new HttpError(400, "staffDashboardHide must be an array");
    const cleaned = cleanHiddenSections(body.staffDashboardHide);
    data.staffDashboardHide = cleaned.length ? JSON.stringify(cleaned) : null;
  }

  if ("annualReminderEnabled" in body) data.annualReminderEnabled = body.annualReminderEnabled === true;
  if ("annualReminderDays" in body) {
    const d = Number(body.annualReminderDays);
    if (!Number.isInteger(d) || d < 180 || d > 730) throw new HttpError(400, "Send the reminder after a whole number of days between 180 and 730");
    data.annualReminderDays = d;
  }

  // GST (prices are GST-inclusive: the tax is taken out of the price)
  if ("gstEnabled" in body) data.gstEnabled = body.gstEnabled === true;
  if ("gstSlabs" in body || "defaultGstRate" in body) {
    const current = await prisma.shopSettings.findUnique({ where: { id: 1 }, select: { gstSlabs: true, defaultGstRate: true } });
    const slabs = "gstSlabs" in body ? parseSlabs(body.gstSlabs) : readSlabs(current?.gstSlabs);
    if ("gstSlabs" in body) data.gstSlabs = slabs;
    let def: number | null = "defaultGstRate" in body ? (body.defaultGstRate === null || body.defaultGstRate === "" ? null : Number(body.defaultGstRate)) : current?.defaultGstRate ?? null;
    if (def !== null && !slabs.some((s) => Math.abs(s.rate - (def as number)) < 1e-9)) {
      if ("defaultGstRate" in body) throw new HttpError(400, "The default GST rate must be one of your slabs");
      def = null; // the old default slab was deleted
    }
    data.defaultGstRate = def;
  }

  // Showing UPI on bills needs at least one UPI ID (the QR is drawn from it).
  if (data.upiQrEnabled === true) {
    const c = await prisma.shopSettings.findUnique({ where: { id: 1 }, select: { upiId: true, upiId2: true } });
    const has = (k: "upiId" | "upiId2") => !!(k in data ? data[k] : c?.[k]);
    if (!has("upiId") && !has("upiId2")) {
      throw new HttpError(400, "Enter a UPI ID before showing UPI on bills");
    }
  }

  // Changing a UPI ID or which one is primary needs the owner's password in the same request (not just in the browser),
  // so a stolen login or a direct API call can't swap the QR that customers pay to.
  if (QR_PASSWORD_KEYS.some((k) => k in data)) {
    const cur = await prisma.shopSettings.findUnique({ where: { id: 1 }, select: { upiId: true, upiId2: true, upiQrPrimary: true, bankAlertNumbers: true } });
    const was: Record<string, unknown> = { upiId: cur?.upiId ?? null, upiId2: cur?.upiId2 ?? null, upiQrPrimary: cur?.upiQrPrimary ?? 1, bankAlertNumbers: cur?.bankAlertNumbers ?? null };
    if (QR_PASSWORD_KEYS.some((k) => k in data && data[k] !== was[k])) {
      if (!(await checkOwnPassword(user.id, body.confirmPassword))) throw new HttpError(403, "Incorrect password.");
    }
  }
  await prisma.shopSettings.upsert({ where: { id: 1 }, update: data, create: { id: 1, ...data } });
  revalidateTag("shop-settings"); // Next 14: one argument (the two-argument form is Next 16 and breaks the build)
  return ok(await getShop());
});
