import { prisma } from "@/lib/db";
import { HttpError, handle, ok } from "@/lib/http";
import { requireUser } from "@/lib/session";
import { readBody, ticketUpdateSchema } from "@/lib/schemas";
import { callClient } from "@/lib/masterCustomers";
import { clientView } from "@/lib/clients";

export const dynamic = "force-dynamic";

const find = async (id: string) => {
  const t = await prisma.clientSupportTicket.findUnique({ where: { id: id.slice(0, 40) }, include: { client: true } });
  if (!t) throw new HttpError(404, "Ticket not found");
  return t;
};

// Master Admin: one ticket in full, with the client behind it (shop, address, plan, subscription).
export const GET = handle(async (_req: Request, { params }: { params: { id: string } }) => {
  await requireUser("MASTER_ADMIN");
  const { client, ...t } = await find(params.id);
  const cv = clientView(client);
  return ok({ ...t, client: { id: cv.id, shopName: cv.shopName, ownerName: cv.ownerName, ownerEmail: cv.ownerEmail, ownerPhone: cv.ownerPhone, deploymentUrl: cv.deploymentUrl, licenseKey: cv.licenseKey, plan: cv.plan, effectiveStatus: cv.effectiveStatus, endDate: cv.endDate } });
});

// Change the status and / or the internal note. The note never leaves the master; a status change is also told to the client's app (best effort).
export const PUT = handle(async (req: Request, { params }: { params: { id: string } }) => {
  await requireUser("MASTER_ADMIN");
  const body = await readBody(req, ticketUpdateSchema);
  const t = await find(params.id);
  const status = body.status ? String(body.status) : t.status;
  const updated = await prisma.clientSupportTicket.update({
    where: { id: t.id },
    data: {
      status,
      ...(status !== t.status ? { resolvedAt: status === "RESOLVED" ? new Date() : null } : {}),
      ...("masterNote" in body ? { masterNote: body.masterNote ? String(body.masterNote).trim().slice(0, 2000) : null } : {}),
    },
    select: { id: true, status: true, masterNote: true, resolvedAt: true, updatedAt: true },
  });
  let synced: boolean | null = null;
  if (status !== t.status && t.client.deploymentUrl) {
    try {
      synced = (await callClient(t.client, `/api/master/support-ticket/${encodeURIComponent(t.ticketCode)}`, { method: "PUT", body: JSON.stringify({ status }) })).ok;
    } catch {
      synced = false;
    }
  }
  return ok({ ...updated, clientNotified: synced });
});
