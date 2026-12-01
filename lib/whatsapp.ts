import type { Bill, ShopInfo } from "@/lib/types";
import { formatDate } from "@/lib/format";
import { trackingUrl } from "@/lib/trackingUrl";
import { paidLabel, type PaymentEntry } from "@/lib/payments";
import { billAmounts } from "@/lib/discount";
import { resolveBranding } from "@/lib/branding";
import { billHasGst, gstBreakdown } from "@/lib/gst";
import { quotationExpiry } from "@/lib/quotationDates";

// Country code added to 10-digit local numbers (India by default).
const DEFAULT_COUNTRY_CODE = process.env.NEXT_PUBLIC_DEFAULT_COUNTRY_CODE || "91";

/** Whole rupees without decimals (₹2,500), with paise only when needed (₹2,500.50). */
export function rupees(n: number): string {
  const whole = Number.isInteger(n);
  return `₹${n.toLocaleString("en-IN", { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2 })}`;
}

/**
 * Convert a saved mobile number to the digits-only international format wa.me needs.
 * Returns null when there is no usable number (walk-in customer).
 */
export function whatsappNumber(mobile: string | null | undefined): string | null {
  if (!mobile) return null;
  let digits = mobile.replace(/\D/g, "");
  if (!digits) return null;
  if (mobile.trim().startsWith("+")) return digits; // already has a country code
  digits = digits.replace(/^0+/, ""); // trunk prefix, e.g. 098765 43210
  if (digits.length === 10) return DEFAULT_COUNTRY_CODE + digits;
  return digits;
}

/** "UPI", "Cash ₹2,000, UPI ₹1,500" or "Not paid yet" */
function paymentLine(payments: PaymentEntry[]): string {
  const byMode = new Map<string, number>();
  for (const p of payments) byMode.set(p.mode, (byMode.get(p.mode) ?? 0) + p.amount);
  if (byMode.size === 0) return "Not paid yet";
  if (byMode.size === 1) return [...byMode.keys()][0];
  return [...byMode].map(([mode, amount]) => `${mode} ${rupees(amount)}`).join(", ");
}

/** The quotation as WhatsApp text: items with prices, the total, how long it is valid and who to call. */
export function buildQuotationMessage(bill: Bill, mainShop: ShopInfo): string {
  const shop = resolveBranding(mainShop, bill.subStore);
  const items = (bill.items ?? []).map((it) => `- ${it.description || it.categoryName || "Item"} × ${it.quantity} — ${rupees(it.total)}`);
  const until = quotationExpiry(bill);
  return [
    `Dear ${bill.customerName?.trim() || "Customer"}, your quotation from ${shop.shopName}:`,
    "",
    ...items,
    "",
    `Total (incl. GST): ${rupees(bill.total)}`,
    ...(until ? [`Valid until: ${formatDate(until.toISOString())}`] : []),
    "",
    `Call us to confirm your order: ${shop.phone || shop.shopName}`,
  ].join("\n");
}

/** The bill as WhatsApp-formatted text (*bold* markers are rendered by WhatsApp). A quotation gets its own wording. */
export function buildWhatsAppMessage(bill: Bill, mainShop: ShopInfo): string {
  if (bill.type === "QUOTATION") return buildQuotationMessage(bill, mainShop);
  const shop = resolveBranding(mainShop, bill.subStore); // a branch bill is sent under the branch's name
  const items = (bill.items ?? []).map((it) => {
    // Customers see only what was typed (category / sub-category are internal)
    const name = it.description || it.categoryName || "Item";
    const off = it.itemDiscount > 0 ? ` (${rupees(it.itemDiscount)} off)` : "";
    return `- ${name} × ${it.quantity} — ${rupees(it.total)}${off}`;
  });
  const a = billAmounts(bill);

  return [
    `*${shop.shopName}*`,
    `Bill No: ${bill.billNo}`,
    `Date: ${formatDate(bill.date)}`,
    "",
    "*Items:*",
    ...items,
    "",
    ...(a.savings > 0 ? [`Subtotal: ${rupees(a.gross)}`] : []),
    ...(a.itemDiscounts > 0 ? [`Item discounts: -${rupees(a.itemDiscounts)}`] : []),
    ...(a.billDiscount > 0 ? [`Bill discount: -${rupees(a.billDiscount)} (${bill.discountPercent}%)`] : []),
    `*Total: ${rupees(bill.total)}*`,
    ...(billHasGst(bill.items) ? [`Includes GST: ${rupees(gstBreakdown(bill.items ?? [], bill.total).totalGst)}`] : []),
    ...(a.savings > 0 ? [`You saved ${rupees(a.savings)} (${a.savingsPercent}%) 🎉`] : []),
    `${paidLabel(bill.amountDue)}: ${rupees(bill.amountPaid)}`,
    ...(bill.amountDue > 0 ? [`*Balance Due: ${rupees(bill.amountDue)}*`] : []),
    ...(bill.amountDue > 0 && bill.dueDate ? [`Due by: ${formatDate(bill.dueDate)}`] : []),
    `Payment: ${paymentLine(bill.payments)}`,
    "",
    "Thank you for your visit! 🙏",
    "",
    // One link: order tracking + bill download (a wa.me link can't attach the PDF itself).
    `Track & Download your bill: ${trackingUrl(bill.trackingToken)}`,
  ].join("\n");
}

/** wa.me link: pre-filled recipient when the bill has a mobile number, otherwise the user picks a chat. */
export function whatsappShareUrl(bill: Bill, shop: ShopInfo): string {
  const number = whatsappNumber(bill.customerMobile);
  return `https://wa.me/${number ?? ""}?text=${encodeURIComponent(buildWhatsAppMessage(bill, shop))}`;
}
