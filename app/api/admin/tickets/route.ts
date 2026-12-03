import { NextRequest } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { handle, ok } from "@/lib/http";
import { requireUser } from "@/lib/session";

export const dynamic = "force-dynamic";

// Master Admin: every support ticket the client deployments have sent. Filters: status, issueType, clientId, from / to (submitted date).
export const GET = handle(async (req: NextRequest) => {
  await requireUser("MASTER_ADMIN");
  const sp = req.nextUrl.searchParams;
  const where: Prisma.ClientSupportTicketWhereInput = {};
  const status = sp.get("status");
  if (status && ["OPEN", "IN_PROGRESS", "RESOLVED"].includes(status)) where.status = status;
  if (sp.get("issueType")) where.issueType = String(sp.get("issueType")).slice(0, 60);
  if (sp.get("clientId")) where.clientId = String(sp.get("clientId")).slice(0, 40);
  const from = sp.get("from");
  const to = sp.get("to");
  if ((from && /^\d{4}-\d{2}-\d{2}$/.test(from)) || (to && /^\d{4}-\d{2}-\d{2}$/.test(to))) {
    where.createdAt = { ...(from && /^\d{4}-\d{2}-\d{2}$/.test(from) ? { gte: new Date(`${from}T00:00:00Z`) } : {}), ...(to && /^\d{4}-\d{2}-\d{2}$/.test(to) ? { lt: new Date(new Date(`${to}T00:00:00Z`).getTime() + 86_400_000) } : {}) };
  }
  const tickets = await prisma.clientSupportTicket.findMany({
    where,
    orderBy: { createdAt: "desc" },
    take: 500,
    select: { id: true, clientId: true, ticketCode: true, shopName: true, issueType: true, description: true, status: true, createdAt: true, contactEmail: true, updatedAt: true, resolvedAt: true },
  });
  return ok(tickets);
});
