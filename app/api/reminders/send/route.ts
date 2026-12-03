import { prisma } from "@/lib/db";
import { handle, ok, HttpError } from "@/lib/http";
import { requirePermission } from "@/lib/session";
import { sendReminderNow } from "@/lib/annualReminders";
import { readBody, reminderSendSchema } from "@/lib/schemas";

export const dynamic = "force-dynamic";
export const maxDuration = 60; // messages go out one by one

const MAX_PER_CALL = 25;
const PAUSE_MS = 700;

/**
 * Send the annual checkup WhatsApp to customers picked by the team (Super Admin / Manager).
 * Body: { customerIds: [..] } or { customerId } for one. Every customer is tried even if one fails; each success stamps the
 * customer's lastReminderSentAt. Returns { sent, failed, errors: ["Name: why"] }.
 */
export const POST = handle(async (req: Request) => {
  await requirePermission("edit_customers");
  const body = await readBody(req, reminderSendSchema);
  const raw = Array.isArray(body.customerIds) ? body.customerIds : body.customerId !== undefined ? [body.customerId] : [];
  const ids = [...new Set(raw.map((v: unknown) => Number(v)))];
  if (ids.length === 0 || ids.some((n) => !Number.isInteger(n) || n <= 0)) throw new HttpError(400, "Choose at least one customer");
  if (ids.length > MAX_PER_CALL) throw new HttpError(400, `Send at most ${MAX_PER_CALL} customers per request`);

  const customers = await prisma.customer.findMany({ where: { id: { in: ids }, deletedAt: null }, select: { id: true, name: true, mobile: true } });
  const byId = new Map(customers.map((c) => [c.id, c]));
  let sent = 0;
  const errors: string[] = [];
  for (const [i, id] of ids.entries()) {
    const c = byId.get(id);
    if (!c) {
      errors.push(`Customer ${id}: not found`);
      continue;
    }
    const error = await sendReminderNow(c);
    if (error) errors.push(`${c.name}: ${error}`);
    else {
      sent++;
      if (i < ids.length - 1) await new Promise((r) => setTimeout(r, PAUSE_MS));
    }
  }
  return ok({ sent, failed: ids.length - sent, errors });
});
