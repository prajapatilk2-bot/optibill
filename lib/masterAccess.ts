import { timingSafeEqual } from "crypto";
import { HttpError } from "@/lib/http";
import { clientIp } from "@/lib/rateLimit";
import { logSecurity } from "@/lib/securityLog";

// Access for the vendor's master deployment to a CLIENT deployment (see app/api/master/*). The credential is this deployment's own
// LICENSE_KEY, sent in the X-Master-Key header. Only a few customer fields leave the shop through these routes (no prescriptions,
// no bill items, no notes). Requests are limited per caller IP (kept in this server's memory: best effort on serverless).

/** 403 unless the X-Master-Key header equals this deployment's LICENSE_KEY (constant-time compare). Nothing is revealed about which part was wrong. */
export function requireMasterKey(req: Request): void {
  const expected = (process.env.LICENSE_KEY ?? "").trim();
  const given = (req.headers.get("x-master-key") ?? "").trim();
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  if (!expected || a.length !== b.length || !timingSafeEqual(a, b)) {
    // Only the key opens these routes: a login cookie or JWT is never looked at (and never helps). Wrong attempts are logged.
    logSecurity("SUSPICIOUS_REQUEST", { ip: clientIp(req), details: `${new URL(req.url).pathname} called with a ${given ? "wrong" : "missing"} X-Master-Key`, onceKey: clientIp(req) });
    throw new HttpError(403, "Forbidden");
  }
}

const hits = new Map<string, number[]>();

/** At most `max` requests per `windowMs` per caller IP and bucket; throws 429 (with how long to wait) beyond that. */
export function masterRateLimit(req: Request, bucket: string, max: number, windowMs = 60_000): void {
  const ip = (req.headers.get("x-forwarded-for")?.split(",")[0] ?? req.headers.get("x-real-ip") ?? "unknown").trim();
  const key = `${bucket}:${ip}`;
  const now = Date.now();
  const recent = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  if (recent.length >= max) {
    const wait = Math.ceil((windowMs - (now - recent[0])) / 1000);
    hits.set(key, recent);
    throw new HttpError(429, `Too many requests. Try again in ${wait} seconds.`, String(wait));
  }
  recent.push(now);
  hits.set(key, recent);
  if (hits.size > 500) for (const [k, v] of hits) if (!v.some((t) => now - t < windowMs)) hits.delete(k); // keep the map small
}

/** A city out of a free-text address: the last comma / line segment, without the pincode and "India". null when there is nothing usable. */
export function cityFromAddress(address: string | null | undefined): string | null {
  if (!address) return null;
  const parts = address
    .split(/[,\n]/)
    .map((s) => s.replace(/\b\d{6}\b/g, "").replace(/\b(india)\b/gi, "").replace(/[-–]\s*$/, "").trim())
    .filter(Boolean);
  const last = parts[parts.length - 1];
  return last && last.length <= 60 ? last : null;
}
