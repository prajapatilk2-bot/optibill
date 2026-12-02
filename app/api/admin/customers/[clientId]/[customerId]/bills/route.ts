import { HttpError, handle, ok, parseId } from "@/lib/http";
import { requireUser } from "@/lib/session";
import { fetchCustomerBills } from "@/lib/masterCustomers";

export const dynamic = "force-dynamic";

// Master Admin: one customer's last 3 bills, asked from that client's /api/master/customers/{id}/bills
export const GET = handle(async (_req: Request, { params }: { params: { clientId: string; customerId: string } }) => {
  await requireUser("MASTER_ADMIN");
  try {
    return ok(await fetchCustomerBills(params.clientId, parseId(params.customerId)));
  } catch (e) {
    throw new HttpError(502, e instanceof Error ? e.message : "Could not reach the shop");
  }
});
