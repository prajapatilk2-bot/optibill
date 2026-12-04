import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { HttpError, handle, ok } from "@/lib/http";
import { requirePermission } from "@/lib/session";
import { pollBankAlerts } from "@/lib/bankAlertPoll";

export const dynamic = "force-dynamic";

// GET /api/pending-payment/status?sessionKey=… -> { status, amount, customerName, paidAt, paymentApp } of the newest request of that billing screen.
// A request nobody paid within 30 minutes becomes "expired" here.
export const GET = handle(async (req: NextRequest) => {
  await requirePermission("create_bills", "edit_bills");
  const key = req.nextUrl.searchParams.get("sessionKey") ?? "";
  if (!/^[A-Za-z0-9]{6,40}$/.test(key)) throw new HttpError(400, "Invalid session key");
  await pollBankAlerts().catch(() => {}); // a bank credit alert on WhatsApp may have just arrived (only from the owner's trusted bank numbers)
  let row = await prisma.pendingPayment.findFirst({ where: { sessionKey: key }, orderBy: { createdAt: "desc" } });
  if (!row) throw new HttpError(404, "No payment request for this bill");
  if (row.status === "pending" && row.expiresAt.getTime() < Date.now()) row = await prisma.pendingPayment.update({ where: { id: row.id }, data: { status: "expired" } });
  return ok({ status: row.status, amount: row.amount, customerName: row.customerName, paidAt: row.paidAt, paymentApp: row.paymentApp, confirmedVia: row.confirmedVia, appReturned: row.status === "pending" && !!row.returnedAt });
});
