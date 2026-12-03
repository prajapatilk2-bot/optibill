import { timingSafeEqual } from "crypto";
import { prisma } from "@/lib/db";
import { HttpError, handle, ok } from "@/lib/http";
import { rateLimit, clientIp } from "@/lib/rateLimit";
import { logSecurity } from "@/lib/securityLog";
import { incomingTicketSchema, readBody } from "@/lib/schemas";
import { parseImageDataUrl, MAX_SCREENSHOT_CHARS } from "@/lib/imageInput";
import { cleanText } from "@/lib/textSafe";

export const dynamic = "force-dynamic";

// MASTER side: a client deployment sends a support ticket. The credential is that client's licence key in X-License-Key (it must also match
// the licenceKey in the body and belong to a client of this master). Sending the same ticket twice just updates it.
export const POST = handle(async (req: Request) => {
  rateLimit(req, "incoming-ticket", 30, 60 * 60_000); // per caller IP
  const header = (req.headers.get("x-license-key") ?? "").trim();
  const body = await readBody(req, incomingTicketSchema);
  const key = String(body.licenseKey).trim();
  const a = Buffer.from(header);
  const b = Buffer.from(key);
  const client = header && a.length === b.length && timingSafeEqual(a, b) ? await prisma.client.findUnique({ where: { licenseKey: key } }) : null;
  if (!client) {
    logSecurity("SUSPICIOUS_REQUEST", { ip: clientIp(req), details: "support ticket sent with an unknown or mismatching licence key", onceKey: clientIp(req) });
    throw new HttpError(403, "Forbidden");
  }
  const createdAt = new Date(String(body.createdAt));
  if (Number.isNaN(createdAt.getTime())) throw new HttpError(400, "Invalid date");
  const data = {
    clientLicenseKey: client.licenseKey,
    shopName: cleanText(body.shopName, 80) || client.shopName,
    deployedUrl: client.deploymentUrl,
    issueType: cleanText(body.issueType, 60),
    description: String(body.description).trim().slice(0, 1000),
    contactEmail: body.contactEmail ? String(body.contactEmail).trim().slice(0, 120) : null,
    screenshotUrl: parseImageDataUrl(body.screenshot, "Screenshot", MAX_SCREENSHOT_CHARS),
  };
  const code = cleanText(body.ticketCode, 30);
  const t = await prisma.clientSupportTicket.upsert({
    where: { clientId_ticketCode: { clientId: client.id, ticketCode: code } },
    create: { clientId: client.id, ticketCode: code, createdAt, ...data },
    update: data,
    select: { id: true },
  });
  return ok({ ok: true, id: t.id }, 201);
});
