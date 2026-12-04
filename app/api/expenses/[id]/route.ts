import { prisma } from "@/lib/db";
import { handle, ok, parseId, HttpError } from "@/lib/http";
import { requirePermission } from "@/lib/session";

export const PUT = handle(async (req: Request, { params }: { params: { id: string } }) => {
  await requirePermission("manage_expenses");
  const id = parseId(params.id);
  const existing = await prisma.expense.findUnique({ where: { id } });
  if (!existing) throw new HttpError(404, "Expense not found");
  const body = await req.json() as { name?: unknown; amount?: unknown; date?: unknown; note?: unknown };
  const name = typeof body.name === "string" ? body.name.trim() : "";
  const amount = Number(body.amount);
  const date = typeof body.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.date) ? body.date : existing.date;
  const note = typeof body.note === "string" ? body.note.trim() : null;
  if (!name) throw new HttpError(400, "Expense name is required");
  if (!(amount > 0)) throw new HttpError(400, "Amount must be greater than zero");
  const updated = await prisma.expense.update({ where: { id }, data: { name, amount, date, note: note || null } });
  return ok(updated);
});

export const DELETE = handle(async (_req: Request, { params }: { params: { id: string } }) => {
  await requirePermission("manage_expenses");
  const id = parseId(params.id);
  const existing = await prisma.expense.findUnique({ where: { id } });
  if (!existing) throw new HttpError(404, "Expense not found");
  await prisma.expense.delete({ where: { id } });
  return ok({ ok: true });
});
