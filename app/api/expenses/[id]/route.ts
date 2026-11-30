import { prisma } from "@/lib/db";
import { handle, ok, parseId, HttpError } from "@/lib/http";

export const DELETE = handle(async (_req: Request, { params }: { params: { id: string } }) => {
  const id = parseId(params.id);
  const existing = await prisma.expense.findUnique({ where: { id } });
  if (!existing) throw new HttpError(404, "Expense not found");
  await prisma.expense.delete({ where: { id } });
  return ok({ ok: true });
});
