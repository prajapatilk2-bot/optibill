import { prisma } from "@/lib/db";
import { handle, ok, parseId, HttpError } from "@/lib/http";

export const dynamic = "force-dynamic";

export const GET = handle(async (_req: Request, { params }: { params: { id: string } }) => {
  const id = parseId(params.id);
  const bill = await prisma.bill.findUnique({ where: { id }, include: { items: { orderBy: { id: "asc" } } } });
  if (!bill) throw new HttpError(404, "Bill not found");
  return ok(bill);
});
