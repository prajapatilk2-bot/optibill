import { prisma } from "@/lib/db";
import { handle, ok, readJson, requiredStr, HttpError } from "@/lib/http";
import { requireUser } from "@/lib/session";
import { clientView, logClient, parseCustomDate, parseDeploymentUrlForUpdate, parsePhone, parsePrefill } from "@/lib/clients";
import { optionalText, parseEmail } from "@/lib/users";
import { PLANS, endFromDateStr, endToDateStr } from "@/lib/subscriptionDates";

export const dynamic = "force-dynamic";

const find = async (id: string) => {
  const c = await prisma.client.findUnique({ where: { id }, include: { logs: { orderBy: { createdAt: "desc" }, take: 100 } } });
  if (!c) throw new HttpError(404, "Client not found");
  return c;
};

export const GET = handle(async (_req: Request, { params }: { params: { id: string } }) => {
  await requireUser("MASTER_ADMIN");
  const { logs, ...c } = await find(params.id);
  return ok({ ...clientView(c), logs });
});

// Partial update (send only what changes): status (ACTIVE | SUSPENDED), endDate (YYYY-MM-DD, the last valid day),
// notes, plan and the owner / shop details. Status and expiry changes are written to the client's history.
export const PUT = handle(async (req: Request, { params }: { params: { id: string } }) => {
  await requireUser("MASTER_ADMIN");
  const body = await readJson(req);
  const current = await find(params.id);
  const data: Record<string, unknown> = {};
  const logs: { action: string; detail?: string }[] = [];
  const now = new Date();

  let end = current.subscriptionEnd;
  if ("endDate" in body) {
    end = endFromDateStr(parseCustomDate(body.endDate));
    data.subscriptionEnd = end;
    logs.push({ action: "EXTENDED", detail: `Expiry ${endToDateStr(current.subscriptionEnd)} → ${endToDateStr(end)}` });
  }

  let status = current.status;
  if ("status" in body) {
    if (body.status !== "ACTIVE" && body.status !== "SUSPENDED") throw new HttpError(400, "Status must be ACTIVE or SUSPENDED");
    if (body.status === "ACTIVE" && end.getTime() <= now.getTime()) throw new HttpError(400, "The subscription has ended. Set a new expiry date first.");
    if (body.status !== status) {
      status = body.status;
      logs.push({ action: status === "SUSPENDED" ? "SUSPENDED" : "ACTIVATED" });
    }
  }
  // Extending an expired client into the future brings it back
  if (status === "EXPIRED" && end.getTime() > now.getTime()) {
    status = "ACTIVE";
    if (!logs.some((l) => l.action === "ACTIVATED")) logs.push({ action: "ACTIVATED", detail: "Renewed" });
  }
  if (status !== current.status) data.status = status;

  const details: string[] = [];
  if ("shopName" in body) { data.shopName = requiredStr(body.shopName, "Shop name").slice(0, 80); details.push("shop name"); }
  if ("ownerName" in body) { data.ownerName = requiredStr(body.ownerName, "Owner name").slice(0, 80); details.push("owner"); }
  if ("ownerEmail" in body) {
    const e = parseEmail(body.ownerEmail);
    if (!e) throw new HttpError(400, "Owner email is required");
    data.ownerEmail = e;
    details.push("email");
  }
  if ("ownerPhone" in body) { data.ownerPhone = parsePhone(body.ownerPhone, "Owner phone"); details.push("phone"); }
  if ("deploymentUrl" in body) { data.deploymentUrl = parseDeploymentUrlForUpdate(body.deploymentUrl); details.push("deployment URL"); }
  if ("plan" in body) {
    if (typeof body.plan !== "string" || !(PLANS as readonly string[]).includes(body.plan)) throw new HttpError(400, "Choose a valid plan");
    data.plan = body.plan;
    details.push("plan");
  }
  if ("settings" in body) { data.settingsPrefill = parsePrefill(body.settings); details.push("store settings"); }
  if ("notes" in body) data.notes = optionalText(body.notes, 2000, "Notes"); // notes are not logged
  if (details.length > 0) logs.push({ action: "UPDATED", detail: `Changed ${details.join(", ")}` });

  if (Object.keys(data).length === 0) return ok(clientView(current));
  const updated = await prisma.$transaction(async (tx) => {
    const c = await tx.client.update({ where: { id: current.id }, data });
    for (const l of logs) await logClient(c.id, l.action, l.detail, tx);
    return c;
  });
  return ok(clientView(updated));
});
