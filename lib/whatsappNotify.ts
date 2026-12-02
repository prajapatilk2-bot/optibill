import { prisma } from "@/lib/db";
import { getShop } from "@/lib/shop";
import { getWhatsappConfig, getWhatsappSettings, isConfigured, sendWhatsAppDetailed } from "@/lib/whatsappServer";
import { createNotification, notifyBillNotSent } from "@/lib/whatsappAlerts";
import { deliveryScheduledMessage, newBillMessage, paymentConfirmedMessage, statusChangeMessage } from "@/lib/whatsappTemplates";

// Automatic messages to customers. Run these AFTER the response is on its way (see waitUntil in the routes):
// they never throw and a failure is only logged, so billing is never slowed down or broken by WhatsApp.

/** Public address of the app (for the tracking link): NEXT_PUBLIC_APP_URL, else the address of the request. */
export function appBaseUrl(req?: Request): string {
  const env = (process.env.NEXT_PUBLIC_APP_URL ?? "").trim();
  if (env) return env.replace(/\/+$/, "");
  try {
    return req ? new URL(req.url).origin : "";
  } catch {
    return "";
  }
}

async function loadBill(billId: number) {
  const bill = await prisma.bill.findUnique({
    where: { id: billId },
    select: {
      billNo: true,
      customerName: true,
      customerMobile: true,
      total: true,
      amountPaid: true,
      amountDue: true,
      orderStatus: true,
      type: true,
      isWalkin: true,
      trackingToken: true,
      deliveryAddress: true,
      customer: { select: { deletedAt: true } },
    },
  });
  // Nothing is sent automatically for: quotations, customers without a number, deleted customers, and
  // bills flagged "Walk-in / items ready now" (neither the new-bill message nor any later status message).
  if (!bill?.customerMobile || bill.customer?.deletedAt || bill.type !== "BILL" || bill.isWalkin) return null;
  const shop = await getShop();
  return { bill, shopName: shop.shopName };
}

async function run(label: string, billId: number, flag: "autoSend" | "autoSendStatus", build: (d: NonNullable<Awaited<ReturnType<typeof loadBill>>>) => string, failedWhat?: string) {
  try {
    const s = await getWhatsappSettings();
    if (!s[flag] || !isConfigured(s.config)) return;
    const d = await loadBill(billId);
    if (!d) return;
    const r = await sendWhatsAppDetailed(d.bill.customerMobile!, build(d));
    if (!r.ok) {
      console.warn(`WhatsApp ${label} message for bill ${d.bill.billNo} was not sent`);
      // the bill is saved either way; tell the shop in the bell that this one has to be sent by hand
      if (label === "new-bill") await notifyBillNotSent(d.bill, { connection: r.connection === true, error: r.error });
      else if (failedWhat) await createNotification("BILL_WHATSAPP_FAILED", `${failedWhat} for Bill #${d.bill.billNo}${d.bill.customerName ? ` (${d.bill.customerName})` : ""} could not be sent via WhatsApp${r.connection ? ". Reconnect WhatsApp to send it manually." : `: ${r.error}`}`);
    }
  } catch (e) {
    console.warn(`WhatsApp ${label} message failed:`, e instanceof Error ? e.message : e);
  }
}

/** "Bill created" message, when auto-send is on. */
export function notifyNewBill(billId: number, baseUrl: string): Promise<void> {
  return run("new-bill", billId, "autoSend", ({ bill, shopName }) =>
    newBillMessage({
      customerName: bill.customerName,
      billNumber: bill.billNo,
      shopName,
      total: bill.total,
      paid: bill.amountPaid,
      due: bill.amountDue,
      trackUrl: `${baseUrl}/track/${bill.trackingToken}`,
    })
  );
}

/** "Order status changed" message, when the status auto-send is on. */
export function notifyStatusChange(billId: number, baseUrl: string): Promise<void> {
  return run("status", billId, "autoSendStatus", ({ bill, shopName }) =>
    statusChangeMessage({
      customerName: bill.customerName,
      billNumber: bill.billNo,
      shopName,
      status: bill.orderStatus,
      trackUrl: `${baseUrl}/track/${bill.trackingToken}`,
    })
  );
}

/** The shop confirmed a balance payment ("Mark Balance Paid"): tell the customer, with the updated totals. `amount` = what was just received. */
export function notifyPaymentConfirmed(billId: number, baseUrl: string, amount: number): Promise<void> {
  return run(
    "payment-confirmed",
    billId,
    "autoSend",
    ({ bill, shopName }) =>
      paymentConfirmedMessage({ customerName: bill.customerName, billNumber: bill.billNo, shopName, amount, total: bill.total, paid: bill.amountPaid, due: bill.amountDue, trackUrl: `${baseUrl}/track/${bill.trackingToken}` }),
    "The payment confirmation message"
  );
}

/** The shop confirmed a UPI payment together with the delivery: tell the customer the delivery is scheduled. */
export function notifyDeliveryScheduled(billId: number, baseUrl: string, amount: number): Promise<void> {
  return run(
    "delivery-scheduled",
    billId,
    "autoSend",
    ({ bill }) => deliveryScheduledMessage({ customerName: bill.customerName, billNumber: bill.billNo, amount, address: bill.deliveryAddress ?? "", trackUrl: `${baseUrl}/track/${bill.trackingToken}` }),
    "The delivery confirmation message"
  );
}

/**
 * WhatsApp to the shop owner (Settings: owner number, else the shop phone), through the same bridge that sends bills. Never throws and
 * does nothing when WhatsApp isn't set up or there is no number; when it fails (e.g. disconnected) the in-app notification the caller
 * has already created is all the owner gets.
 */
export async function notifyShopOwner(message: string): Promise<void> {
  try {
    const row = await prisma.shopSettings.findUnique({ where: { id: 1 }, select: { ownerPhone: true, phone: true } });
    const phone = row?.ownerPhone || row?.phone;
    if (!phone) return;
    if (!isConfigured(await getWhatsappConfig())) return;
    const r = await sendWhatsAppDetailed(phone, message);
    if (!r.ok) console.warn("WhatsApp message to the shop owner was not sent:", r.error);
  } catch (e) {
    console.warn("WhatsApp message to the shop owner failed:", e instanceof Error ? e.message : e);
  }
}
