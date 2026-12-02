import { prisma } from "@/lib/db";
import { handle, ok } from "@/lib/http";
import { requireUser } from "@/lib/session";

export const dynamic = "force-dynamic";

// Master dashboard: only the deployments themselves (how many are live, their statuses, what failed). Never a shop's bills or sales.
export const GET = handle(async () => {
  await requireUser("MASTER_ADMIN");
  const [groups, failed] = await Promise.all([
    prisma.client.groupBy({ by: ["deploymentStatus"], _count: { _all: true } }),
    prisma.client.findMany({ where: { deploymentStatus: "FAILED" }, select: { id: true, shopName: true, deploymentError: true, updatedAt: true }, orderBy: { updatedAt: "desc" } }),
  ]);
  const byStatus: Record<string, number> = { NOT_DEPLOYED: 0, CREATING_DB: 0, CREATING_PROJECT: 0, DEPLOYING: 0, LIVE: 0, FAILED: 0 };
  for (const g of groups) byStatus[g.deploymentStatus] = g._count._all;
  const total = Object.values(byStatus).reduce((a, b) => a + b, 0);
  return ok({ liveCount: byStatus.LIVE, total, byStatus, failed: failed.map((f) => ({ id: f.id, shopName: f.shopName, error: f.deploymentError, at: f.updatedAt.toISOString() })) });
});
