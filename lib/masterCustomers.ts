import { prisma } from "@/lib/db";

// The vendor's master panel reads each LIVE client deployment through GET <deploymentUrl>/api/master/customers (header X-Master-Key =
// that client's licence key). See app/api/master/*.

export interface MasterCustomer {
  id: number;
  name: string;
  phone: string;
  email: string | null;
  city: string | null;
  gender: string | null;
  dob: string | null;
  totalBilled: number;
  totalPaid: number;
  totalDue: number;
  lastBillDate: string | null;
  billCount: number;
  createdAt: string;
}
export interface MasterCustomerRow extends MasterCustomer {
  clientId: string;
  clientName: string;
}
export interface MasterBill {
  id: number;
  billNo: string;
  date: string;
  total: number;
  amountPaid: number;
  amountDue: number;
  paymentStatus: string;
}
export type ClientFetchStatus = { id: string; shopName: string; state: "ok" | "error" | "rate_limited"; error?: string; count: number; cached?: boolean };

const TIMEOUT_MS = 15_000;
const CACHE_MS = 60_000; // a client allows one request a minute, so the answer is kept for that long
const cache = new Map<string, { at: number; data: MasterCustomer[] }>();

/** https only (the licence key travels in a header), unless this deployment is explicitly told clients may be plain http (development). */
function baseUrl(raw: string): string | null {
  try {
    const u = new URL(raw);
    if (u.protocol !== "https:" && !(u.protocol === "http:" && (process.env.NODE_ENV !== "production" || process.env.MASTER_ALLOW_HTTP_CLIENTS === "1"))) return null;
    return u.origin;
  } catch {
    return null;
  }
}

export async function callClient(client: { deploymentUrl: string; licenseKey: string }, path: string, init: { method?: string; body?: string } = {}): Promise<Response> {
  const base = baseUrl(client.deploymentUrl);
  if (!base) throw new Error("The deployment address is not a valid https address");
  return fetch(`${base}${path}`, { method: init.method ?? "GET", body: init.body, headers: { "X-Master-Key": client.licenseKey, ...(init.body ? { "Content-Type": "application/json" } : {}) }, signal: AbortSignal.timeout(TIMEOUT_MS), cache: "no-store" });
}

/** The LIVE client deployments (the only ones asked). */
export const liveClients = () =>
  prisma.client.findMany({ where: { deploymentStatus: "LIVE", NOT: { deploymentUrl: "" } }, select: { id: true, shopName: true, deploymentUrl: true, licenseKey: true }, orderBy: { shopName: "asc" } });

/** All live clients in parallel, merged with a clientName on each customer. One client failing never hides the others. */
export async function fetchAllCustomers(refresh = false): Promise<{ customers: MasterCustomerRow[]; clients: ClientFetchStatus[] }> {
  const clients = await liveClients();
  const now = Date.now();
  const results = await Promise.all(
    clients.map(async (c): Promise<{ status: ClientFetchStatus; rows: MasterCustomerRow[] }> => {
      const hit = cache.get(c.id);
      const tag = (list: MasterCustomer[]) => list.map((x) => ({ ...x, clientId: c.id, clientName: c.shopName }));
      if (hit && (!refresh || now - hit.at < CACHE_MS)) return { status: { id: c.id, shopName: c.shopName, state: "ok", count: hit.data.length, cached: true }, rows: tag(hit.data) };
      try {
        const res = await callClient(c, "/api/master/customers");
        if (res.status === 429) {
          const stale = cache.get(c.id);
          return { status: { id: c.id, shopName: c.shopName, state: "rate_limited", error: "Asked too recently: showing the last answer", count: stale?.data.length ?? 0, cached: !!stale }, rows: stale ? tag(stale.data) : [] };
        }
        if (!res.ok) throw new Error(res.status === 403 ? "The shop refused the licence key" : res.status === 404 ? "This shop's app is not updated yet (no /api/master/customers)" : `The shop answered ${res.status}`);
        const data = (await res.json()) as MasterCustomer[];
        if (!Array.isArray(data)) throw new Error("Unexpected answer from the shop");
        cache.set(c.id, { at: Date.now(), data });
        return { status: { id: c.id, shopName: c.shopName, state: "ok", count: data.length }, rows: tag(data) };
      } catch (e) {
        const stale = cache.get(c.id);
        const msg = e instanceof Error ? (e.name === "TimeoutError" ? "The shop did not answer in time" : e.message) : "Could not reach the shop";
        return { status: { id: c.id, shopName: c.shopName, state: "error", error: msg, count: stale?.data.length ?? 0, cached: !!stale }, rows: stale ? tag(stale.data) : [] };
      }
    })
  );
  return { customers: results.flatMap((r) => r.rows), clients: results.map((r) => r.status) };
}

/** One customer's last 3 bills, asked from that client's deployment. */
export async function fetchCustomerBills(clientId: string, customerId: number): Promise<MasterBill[]> {
  const c = await prisma.client.findFirst({ where: { id: clientId, deploymentStatus: "LIVE" }, select: { deploymentUrl: true, licenseKey: true } });
  if (!c || !c.deploymentUrl) throw new Error("That shop is not live");
  const res = await callClient(c, `/api/master/customers/${customerId}/bills`);
  if (!res.ok) throw new Error(res.status === 429 ? "Too many requests: try again in a moment" : `The shop answered ${res.status}`);
  return (await res.json()) as MasterBill[];
}
