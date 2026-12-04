import { prisma } from "@/lib/db";
import { handle, ok, HttpError } from "@/lib/http";
import { isTrackingToken } from "@/lib/tracking";
import { getShop } from "@/lib/shop";
import { paymentUpi } from "@/lib/upi";
import { createNotification, N_PAYMENT_CLAIM } from "@/lib/whatsappAlerts";
import { balanceToCollect, upiReference } from "@/lib/balance";
import { waitUntil } from "@vercel/functions";
import { appBaseUrl, notifyShopOwner } from "@/lib/whatsappNotify";
import { shopBalanceAtStoreMessage, shopBalanceClaimMessage } from "@/lib/whatsappTemplates";
import { readBody, trackBalanceSchema } from "@/lib/schemas";

export const dynamic = "force-dynamic";

// PUBLIC (no login): the customer says how they will pay the balance of their bill. Body: { method: "UPI" | "STORE" }.
//   UPI   = "Paid ₹X? Tap to confirm": the customer's word that they paid. It is only a CLAIM on the bill (PENDING): the shop sees it in the bell and on the bill
//           page and records the money itself ("Mark Balance Paid") after checking its UPI app. Nothing is added to the bill by the customer.
//   STORE = "I will pay at the shop / on pickup": a note for the shop, no delivery request is made.
// The amount is NEVER taken from the request: it is the balance still due on the bill, read here from the database.
// (Paying the balance together with a home delivery goes through /delivery instead, as one combined payment.)
export const POST = handle(async (req: Request, { params }: { params: { token: string } }) => {
  if (!isTrackingToken(params.token)) throw new HttpError(404, "Order not found");
  const { method } = await readBody(req, trackBalanceSchema);
  if (method !== "UPI" && method !== "STORE") throw new HttpError(400, "Choose how you will pay: UPI or at the shop");

  const [bill, shop] = await Promise.all([prisma.bill.findUnique({ where: { trackingToken: params.token.toLowerCase() } }), getShop()]);
  if (!bill || bill.type !== "BILL") throw new HttpError(404, "Order not found");
  const balance = balanceToCollect(bill);
  if (method === "UPI" && !paymentUpi(shop)) throw new HttpError(400, "UPI payment is not available. Please pay at the shop.");
  if (bill.amountDue <= 0) throw new HttpError(400, "This bill has no balance due");
  if (balance <= 0) throw new HttpError(409, "Your balance payment is already waiting for the shop");

  // the first request wins (two taps at once can't make two); a rejected claim may be made again
  const claimed = await prisma.bill.updateMany({
    where: { id: bill.id, amountDue: { gt: 0 }, OR: [{ balancePaymentStatus: null }, { balancePaymentStatus: "REJECTED" }, { balancePaymentStatus: "CONFIRMED" }] },
    data: { balancePaymentMethod: method, balancePaymentStatus: "PENDING", balancePaymentAmount: balance, balancePaidWithDelivery: false, balancePaymentAt: new Date() },
  });
  if (claimed.count === 0) throw new HttpError(409, "Your balance payment is already waiting for the shop");

  // Tell the shop at once: the bell (short) and WhatsApp to the owner (in the background; if WhatsApp is down the bell is all they get)
  const customer = bill.customerName?.trim() || "A customer";
  await createNotification(N_PAYMENT_CLAIM, method === "UPI" ? `${customer} says they paid ₹${balance} by UPI for Bill ${bill.billNo}. Check your UPI app.` : `${customer} will pay ₹${balance} at the shop for Bill ${bill.billNo}`);
  const link = `${appBaseUrl(req)}/billing/${bill.id}`;
  waitUntil(
    notifyShopOwner(
      method === "UPI"
        ? shopBalanceClaimMessage({ customerName: bill.customerName, billNo: bill.billNo, amount: balance, reference: upiReference(bill.billNo, { balance: true, delivery: false }), link })
        : shopBalanceAtStoreMessage({ customerName: bill.customerName, billNo: bill.billNo, amount: balance, link })
    )
  );
  return ok({ requested: true, method, amount: balance, status: "PENDING" }, 201);
});
