import { prisma } from "@/lib/db";
import { resolveBranding, subStoreBrandingSelect } from "@/lib/branding";
import { getShop } from "@/lib/shop";
import { getWhatsappSettings, isConfigured, sendWhatsAppMessage } from "@/lib/whatsappServer";
import { newBillMessage, statusChangeMessage } from "@/lib/whatsappTemplates";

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
      subStore: { select: subStoreBrandingSelect },
      customer: { select: { deletedAt: true } },
    },
  });
  // Nothing is sent automatically for: quotations, customers without a number, deleted customers, and
  // bills flagged "Walk-in / items ready now" (neither the new-bill message nor any later status message).
  if (!bill?.customerMobile || bill.customer?.deletedAt || bill.type !== "BILL" || bill.isWalkin) return null;
  const shop = resolveBranding(await getShop(), bill.subStore); // a branch bill is sent under the branch's name
  return { bill, shopName: shop.shopName };
}

async function run(label: string, billId: number, flag: "autoSend" | "autoSendStatus", build: (d: NonNullable<Awaited<ReturnType<typeof loadBill>>>) => string) {
  try {
    const s = await getWhatsappSettings();
    if (!s[flag] || !isConfigured(s.config)) return;
    const d = await loadBill(billId);
    if (!d) return;
    const ok = await sendWhatsAppMessage(d.bill.customerMobile!, build(d));
    if (!ok) console.warn(`WhatsApp ${label} message for bill ${d.bill.billNo} was not sent`);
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
