import { HttpError, isDateStr, str } from "@/lib/http";
import { normalizeMobile } from "@/lib/customers";
import { prisma } from "@/lib/db";
import { toDateStr } from "@/lib/dates";
import { scopeFilter, type SessionUser } from "@/lib/session";

export async function parsePrescriptionBody(body: Record<string, unknown>, user: SessionUser) {
  let name: string | null = str(body.name);
  let mobile = str(body.mobile);
  if (mobile) mobile = normalizeMobile(mobile);
  const date = str(body.date) ?? toDateStr();
  if (!isDateStr(date)) throw new HttpError(400, "Invalid date");

  // A saved customer (visible to this user) overrides any typed name / mobile.
  let customerId: number | null = null;
  let customerSubStoreId: number | null = null;
  if (body.customerId != null && body.customerId !== "") {
    const c = await prisma.customer.findFirst({ where: { id: Number(body.customerId), ...scopeFilter(user), deletedAt: null } });
    if (!c) throw new HttpError(400, "Selected customer no longer exists");
    customerId = c.id;
    customerSubStoreId = c.subStoreId;
    name = c.name;
    mobile = c.mobile;
  }
  if (!name) throw new HttpError(400, "Name is required");

  return {
    customerSubStoreId,
    data: {
      customerId,
      name,
      mobile,
      date,
      odSph: str(body.odSph),
      odCyl: str(body.odCyl),
      odAxis: str(body.odAxis),
      osSph: str(body.osSph),
      osCyl: str(body.osCyl),
      osAxis: str(body.osAxis),
      add: str(body.add),
      pd: str(body.pd),
      remarks: str(body.remarks),
    },
  };
}
