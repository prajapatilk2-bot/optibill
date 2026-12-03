import { prisma } from "@/lib/db";
import { HttpError, handle, ok } from "@/lib/http";
import { requirePermission } from "@/lib/session";
import { rateLimit } from "@/lib/rateLimit";
import { readBody, pendingPaymentCreateSchema } from "@/lib/schemas";
import { getWhatsappConfig, isConfigured, sendWhatsAppDetailed } from "@/lib/whatsappServer";
import { appBaseUrl } from "@/lib/whatsappNotify";
import { pendingPaymentMessage } from "@/lib/whatsappTemplates";
import { getShop } from "@/lib/shop";
import { newPaymentReference, paymentUpi } from "@/lib/upi";

export const dynamic = "force-dynamic";

const PENDING_TTL_MS = 30 * 60_000;

// POST /api/pending-payment: from the new-bill screen, "Request Payment": the customer is sent a WhatsApp message with a link to /pay/<id>, BEFORE the
// bill exists. Body { customerPhone, customerName?, amount, sessionKey } (sessionKey = a random key of this billing screen; shopId is accepted and
// ignored: one shop per deployment). A newer request from the same screen replaces the older one that is still waiting.
export const POST = handle(async (req: Request) => {
  const user = await requirePermission("create_bills", "edit_bills");
  rateLimit(req, "pending-payment", 20, 10 * 60_000, user.id);
  const body = await readBody(req, pendingPaymentCreateSchema);
  // sendWhatsapp: false = only make the /pay/<id> page (the staff "Show Payment Page" button: it opens on the customer's own phone, no message is sent)
  const send = body.sendWhatsapp !== false;
  const phone = String(body.customerPhone).replace(/\D/g, "");
  if (send && phone.length < 10) throw new HttpError(400, "Enter the customer's 10-digit mobile number");
  const amount = Math.round(Number(body.amount) * 100) / 100;
  if (!(amount > 0)) throw new HttpError(400, "Enter an amount greater than 0");
  const sessionKey = String(body.sessionKey);
  if (!/^[A-Za-z0-9]{6,40}$/.test(sessionKey)) throw new HttpError(400, "Invalid session key");
  const shop = await getShop();
  if (!paymentUpi(shop)) throw new HttpError(400, "Set up your UPI ID or QR first (Settings → Payments)");
  if (send && !isConfigured(await getWhatsappConfig())) throw new HttpError(400, "WhatsApp not connected. Please check Settings.");

  const name = typeof body.customerName === "string" && body.customerName.trim() ? body.customerName.trim().slice(0, 100) : null;
  let pending = await prisma.pendingPayment.create({ data: { customerPhone: phone, customerName: name, amount, sessionKey, expiresAt: new Date(Date.now() + PENDING_TTL_MS) } });
  pending = await prisma.pendingPayment.update({ where: { id: pending.id }, data: { upiReference: newPaymentReference(pending.id) } }); // the tr= of its QR and links
  const url = `${appBaseUrl(req)}/pay/${pending.id}`;
  const sent = !send ? { ok: true as const } : await sendWhatsAppDetailed(phone, pendingPaymentMessage({ customerName: name, shopName: shop.shopName, amount, payUrl: url }));
  if (!sent.ok) {
    await prisma.pendingPayment.delete({ where: { id: pending.id } });
    throw new HttpError(502, "WhatsApp not connected. Please check Settings.");
  }
  // only now does an older, still-waiting request of this screen stop counting (a failed send leaves it as it was)
  await prisma.pendingPayment.updateMany({ where: { sessionKey, status: "pending", id: { not: pending.id } }, data: { status: "expired" } });
  return ok({ id: pending.id, url, expiresAt: pending.expiresAt, upiReference: pending.upiReference }, 201);
});
