import { prisma } from "@/lib/db";
import { createNotification } from "@/lib/whatsappAlerts";
import { rupees } from "@/lib/whatsapp";

/** the short key kept in PendingPayment.paymentApp as "auto_<key>" for each UPI / bank app package */
export const APP_KEYS: Record<string, string> = {
  "com.phonepe.app": "phonepe",
  "com.google.android.apps.nbu.paisa.user": "gpay",
  "net.one97.paytm": "paytm",
  "in.org.npci.upiapp": "bhim",
  "com.amazon.mShop.android.shopping": "amazonpay",
  "com.dreamplug.androidapp": "cred",
};
export const APP_NAMES: Record<string, string> = {
  "com.phonepe.app": "PhonePe",
  "com.google.android.apps.nbu.paisa.user": "Google Pay",
  "net.one97.paytm": "Paytm",
  "in.org.npci.upiapp": "BHIM",
  "com.amazon.mShop.android.shopping": "Amazon Pay",
  "com.dreamplug.androidapp": "CRED",
};
const CLOCK_SLACK_MS = 2 * 60_000; // the sender's clock may differ a little from the server's

export interface PaymentReport {
  /** the amount that came in */
  amount: number;
  /** the payment reference found in the message text, if any */
  reference: string | null;
  /** when the money notification appeared (ms since 1970); default now */
  detectedAt?: number;
  /** "auto_<paymentKey>" goes into PendingPayment.paymentApp */
  paymentKey: string;
  /** "from <via>" in the bell message, e.g. "PhonePe notification" or "bank alert on WhatsApp" */
  via: string;
}

/**
 * The shop's OWN channels (the Companion app on the shop's phone, a bank's WhatsApp alert from a number the owner trusts) say "money came in".
 * ONE waiting advance request becomes shop_verified. It never touches a bill by itself.
 *  - a payment REFERENCE (OB-…, the tr= of the request's QR / links) picks that request exactly: it must still be waiting, not expired, and the amount must agree.
 *    A reference that matches nothing matches NOTHING: it never falls back to guessing by amount.
 *  - no reference: exactly ONE waiting request (asked for in the last 30 minutes, not expired) with exactly that amount, and only if the money came after
 *    the request was made. Several with the same amount: nothing is guessed, the shop gets a bell warning and confirms by hand.
 */
export async function reportPayment(r: PaymentReport): Promise<{ matched: boolean; matchedBy?: "reference" | "amount"; pendingId?: string; ambiguous?: boolean; reference?: boolean }> {
  const amount = Math.round(r.amount * 100) / 100;
  const now = Date.now();
  const detectedAt = r.detectedAt && r.detectedAt > 0 ? r.detectedAt : now;
  const verify = (id: string) => prisma.pendingPayment.updateMany({ where: { id, status: "pending" }, data: { status: "shop_verified", paidAt: new Date(), paymentApp: `auto_${r.paymentKey}`, confirmedVia: r.paymentKey === "whatsapp" ? "whatsapp" : "companion" } });

  if (r.reference) {
    const byRef = await prisma.pendingPayment.findUnique({ where: { upiReference: r.reference } });
    const fits = byRef && byRef.status === "pending" && byRef.expiresAt.getTime() > now && Math.abs(byRef.amount - amount) < 0.005 && detectedAt >= byRef.createdAt.getTime() - CLOCK_SLACK_MS;
    if (!byRef || !fits) return { matched: false, reference: true };
    if ((await verify(byRef.id)).count !== 1) return { matched: false };
    await createNotification("PAYMENT_AUTO_DETECTED", `${rupees(amount)} auto-detected from ${r.via} (reference ${r.reference})`);
    return { matched: true, matchedBy: "reference", pendingId: byRef.id };
  }

  const waiting = await prisma.pendingPayment.findMany({
    where: { status: "pending", expiresAt: { gt: new Date(now) }, createdAt: { gte: new Date(now - 30 * 60_000) }, amount: { gte: amount - 0.005, lte: amount + 0.005 } },
    orderBy: { createdAt: "desc" },
  });
  const candidates = waiting.filter((p) => detectedAt >= p.createdAt.getTime() - CLOCK_SLACK_MS); // only money that came AFTER the request
  if (candidates.length === 0) return { matched: false };
  if (candidates.length > 1) {
    await createNotification("PAYMENT_AMBIGUOUS", `${rupees(amount)} received (${r.via}), but ${candidates.length} payment requests are waiting for that amount. Check your UPI app and confirm the right one yourself.`);
    return { matched: false, ambiguous: true };
  }
  if ((await verify(candidates[0].id)).count !== 1) return { matched: false };
  await createNotification("PAYMENT_AUTO_DETECTED", `${rupees(amount)} auto-detected from ${r.via}`);
  return { matched: true, matchedBy: "amount", pendingId: candidates[0].id };
}
