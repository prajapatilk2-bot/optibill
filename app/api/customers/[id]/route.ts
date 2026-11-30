import { prisma } from "@/lib/db";
import { handle, ok, readJson, parseId, HttpError } from "@/lib/http";
import { parseCustomerBody } from "@/lib/customers";

export const dynamic = "force-dynamic";

export const GET = handle(async (_req: Request, { params }: { params: { id: string } }) => {
  const id = parseId(params.id);
  const customer = await prisma.customer.findUnique({
    where: { id },
    include: {
      bills: { orderBy: { date: "desc" } },
      prescriptions: { orderBy: [{ date: "desc" }, { id: "desc" }] },
    },
  });
  if (!customer) throw new HttpError(404, "Customer not found");
  return ok(customer);
});

export const PUT = handle(async (req: Request, { params }: { params: { id: string } }) => {
  const id = parseId(params.id);
  const data = parseCustomerBody(await readJson(req));
  const dup = await prisma.customer.findFirst({ where: { mobile: data.mobile, NOT: { id } } });
  if (dup) throw new HttpError(409, `Mobile already registered to ${dup.name}`);
  const existing = await prisma.customer.findUnique({ where: { id } });
  if (!existing) throw new HttpError(404, "Customer not found");
  const customer = await prisma.customer.update({ where: { id }, data });
  return ok(customer);
});
