import { HttpError } from "@/lib/http";
import { logSecurity } from "@/lib/securityLog";

// Simple in-memory sliding-window rate limiter (per server instance: on serverless each warm instance counts for itself, so this is a
// best-effort brake on top of the database-backed login lockout). Keys are "<bucket>:<caller>".

/** The caller's address. Behind Vercel the platform sets these headers itself (a client can't forge them); elsewhere the proxy must. */
export function clientIp(req: Request): string {
  const h = req.headers;
  const ip = h.get("x-vercel-forwarded-for") ?? h.get("x-real-ip") ?? h.get("x-forwarded-for")?.split(",")[0] ?? "unknown";
  return ip.trim().slice(0, 64) || "unknown";
}

const store = new Map<string, number[]>();
let sweepAt = 0;

function sweep(now: number, maxWindow: number) {
  if (now < sweepAt) return;
  sweepAt = now + 60_000;
  for (const [k, v] of store) if (!v.some((t) => now - t < maxWindow)) store.delete(k);
}

/** Records one hit and says whether the caller is over the limit (`max` hits per `windowMs`). */
export function hit(key: string, max: number, windowMs: number): { ok: boolean; retryAfter: number; count: number } {
  const now = Date.now();
  sweep(now, 3_600_000);
  const recent = (store.get(key) ?? []).filter((t) => now - t < windowMs);
  if (recent.length >= max) {
    store.set(key, recent);
    return { ok: false, retryAfter: Math.max(1, Math.ceil((windowMs - (now - recent[0])) / 1000)), count: recent.length };
  }
  recent.push(now);
  store.set(key, recent);
  return { ok: true, retryAfter: 0, count: recent.length };
}

/** How many hits are on record for the key (without adding one). */
export function count(key: string, windowMs: number): { count: number; retryAfter: number } {
  const now = Date.now();
  const recent = (store.get(key) ?? []).filter((t) => now - t < windowMs);
  return { count: recent.length, retryAfter: recent.length ? Math.max(1, Math.ceil((windowMs - (now - recent[0])) / 1000)) : 0 };
}

/** Only for automated tests of this app (never honoured on Vercel). */
export const throttleDisabled = () => process.env.DISABLE_LOGIN_THROTTLE === "1" && !process.env.VERCEL;

/**
 * Sliding-window limit for a sensitive endpoint: at most `max` requests per `windowMs` per caller IP (and per `who`, e.g. a user id, when
 * given). Over the limit: 429 with Retry-After, and a SUSPICIOUS_REQUEST event.
 */
export function rateLimit(req: Request, bucket: string, max: number, windowMs: number, who?: string | number): void {
  if (throttleDisabled()) return;
  const ip = clientIp(req);
  for (const key of [`${bucket}:ip:${ip}`, ...(who !== undefined ? [`${bucket}:who:${who}`] : [])]) {
    const r = hit(key, max, windowMs);
    if (!r.ok) {
      logSecurity("SUSPICIOUS_REQUEST", { ip, userId: who !== undefined ? String(who) : null, details: `rate limit: ${bucket} (${max} per ${Math.round(windowMs / 60000)} min)`, onceKey: key });
      throw new HttpError(429, `Too many requests. Please try again in ${r.retryAfter} second${r.retryAfter === 1 ? "" : "s"}.`, undefined, { "Retry-After": String(r.retryAfter) });
    }
  }
}
