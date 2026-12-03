import type { Bill, ShopInfo } from "@/lib/types";
import { formatDate } from "@/lib/format";
import { trackingUrl } from "@/lib/trackingUrl";
import { paidLabel, type PaymentEntry } from "@/lib/payments";
import { billAmounts } from "@/lib/discount";
import { billHasGst, gstBreakdown } from "@/lib/gst";
import { quotationExpiry } from "@/lib/quotationDates";
import { isOfferItem, offerLabel, orderWithOffers } from "@/lib/offerItems";
import { pathUnderDescription } from "@/lib/categoryPath";
import { cleanText } from "@/lib/textSafe";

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
  const shop = mainShop;
  const items = orderWithOffers(bill.items ?? []).map((it) => (isOfferItem(it) ? `   → ${offerLabel(it)}: ${cleanText(it.description, 200)}${it.quantity > 1 ? ` × ${it.quantity}` : ""}${it.total > 0 ? ` — ${rupees(it.total)}` : ""}` : `- ${cleanText(it.description || it.categoryName || "Item", 200)} × ${it.quantity} — ${rupees(it.total)}${pathUnderDescription(it) ? `\n   ${pathUnderDescription(it)}` : ""}`));
  const until = quotationExpiry(bill);
  return [
    `Dear ${cleanText(bill.customerName) || "Customer"}, your quotation from ${cleanText(shop.shopName, 80)}:`,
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
  const shop = mainShop;
  const items = orderWithOffers(bill.items ?? []).map((it) => {
    if (isOfferItem(it)) return `   → ${offerLabel(it)}: ${cleanText(it.description, 200)}${it.quantity > 1 ? ` × ${it.quantity}` : ""}${it.total > 0 ? ` — ${rupees(it.total)}` : ""}`;
    const name = cleanText(it.description || it.categoryName || "Item", 200);
    const off = it.itemDiscount > 0 ? ` (${rupees(it.itemDiscount)} off)` : "";
    const path = pathUnderDescription(it); // "Category › Sub › Variant" under the item (not repeated when the description already is the path)
    return `- ${name} × ${it.quantity} — ${rupees(it.total)}${off}${path ? `\n   ${path}` : ""}`;
  });
  const a = billAmounts(bill);

  return [
    `*${cleanText(shop.shopName, 80)}*`,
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
