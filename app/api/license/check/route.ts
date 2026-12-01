import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { handle, ok } from "@/lib/http";
import { daysLeftUntil } from "@/lib/subscriptionDates";

export const dynamic = "force-dynamic";

// GET /api/license/check?key=<licenseKey> — called by the client deployments (no login). Knowing the key is the credential.
export const GET = handle(async (req: NextRequest) => {
  const key = req.nextUrl.searchParams.get("key")?.trim() ?? "";
  const client = key && key.length <= 100 ? await prisma.client.findUnique({ where: { licenseKey: key } }) : null;
  if (!client) return ok({ found: false, valid: false, status: "UNKNOWN", daysLeft: 0, shopName: "" });

  const now = new Date();
  const over = client.subscriptionEnd.getTime() <= now.getTime();
  const status = client.status === "SUSPENDED" ? "SUSPENDED" : over ? "EXPIRED" : client.status === "TRIAL" ? "TRIAL" : "ACTIVE";
  return ok({
    found: true,
    valid: status === "ACTIVE" || status === "TRIAL",
    status,
    daysLeft: daysLeftUntil(client.subscriptionEnd, now) ?? 0,
    shopName: client.shopName,
    // what the client deployment copies (see lib/subscription.ts)
    subscriptionEnd: client.subscriptionEnd.toISOString(),
    ownerEmail: client.ownerEmail,
    ownerPhone: client.ownerPhone,
    settings: client.settingsPrefill ?? null,
  });
});
