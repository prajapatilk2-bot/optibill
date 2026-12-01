import { prisma } from "@/lib/db";
import { DAY_MS, WARN_DAYS, daysLeftUntil } from "@/lib/subscriptionDates";

// This shop's subscription (ShopSettings). Shops that are managed by a vendor follow their licence key: the vendor's
// panel decides status + end date, and this deployment copies them (see syncWithLicenseServer).

export type SubStatus = "TRIAL" | "ACTIVE" | "EXPIRED" | "SUSPENDED";

export interface SubscriptionState {
  status: SubStatus;
  end: Date | null;
  shopName: string;
  /** locked out: suspended, expired, or past its end date */
  blocked: boolean;
  reason: "SUSPENDED" | "EXPIRED" | null;
  daysLeft: number | null;
  /** ends within 7 days (and not locked): show the yellow banner */
  warn: boolean;
}

const isStatus = (v: unknown): v is SubStatus => v === "TRIAL" || v === "ACTIVE" || v === "EXPIRED" || v === "SUSPENDED";

// ---------------------------------------------------------------- licence sync
let lastSync = 0;

/**
 * Copies status + end date from the vendor's licence server (LICENSE_SERVER_URL + LICENSE_KEY env vars). The first time
 * this deployment is linked, the store details the vendor pre-filled are applied once. Network problems or an unknown
 * key change nothing (the last known state stays).
 */
async function syncWithLicenseServer(blocked: boolean): Promise<void> {
  const server = (process.env.LICENSE_SERVER_URL ?? "").trim().replace(/\/+$/, "");
  const key = (process.env.LICENSE_KEY ?? "").trim();
  if (!server || !key) return;
  const gap = blocked ? 60_000 : 10 * 60_000; // re-check quickly while locked, so a renewal takes effect within a minute
  if (Date.now() - lastSync < gap) return;
  lastSync = Date.now();
  try {
    const res = await fetch(`${server}/api/license/check?key=${encodeURIComponent(key)}`, { signal: AbortSignal.timeout(5000), cache: "no-store", redirect: "manual" });
    if (!res.ok) return;
    const d = (await res.json()) as { found?: boolean; status?: string; subscriptionEnd?: string; settings?: Record<string, unknown> | null; ownerEmail?: string; ownerPhone?: string };
    if (!d.found || !isStatus(d.status) || !d.subscriptionEnd || Number.isNaN(Date.parse(d.subscriptionEnd))) return;

    const row = await prisma.shopSettings.findUnique({ where: { id: 1 }, select: { licenseKey: true } });
    const data: Record<string, unknown> = { subscriptionStatus: d.status, subscriptionEnd: new Date(d.subscriptionEnd) };
    if (!row?.licenseKey) {
      // first link: remember the key and apply the details the vendor pre-filled
      data.licenseKey = key;
      if (typeof d.ownerEmail === "string") data.ownerEmail = d.ownerEmail;
      if (typeof d.ownerPhone === "string") data.ownerPhone = d.ownerPhone;
      const s = d.settings ?? {};
      for (const k of ["shopName", "address", "gstNumber", "upiId", "upiName", "phone"] as const) {
        if (typeof s[k] === "string" && (s[k] as string).trim()) data[k] = (s[k] as string).trim().slice(0, 500);
      }
    }
    await prisma.shopSettings.upsert({ where: { id: 1 }, update: data, create: { id: 1, ...data } });
    cache = null;
  } catch {
    /* vendor server unreachable: keep working with what we know */
  }
}

// ---------------------------------------------------------------- state
let cache: { at: number; state: SubscriptionState } | null = null;
const CACHE_MS = 30_000;

/** Current subscription state. Starts the trial clock, expires what is over, and (if linked) follows the licence server. */
export async function getSubscription(): Promise<SubscriptionState> {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.state;
  try {
    await syncWithLicenseServer(cache?.state.blocked ?? false);

    let row = await prisma.shopSettings.findUnique({ where: { id: 1 } });
    if (!row) row = await prisma.shopSettings.create({ data: { id: 1 } }); // brand-new deployment: a trial starts now
    let status: SubStatus = isStatus(row.subscriptionStatus) ? row.subscriptionStatus : "ACTIVE";
    let end = row.subscriptionEnd;
    const now = new Date();

    // A trial without an end date starts now
    if (status === "TRIAL" && !end) {
      end = new Date(now.getTime() + row.trialDays * DAY_MS);
      await prisma.shopSettings.update({ where: { id: 1 }, data: { subscriptionEnd: end } });
    }
    // Over: a trial / paid subscription whose end has passed becomes EXPIRED (SUSPENDED stays SUSPENDED)
    if ((status === "TRIAL" || status === "ACTIVE") && end && end.getTime() <= now.getTime()) {
      status = "EXPIRED";
      await prisma.shopSettings.update({ where: { id: 1 }, data: { subscriptionStatus: "EXPIRED" } });
    }

    const blocked = status === "SUSPENDED" || status === "EXPIRED";
    const daysLeft = daysLeftUntil(end, now);
    const state: SubscriptionState = {
      status,
      end,
      shopName: row.shopName,
      blocked,
      reason: blocked ? (status === "SUSPENDED" ? "SUSPENDED" : "EXPIRED") : null,
      daysLeft,
      warn: !blocked && daysLeft !== null && daysLeft <= WARN_DAYS,
    };
    cache = { at: Date.now(), state };
    return state;
  } catch (e) {
    // The database being unreachable must not read as "expired"; the request fails on its own queries anyway.
    console.error("subscription check failed:", e instanceof Error ? e.message : e);
    return { status: "ACTIVE", end: null, shopName: "", blocked: false, reason: null, daysLeft: null, warn: false };
  }
}

/** Link for the "WhatsApp to Renew" buttons (VENDOR_WHATSAPP = digits with country code, e.g. 919876543210). */
export function vendorWhatsappLink(shopName: string): string | null {
  const num = (process.env.VENDOR_WHATSAPP ?? "").replace(/\D/g, "");
  if (num.length < 10) return null;
  return `https://wa.me/${num}?text=${encodeURIComponent(`Hi, I want to renew the OptiBill subscription for ${shopName}.`)}`;
}
