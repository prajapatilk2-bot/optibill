import { rupees } from "@/lib/whatsapp";
import { statusLabel } from "@/lib/orderStatus";
import { cleanText } from "@/lib/textSafe";

/** Everything a person typed (names, address, shop name) is cleaned before it goes into a message. */
const safe = <T extends { customerName?: string | null; shopName?: string; address?: string }>(p: T): T => ({
  ...p,
  ...(p.customerName !== undefined ? { customerName: cleanText(p.customerName) } : {}),
  ...(p.shopName !== undefined ? { shopName: cleanText(p.shopName, 80) } : {}),
  ...(p.address !== undefined ? { address: cleanText(p.address, 300) } : {}),
});

// The short messages sent to customers by WhatsApp integration (pure text: safe for the browser and the server).
type Parts = { customerName?: string | null; billNumber: string; shopName: string; trackUrl: string };

const hello = (name?: string | null) => (name && name.trim() ? `Hello ${name.trim()}! 👋` : "Hello! 👋");

export function newBillMessage(p: Parts & { total: number; paid: number; due: number }): string {
  p = safe(p);
  return [
    hello(p.customerName),
    `Bill ${p.billNumber} from ${p.shopName} has been created.`,
    `💰 Total: ${rupees(p.total)} | Paid: ${rupees(p.paid)} | Due: ${rupees(p.due)}`,
    `📄 Track & Download Bill: ${p.trackUrl}`, // one link: the public order page shows the status and has the "Download Bill (PDF)" button
    "Thank you! 😊",
  ].join("\n");
}

export function statusChangeMessage(p: Parts & { status: string }): string {
  p = safe(p);
  if (p.status === "OUT_FOR_DELIVERY") {
    const name = p.customerName?.trim();
    // The emoji are written as code points: the production minifier folds this message into one template literal and turns a
    // literal 😊 into the text "\\uD83D\\uDE0A" (seen in the compiled bundle), so they must not be plain characters here.
    const scooter = String.fromCodePoint(0x1f6f5), box = String.fromCodePoint(0x1f4e6), smile = String.fromCodePoint(0x1f60a);
    return [
      `${name ? `Hello ${name}!` : "Hello!"} ${scooter} Your order from ${p.shopName} is out for delivery.`,
      "Our delivery person is on the way!",
      `${box} Track: ${p.trackUrl}`,
      `Thank you! ${smile}`,
    ].join("\n");
  }
  return [
    hello(p.customerName),
    `Update on ${p.billNumber} from ${p.shopName}:`,
    `Status: ${statusLabel(p.status)} ✅`,
    `📦 Track: ${p.trackUrl}`,
  ].join("\n");
}

// ---- Messages to the SHOP OWNER when a customer pays / asks for delivery from the tracking page, and to the CUSTOMER when the shop confirms.
// Emoji are written as code points: the production minifier can fold a message like this into one template literal and turn a literal
// emoji into the text "\\uD83D\\uDE0A" (seen in the compiled bundle), so they must not be plain characters here.
const E = {
  bag: String.fromCodePoint(0x1f4b0), scooter: String.fromCodePoint(0x1f6f5), warn: "\u26a0\ufe0f", wave: String.fromCodePoint(0x1f44b), smile: String.fromCodePoint(0x1f60a),
  check: "\u2705", doc: String.fromCodePoint(0x1f4c4), box: String.fromCodePoint(0x1f4e6), memo: String.fromCodePoint(0x1f4dd),
};
const who = (name?: string | null) => name?.trim() || "Customer";
const inr = (n: number) => rupees(n);

/** Owner: a UPI payment claim for the balance of a bill. */
export function shopBalanceClaimMessage(p: { customerName?: string | null; billNo: string; amount: number; reference: string; link: string }): string {
  p = safe(p);
  return [
    `${E.bag} Payment Claim Received!`,
    `Customer: ${who(p.customerName)}`,
    `Bill: ${p.billNo}`,
    `Amount: ${inr(p.amount)}`,
    "Method: UPI",
    `Ref: ${p.reference}`,
    `${E.warn} Verify in your UPI app then confirm in OptiBill.`,
    `Open bill: ${p.link}`,
  ].join("\n");
}

/** Owner: the customer will pay the balance at the shop / on pickup (nothing to verify). */
export function shopBalanceAtStoreMessage(p: { customerName?: string | null; billNo: string; amount: number; link: string }): string {
  p = safe(p);
  return [
    `${E.memo} Balance Payment Noted!`,
    `Customer: ${who(p.customerName)}`,
    `Bill: ${p.billNo}`,
    `Amount: ${inr(p.amount)}`,
    "Method: Pay at store (on pickup)",
    `Open bill: ${p.link}`,
  ].join("\n");
}

/** Owner: a home-delivery request without a balance. */
export function shopDeliveryRequestMessage(p: { customerName?: string | null; billNo: string; address: string; method: "COD" | "UPI"; charge: number | null; link: string }): string {
  p = safe(p);
  return [
    `${E.scooter} New Delivery Request!`,
    `Customer: ${who(p.customerName)}`,
    `Bill: ${p.billNo}`,
    `Address: ${p.address}`,
    // charge null = a tiered shop and the customer gave no distance: the shop picks the zone when it confirms
    ...(p.charge == null ? ["Payment: COD - delivery charge: choose the zone when you confirm"] : [`Payment: ${p.method === "UPI" ? `UPI ${inr(p.charge)} - pending verification` : `COD ${inr(p.charge)}`}`]),
    `Open bill to confirm: ${p.link}`,
  ].join("\n");
}

