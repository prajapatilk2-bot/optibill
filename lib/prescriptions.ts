import { HttpError, isDateStr, str } from "@/lib/http";
import { normalizeMobile } from "@/lib/customers";
import { prisma } from "@/lib/db";
import { toDateStr } from "@/lib/dates";
import { scopeFilter, type SessionUser } from "@/lib/session";
import { LENS_COATINGS, LENS_TYPES, checkValue, type RxField } from "@/lib/rx";

/** One typed value, checked against the optical rules (SPH ±20 in 0.25 steps, AXIS 1–180 …). Empty -> null. */
function value(body: Record<string, unknown>, key: string, field: RxField): string | null {
  const raw = typeof body[key] === "number" ? String(body[key]) : str(body[key]);
  const r = checkValue(field, raw);
  if ("error" in r) throw new HttpError(400, `${key.startsWith("od") ? "Right eye (OD) " : key.startsWith("os") ? "Left eye (OS) " : ""}${r.error}`);
  return r.value === "" ? null : r.value;
}

function choice(v: unknown, allowed: readonly string[], label: string): string | null {
  const s = str(v);
  if (s && !allowed.includes(s)) throw new HttpError(400, `Choose a valid ${label}`);
  return s;
}

const short = (v: unknown, max: number, label: string) => {
  const s = str(v);
  if (s && s.length > max) throw new HttpError(400, `${label} is too long`);
  return s;
};

/**
 * Prescription form / API body -> Prisma data. Optical values are checked here too, so they are right whatever sent them.
 * An AXIS without a CYL is dropped. `add` / `pd` (the older single fields) are kept in step: right-eye ADD and far PD.
 */
export async function parsePrescriptionBody(body: Record<string, unknown>, user: SessionUser) {
  let name: string | null = str(body.name);
  let mobile = str(body.mobile);
  if (mobile) mobile = normalizeMobile(mobile);
  const date = str(body.date) ?? str(body.examDate) ?? toDateStr();
  if (!isDateStr(date)) throw new HttpError(400, "Invalid exam date");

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

  const odCyl = value(body, "odCyl", "cyl");
  const osCyl = value(body, "osCyl", "cyl");
  const odAdd = value(body, "odAdd", "add") ?? (body.odAdd === undefined ? value(body, "add", "add") : null);
  const osAdd = value(body, "osAdd", "add") ?? (body.osAdd === undefined ? value(body, "add", "add") : null);
  const pdFar = value(body, "pdFar", "pdFar") ?? (body.pdFar === undefined ? value(body, "pd", "pdFar") : null);

  const data: Record<string, unknown> = {
    customerId,
    name,
    mobile,
    date,
    odSph: value(body, "odSph", "sph"),
    odCyl,
    odAxis: odCyl ? value(body, "odAxis", "axis") : null,
    osSph: value(body, "osSph", "sph"),
    osCyl,
    osAxis: osCyl ? value(body, "osAxis", "axis") : null,
    odAdd,
    osAdd,
    odVision: short(body.odVision, 12, "Vision"),
    osVision: short(body.osVision, 12, "Vision"),
    pdFar,
    pdNear: value(body, "pdNear", "pdNear"),
    lensType: choice(body.lensType, LENS_TYPES, "lens type"),
    lensCoating: choice(body.lensCoating, LENS_COATINGS, "coating"),
    frameSize: short(body.frameSize, 30, "Frame size"),
    doctorName: short(body.doctorName, 80, "Doctor name"),
    remarks: short(body.notes ?? body.remarks, 1000, "Notes"),
    add: odAdd ?? osAdd,
    pd: pdFar,
  };
  // osCyl handled above; the left eye's axis needs its own cylinder
  if (!osCyl) data.osAxis = null;

  // Optional link to a bill, by bill number ("" = no link)
  if ("billNo" in body || "linkedBillId" in body) {
    const billNo = str(body.billNo);
    if (billNo) {
      const bill = await prisma.bill.findFirst({ where: { billNo, ...scopeFilter(user) }, select: { id: true, customerId: true } });
      if (!bill) throw new HttpError(400, `Bill ${billNo} was not found`);
      if (customerId && bill.customerId && bill.customerId !== customerId) throw new HttpError(400, "That bill belongs to a different customer");
      data.linkedBillId = bill.id;
    } else {
      data.linkedBillId = null;
    }
  }
  return { customerSubStoreId, data };
}
