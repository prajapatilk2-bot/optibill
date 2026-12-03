import { prisma } from "@/lib/db";
import { handle, ok } from "@/lib/http";
import { requireUser } from "@/lib/session";
import { callClient, liveClients } from "@/lib/masterCustomers";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

export interface SecurityRow {
  key: string;
  eventType: string;
  ip: string;
  userId: string | null;
  details: string;
  createdAt: string;
  shopName: string;
}

// Master Admin: security events of this (master) deployment and of every LIVE client, newest first. Each shop is asked in parallel; one that
// cannot be reached is reported, the others still show.
export const GET = handle(async () => {
  await requireUser("MASTER_ADMIN");
  const [own, clients] = await Promise.all([
    prisma.securityLog.findMany({ orderBy: { id: "desc" }, take: 500 }),
    liveClients(),
  ]);
  const shops = await Promise.all(
    clients.map(async (c) => {
      try {
        const res = await callClient(c, "/api/master/security-logs");
        if (!res.ok) throw new Error(res.status === 429 ? "Asked too recently: try again in a minute" : res.status === 404 ? "This shop's app is not updated yet" : `The shop answered ${res.status}`);
        const rows = (await res.json()) as Omit<SecurityRow, "key" | "shopName">[];
        return { id: c.id, shopName: c.shopName, ok: true as const, rows: rows.map((r, i) => ({ ...r, key: `${c.id}:${i}:${r.createdAt}`, shopName: c.shopName })) };
      } catch (e) {
        return { id: c.id, shopName: c.shopName, ok: false as const, error: e instanceof Error ? e.message : "Could not reach the shop", rows: [] as SecurityRow[] };
      }
    })
  );
  const ownRows: SecurityRow[] = own.map((r) => ({ key: `master:${r.id}`, eventType: r.eventType, ip: r.ip, userId: r.userId, details: r.details, createdAt: r.createdAt.toISOString(), shopName: "Master (this deployment)" }));
  const logs = [...ownRows, ...shops.flatMap((s) => s.rows)].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return ok({ logs, shops: [{ id: "master", shopName: "Master (this deployment)", ok: true }, ...shops.map((s) => ({ id: s.id, shopName: s.shopName, ok: s.ok, error: s.ok ? undefined : s.error }))] });
});
