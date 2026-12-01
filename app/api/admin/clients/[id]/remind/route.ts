import { prisma } from "@/lib/db";
import { handle, ok, HttpError } from "@/lib/http";
import { requireUser } from "@/lib/session";
import { logClient, sendRenewalReminder } from "@/lib/clients";

export const dynamic = "force-dynamic";

// "Send Renewal Reminder": WhatsApp + email to the owner right now.
export const POST = handle(async (_req: Request, { params }: { params: { id: string } }) => {
  await requireUser("MASTER_ADMIN");
  const client = await prisma.client.findUnique({ where: { id: params.id } });
  if (!client) throw new HttpError(404, "Client not found");
  const r = await sendRenewalReminder(client);
  await logClient(client.id, "REMINDER", `Manual · WhatsApp ${r.whatsapp}, email ${r.email}`);
  return ok(r);
});
