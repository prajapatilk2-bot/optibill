import { prisma } from "@/lib/db";
import { HttpError, handle, ok } from "@/lib/http";
import { verifyToken } from "@/lib/auth";
import { isRole } from "@/lib/roles";
import { hasPermission, resolvePermissions } from "@/lib/permissions";
import { rateLimit } from "@/lib/rateLimit";
import { readBody, paymentNotificationSchema } from "@/lib/schemas";
import { createNotification } from "@/lib/whatsappAlerts";
import { rupees } from "@/lib/whatsapp";

export const dynamic = "force-dynamic";

const APP_NAMES: Record<string, string> = {
  "com.phonepe.app": "PhonePe",
  "com.google.android.apps.nbu.paisa.user": "Google Pay",
  "net.one97.paytm": "Paytm",
  "in.org.npci.upiapp": "BHIM",
  "com.amazon.mShop.android.shopping": "Amazon Pay",
  "com.dreamplug.androidapp": "CRED",
};
/** the short key kept in PendingPayment.paymentApp as "auto_<key>" */
const APP_KEYS: Record<string, string> = {
  "com.phonepe.app": "phonepe",
  "com.google.android.apps.nbu.paisa.user": "gpay",
  "net.one97.paytm": "paytm",
  "in.org.npci.upiapp": "bhim",
  "com.amazon.mShop.android.shopping": "amazonpay",
  "com.dreamplug.androidapp": "cred",
};
const CLOCK_SLACK_MS = 2 * 60_000; // the phone's clock may differ a little from the server's

// POST /api/shop/payment-notification (Bearer <companion token>): the shop owner's OWN phone saw a "money received" notification from a UPI / bank app and
// reports its amount. The phone is the shop's own device, so this is the shop saying "it arrived" (like tapping Confirm): ONE waiting advance payment of exactly
// that amount (asked for in the last 30 minutes, and before the notification came) becomes shop_verified. It never touches a bill by itself.
//  - nothing waiting for that amount: { matched: false } (an unrelated payment)
//  - SEVERAL waiting for the same amount: nothing is guessed; the shop gets a bell message and confirms the right one by hand
export const POST = handle(async (req: Request) => {
  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
  const payload = token ? await verifyToken(token) : null;
  const id = Number(payload?.sub);
  if (!payload || payload.scope !== "companion" || !Number.isInteger(id)) throw new HttpError(401, "Unauthorized");
  const user = await prisma.user.findUnique({ where: { id } });
  if (!user || !user.isActive || !isRole(user.role) || user.role === "MASTER_ADMIN" || payload.username !== user.username || (Number(payload.tv) || 0) !== user.tokenVersion) throw new HttpError(401, "Unauthorized");
  if (!hasPermission({ role: user.role, permissions: resolvePermissions(user.role, user.permissions) }, "create_bills")) throw new HttpError(403, "This account cannot take payments");
  rateLimit(req, "payment-notification", 120, 10 * 60_000, user.id);

  const body = await readBody(req, paymentNotificationSchema);
  const amount = Math.round(Number(body.amount) * 100) / 100;
  const src = String(body.sourceApp);
  const appName = APP_NAMES[src] ?? "UPI app";
  const detectedAt = Number(body.detectedAt) > 0 ? Number(body.detectedAt) : Date.now();
  const now = Date.now();

  const waiting = await prisma.pendingPayment.findMany({
    where: { status: "pending", expiresAt: { gt: new Date(now) }, createdAt: { gte: new Date(now - 30 * 60_000) }, amount: { gte: amount - 0.005, lte: amount + 0.005 } },
    orderBy: { createdAt: "desc" },
  });
  // only a payment that came AFTER the request was asked for (an old notification shown again can't confirm a newer request)
  const candidates = waiting.filter((p) => detectedAt >= p.createdAt.getTime() - CLOCK_SLACK_MS);
  if (candidates.length === 0) return ok({ matched: false });
  if (candidates.length > 1) {
    await createNotification("PAYMENT_AMBIGUOUS", `${rupees(amount)} received on ${appName}, but ${candidates.length} payment requests are waiting for that amount. Check your UPI app and confirm the right one yourself.`);
    return ok({ matched: false, ambiguous: true });
  }
  const pending = candidates[0];
  const won = await prisma.pendingPayment.updateMany({ where: { id: pending.id, status: "pending" }, data: { status: "shop_verified", paidAt: new Date(), paymentApp: `auto_${APP_KEYS[src] ?? (src.split(".").pop()?.replace(/[^a-z0-9]/gi, "").toLowerCase() || "upi")}` } });
  if (won.count !== 1) return ok({ matched: false });
  await createNotification("PAYMENT_AUTO_DETECTED", `${rupees(amount)} auto-detected from ${appName} notification`);
  return ok({ matched: true, pendingId: pending.id });
});
