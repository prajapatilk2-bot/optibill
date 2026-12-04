import { prisma } from "@/lib/db";
import { bridgeGet } from "@/lib/whatsappServer";
import { normalizeBankNumbers, parseBankCredit } from "@/lib/bankAlert";
import { reportPayment } from "@/lib/paymentMatch";

// Bank credit alerts that arrive on the shop's WhatsApp. The WhatsApp server only KEEPS (in memory, for a short while) what it receives; it sends nothing
// anywhere by itself. While a payment request is waiting, the billing screen's status check calls pollBankAlerts(), which asks the server for the recent
// messages FROM THE BANK NUMBERS THE OWNER SET IN SETTINGS and reads them. A message from any other number is never even returned: anybody can WhatsApp the
// shop, and a sender's display name ("HDFC Bank") can be typed by anyone, so only the sender's NUMBER can be trusted.
let lastRun = 0;
let cursor = 0; // the newest message time handled (ms); older ones are not read again
const MIN_GAP_MS = 4_000;

export async function pollBankAlerts(): Promise<void> {
  if (Date.now() - lastRun < MIN_GAP_MS) return;
  lastRun = Date.now();
  const shop = await prisma.shopSettings.findUnique({ where: { id: 1 }, select: { bankAlertNumbers: true } });
  const trusted = normalizeBankNumbers(shop?.bankAlertNumbers);
  if (trusted.length === 0) return; // feature off
  const waiting = await prisma.pendingPayment.count({ where: { status: "pending", expiresAt: { gt: new Date() } } });
  if (waiting === 0) return;
  const since = Math.max(cursor, Date.now() - 35 * 60_000);
  const data = await bridgeGet(`/sessions/{session}/incoming?from=${trusted.join(",")}&since=${since}`);
  const list = Array.isArray(data?.messages) ? (data!.messages as { id?: string; from?: string; text?: string; at?: number }[]) : [];
  list.sort((a, b) => (a.at ?? 0) - (b.at ?? 0));
  for (const m of list) {
    if (typeof m.from !== "string" || !trusted.includes(m.from.replace(/\D/g, ""))) continue; // checked again here: the bridge's filter is not relied on
    const at = Number(m.at) || Date.now();
    cursor = Math.max(cursor, at);
    const credit = parseBankCredit(typeof m.text === "string" ? m.text : "");
    if (!credit) continue; // not a credit alert (a debit, an OTP, a chat...): ignored
    await reportPayment({ amount: credit.amount, reference: credit.reference, detectedAt: at, paymentKey: "whatsapp", via: "bank alert on WhatsApp" });
  }
}
