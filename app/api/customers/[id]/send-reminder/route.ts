import { prisma } from "@/lib/db";
import { handle, ok, parseId, HttpError } from "@/lib/http";
import { requireUser, scopeFilter } from "@/lib/session";
import { sendReminderNow } from "@/lib/annualReminders";

export const dynamic = "force-dynamic";

// "Send Checkup Reminder Now": the annual eye-checkup WhatsApp to this customer immediately (Super Admin / Manager).
export const POST = handle(async (_req: Request, { params }: { params: { id: string } }) => {
  const user = await requireUser("SUPER_ADMIN", "MANAGER");
  const id = parseId(params.id);
  const customer = await prisma.customer.findFirst({ where: { id, ...scopeFilter(user), deletedAt: null }, select: { id: true, name: true, mobile: true } });
  if (!customer) throw new HttpError(404, "Customer not found");
  const error = await sendReminderNow(customer);
  if (error) throw new HttpError(error.includes("no ") ? 400 : 502, error);
  return ok({ sent: true, sentAt: new Date().toISOString() });
});
