import { prisma } from "@/lib/db";
import { HttpError, handle, ok } from "@/lib/http";
import { verifyToken } from "@/lib/auth";
import { isRole } from "@/lib/roles";
import { hasPermission, resolvePermissions } from "@/lib/permissions";
import { rateLimit } from "@/lib/rateLimit";
import { readBody, paymentNotificationSchema } from "@/lib/schemas";
import { APP_KEYS, APP_NAMES, reportPayment } from "@/lib/paymentMatch";
import { findPaymentReference } from "@/lib/paymentReference";

export const dynamic = "force-dynamic";

// POST /api/shop/payment-notification (Bearer <companion token>): the shop owner's OWN phone saw a "money received" notification from a UPI / bank app and
// reports its amount. The phone is the shop's own device, so this is the shop saying "it arrived" (like tapping Confirm): ONE waiting advance payment of exactly
// that amount (asked for in the last 30 minutes, and before the notification came) becomes shop_verified. It never touches a bill by itself.
//  - if the notification text carries a payment REFERENCE (OB-XXXXXXXXXX-XXXXXX, the tr= of the request's QR / links), that request is the match: exact, and
//    the amount must agree. A reference that is not a waiting request (or is for another amount) matches NOTHING: it never falls back to guessing by amount.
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
  const src = String(body.sourceApp);
  const result = await reportPayment({
    amount: Number(body.amount),
    reference: findPaymentReference(typeof body.notificationText === "string" ? body.notificationText : null),
    detectedAt: Number(body.detectedAt) > 0 ? Number(body.detectedAt) : undefined,
    paymentKey: APP_KEYS[src] ?? (src.split(".").pop()?.replace(/[^a-z0-9]/gi, "").toLowerCase() || "upi"),
    via: `${APP_NAMES[src] ?? "UPI app"} notification`,
  });
  return ok(result);
});
