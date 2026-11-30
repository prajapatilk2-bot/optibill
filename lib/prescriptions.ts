import { HttpError, isDateStr, str } from "@/lib/http";
import { normalizeMobile } from "@/lib/customers";
import { prisma } from "@/lib/db";
import { toDateStr } from "@/lib/dates";

export async function parsePrescriptionBody(body: Record<string, unknown>) {
  let name: string | null = str(body.name);
  let mobile = str(body.mobile);
  if (mobile) mobile = normalizeMobile(mobile);
  const date = str(body.date) ?? toDateStr();
  if (!isDateStr(date)) throw new HttpError(400, "Invalid date");

  // A saved customer overrides any typed name / mobile.
  let customerId: number | null = null;
  if (body.customerId != null && body.customerId !== "") {
    const c = await prisma.customer.findUnique({ where: { id: Number(body.customerId) } });
    if (!c) throw new HttpError(400, "Selected customer no longer exists");
    customerId = c.id;
    name = c.name;
    mobile = c.mobile;
  }
  if (!name) throw new HttpError(400, "Name is required");

  return {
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
  };
}
