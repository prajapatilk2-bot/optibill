import { randomInt } from "crypto";
import { prisma } from "@/lib/db";
import { getShop } from "@/lib/shop";

// Support tickets: saved in THIS shop's database, then sent to the vendor's master panel (POST <master>/api/master/support-ticket,
// header X-License-Key = this deployment's LICENSE_KEY). A ticket that could not be sent stays unsynced and is retried by the daily cron.

const masterUrl = () => (process.env.LICENSE_SERVER_URL || process.env.MASTER_URL || "").trim().replace(/\/+$/, "");
const licenseKey = () => (process.env.LICENSE_KEY ?? "").trim();

/** OB-2026-1234 (the year and 4 random digits), made unique by trying again if the code already exists. */
export async function newTicketCode(): Promise<string> {
  for (let i = 0; i < 20; i++) {
    const code = `OB-${new Date().getFullYear()}-${String(randomInt(0, 10_000)).padStart(4, "0")}`;
    if (!(await prisma.supportTicket.findUnique({ where: { ticketCode: code }, select: { id: true } }))) return code;
  }
  return `OB-${new Date().getFullYear()}-${Date.now().toString().slice(-6)}`;
}

/** Sends one ticket to the master panel. Returns true when the master accepted it (and marks it synced). */
export async function forwardTicket(t: { id: number; ticketCode: string; issueType: string; description: string; contactEmail: string | null; screenshotUrl: string | null; createdAt: Date }): Promise<boolean> {
  const url = masterUrl();
  const key = licenseKey();
  if (!url || !key) return false;
  try {
    const shop = await getShop();
    const res = await fetch(`${url}/api/master/support-ticket`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-License-Key": key },
      body: JSON.stringify({ licenseKey: key, ticketCode: t.ticketCode, shopName: shop.shopName, issueType: t.issueType, description: t.description, contactEmail: t.contactEmail, createdAt: t.createdAt.toISOString(), screenshot: t.screenshotUrl }),
      signal: AbortSignal.timeout(15_000),
      cache: "no-store",
    });
    if (!res.ok) return false;
    await prisma.supportTicket.update({ where: { id: t.id }, data: { syncedAt: new Date() } });
    return true;
  } catch {
    return false;
  }
}

/** The tickets the master has not received yet (cron): tries each once. */
export async function retryUnsyncedTickets(): Promise<number> {
  const rows = await prisma.supportTicket.findMany({ where: { syncedAt: null, createdAt: { gt: new Date(Date.now() - 30 * 86_400_000) } }, orderBy: { id: "asc" }, take: 20 });
  let sent = 0;
  for (const r of rows) if (await forwardTicket(r)) sent++;
  return sent;
}
