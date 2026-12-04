import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { rateLimit } from "@/lib/rateLimit";
import { createNotification } from "@/lib/whatsappAlerts";
import { rupees } from "@/lib/whatsapp";

export const dynamic = "force-dynamic";

/*
 * GET /api/upi/callback?ref=<payment reference>   (the url= of a payment QR / link)
 *
 * SECURITY, PLEASE READ: this is an ALERT, NEVER A CONFIRMATION. A plain UPI link is not a payment-gateway call: nothing is signed, and the reference
 * is in the customer's own QR / link, so ANYONE who has it can open this address, with any "Status", "Amount" or "txnId" they like. So this route only
 *   - remembers that a UPI app (or somebody) opened it (PendingPayment.returnedAt) and rings the shop's bell:
 *     "Customer's UPI app may have returned — check your UPI app and confirm", and
 *   - never changes the status. The money counts only when the SHOP confirms it (the Confirm button) or one of the shop's OWN channels reports it (a bank
 *     alert from a number the owner trusts, the Companion app on the shop's phone).
 * Whether a UPI app opens url= at all is up to the app. It always answers 200 and says nothing about whether the reference exists.
 */
export async function GET(req: NextRequest) {
  const accepts = req.headers.get("accept") ?? "";
  const ref = (req.nextUrl.searchParams.get("ref") ?? "").trim().slice(0, 60);
  let browserTo: string | null = null;
  try {
    rateLimit(req, "upi-callback", 30, 10 * 60_000);
    const row = /^OB-[A-Z0-9]{10}-[A-Z2-9]{6}$/.test(ref) ? await prisma.pendingPayment.findUnique({ where: { upiReference: ref } }) : null;
    if (row) {
      browserTo = `/pay/${row.id}?paid=1`; // the page itself shows "paid" only when the shop has confirmed; the parameter alone does nothing
      if (row.status === "pending" && row.expiresAt.getTime() > Date.now() && !row.returnedAt) {
        const first = await prisma.pendingPayment.updateMany({ where: { id: row.id, returnedAt: null }, data: { returnedAt: new Date() } });
        if (first.count === 1) await createNotification("PAYMENT_APP_RETURNED", `Customer's UPI app may have returned (${rupees(row.amount)}): check your UPI app and confirm.`);
      }
    }
  } catch {
    /* never tell the caller anything about the inside */
  }
  if (accepts.includes("text/html") && browserTo) return NextResponse.redirect(new URL(browserTo, req.nextUrl.origin));
  return NextResponse.json({ status: "ok" });
}