/** Owner: the balance and a home delivery asked together (one combined payment). */
export function shopCombinedMessage(p: { customerName?: string | null; billNo: string; balance: number; delivery: number | null; method: "COD" | "UPI"; reference: string; link: string }): string {
  p = safe(p);
  return [
    `${E.bag}${E.scooter} Payment + Delivery!`,
    `Customer: ${who(p.customerName)}`,
    `Bill: ${p.billNo}`,
    p.delivery == null
      ? `Balance: ${inr(p.balance)} | Delivery: choose the zone when you confirm`
      : `Balance: ${inr(p.balance)} | Delivery: ${inr(p.delivery)} | Total: ${inr(p.balance + p.delivery)}`,
    ...(p.method === "UPI"
      ? [`Ref: ${p.reference}`, `${E.warn} Verify UPI then confirm in OptiBill.`, `Open bill: ${p.link}`]
      : ["Payment: COD (collect on delivery)", `Open bill to confirm: ${p.link}`]),
  ].join("\n");
}

/** Customer: the shop confirmed the balance payment. */
export function paymentConfirmedMessage(p: { customerName?: string | null; billNumber: string; shopName: string; amount: number; total: number; paid: number; due: number; trackUrl: string }): string {
  p = safe(p);
  const name = p.customerName?.trim();
  return [
    `${name ? `Hello ${name}!` : "Hello!"} ${E.wave}`,
    `Payment confirmed for Bill ${p.billNumber} from ${p.shopName}.`,
    `${E.check} Received: ${inr(p.amount)}`,
    `${E.bag} Total: ${inr(p.total)} | Paid: ${inr(p.paid)} | Due: ${inr(p.due)}`,
    `${E.doc} View updated bill: ${p.trackUrl}`,
    `Thank you! ${E.smile}`,
  ].join("\n");
}

/** Customer: the shop confirmed the (UPI) payment and the home delivery. */
export function deliveryScheduledMessage(p: { customerName?: string | null; address: string; amount: number; trackUrl: string }): string {
  p = safe(p);
  const name = p.customerName?.trim();
  return [
    `${name ? `Hello ${name}!` : "Hello!"} ${E.wave}`,
    "Payment confirmed and delivery scheduled!",
    `${E.check} Received: ${inr(p.amount)}`,
    `${E.scooter} Delivering to: ${p.address}`,
    `${E.doc} Track your order: ${p.trackUrl}`,
    `Thank you! ${E.smile}`,
  ].join("\n");
}

/**
 * Customer: "Request Payment on WhatsApp" from the bill page. One message with the tracking link, where the customer can pay by UPI
 * (PhonePe / GPay / Paytm / any UPI app / QR), choose to pay at the shop or ask for home delivery. (Emoji are code points, like above.)
 */
export function paymentRequestMessage(p: Parts & { total: number; paid: number; due: number }): string {
  p = safe(p);
  const wave = String.fromCodePoint(0x1f44b), money = String.fromCodePoint(0x1f4b0), card = String.fromCodePoint(0x1f4b3), smile = String.fromCodePoint(0x1f60a);
  return [
    `${p.customerName ? `Hello ${p.customerName}!` : "Hello!"} ${wave}`,
    `${p.shopName}: payment request for Bill ${p.billNumber}.`,
    `${money} Balance due: ${rupees(p.due)} (Total ${rupees(p.total)} | Paid ${rupees(p.paid)})`,
    "You can pay by UPI (PhonePe, GPay, Paytm or any UPI app), pay at the shop, or ask for home delivery.",
    `${card} Pay here: ${p.trackUrl}`,
    `Thank you! ${smile}`,
  ].join("\n");
}

/**
 * "Payment Request" for an ADVANCE, asked for before the bill is saved: the amount and the link to /pay/<id> (every UPI option is on that page).
 * (Emoji are code points, like the messages above.)
 */
export function pendingPaymentMessage(p: { customerName?: string | null; shopName: string; amount: number; payUrl: string }): string {
  const q = safe({ customerName: p.customerName ?? null, shopName: p.shopName, billNumber: "", trackUrl: p.payUrl });
  const card = String.fromCodePoint(0x1f4b3), wave = String.fromCodePoint(0x1f44b), phone = String.fromCodePoint(0x1f4f1), tick = String.fromCodePoint(0x2705), pray = String.fromCodePoint(0x1f64f);
  return [
    `${card} *Payment Request*`,
    `*${q.shopName}*`,
    "",
    `Hi ${q.customerName || "there"} ${wave}`,
    "",
    `Your advance payment of *${rupees(p.amount)}* is requested.`,
    "",
    `${phone} *Pay here:*`,
    q.trackUrl,
    "",
    "Payment options:",
    `${tick} PhonePe / Google Pay / Paytm`,
    `${tick} Any UPI App`,
    "",
    `_${q.shopName}_ ${pray}`,
  ].join("\n");
}
