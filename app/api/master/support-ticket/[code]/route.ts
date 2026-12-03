import { prisma } from "@/lib/db";
import { HttpError, handle, ok } from "@/lib/http";
import { masterRateLimit, requireMasterKey } from "@/lib/masterAccess";
import { readBody } from "@/lib/schemas";
import { z } from "zod";

export const dynamic = "force-dynamic";

// CLIENT side. The vendor's master panel reports a ticket's status back to this shop (X-Master-Key = this deployment's licence key).
// The vendor's internal note is never sent here.
const statusSchema = z.strictObject({ status: z.enum(["OPEN", "IN_PROGRESS", "RESOLVED"]) });

export const PUT = handle(async (req: Request, { params }: { params: { code: string } }) => {
  requireMasterKey(req);
  masterRateLimit(req, "ticket-status", 30);
  const body = await readBody(req, statusSchema);
  const code = params.code.slice(0, 30);
  const t = await prisma.supportTicket.findUnique({ where: { ticketCode: code }, select: { id: true } });
  if (!t) throw new HttpError(404, "Not found");
  const status = String(body.status);
  await prisma.supportTicket.update({ where: { id: t.id }, data: { status, resolvedAt: status === "RESOLVED" ? new Date() : null } });
  return ok({ ok: true });
});
