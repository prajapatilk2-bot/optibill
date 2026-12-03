import { prisma } from "@/lib/db";
import { handle, ok } from "@/lib/http";
import { masterRateLimit, requireMasterKey } from "@/lib/masterAccess";

export const dynamic = "force-dynamic";

// CLIENT side: this shop's recent security events for the vendor's master panel (X-Master-Key = this deployment's licence key).
// Event type, address, the user's id, a short description and the time: never a password, token or code.
export const GET = handle(async (req: Request) => {
  requireMasterKey(req);
  masterRateLimit(req, "security-logs", 6);
  const sp = new URL(req.url).searchParams;
  const since = sp.get("since") ? new Date(String(sp.get("since"))) : new Date(Date.now() - 90 * 86_400_000);
  const rows = await prisma.securityLog.findMany({
    where: { createdAt: { gt: Number.isNaN(since.getTime()) ? new Date(0) : since } },
    orderBy: { id: "desc" },
    take: 500,
    select: { id: true, eventType: true, ip: true, userId: true, shopId: true, details: true, createdAt: true },
  });
  return ok(rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() })));
});
