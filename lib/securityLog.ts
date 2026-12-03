import { waitUntil } from "@vercel/functions";
import { prisma } from "@/lib/db";

// Security events, kept 90 days (the daily cron purges older ones). Written in the background so a slow database never slows a request,
// and a failure to log never breaks the request.
export type SecurityEvent = "LOGIN_SUCCESS" | "LOGIN_FAIL" | "ACCOUNT_LOCKED" | "PASSWORD_CHANGED" | "PASSWORD_RESET" | "PERMISSION_DENIED" | "SUSPICIOUS_REQUEST";
export const LOG_RETENTION_DAYS = 90;

const recentOnce = new Map<string, number>();

/** Never put a password, token, OTP or key in `details`. `onceKey` limits a repeating event (a flood) to one entry per 10 minutes. */
export function logSecurity(eventType: SecurityEvent, o: { ip: string; userId?: string | null; details: string; onceKey?: string }): void {
  const now = Date.now();
  if (o.onceKey) {
    const last = recentOnce.get(`${eventType}:${o.onceKey}`) ?? 0;
    if (now - last < 600_000) return;
    recentOnce.set(`${eventType}:${o.onceKey}`, now);
    if (recentOnce.size > 500) for (const [k, t] of recentOnce) if (now - t > 600_000) recentOnce.delete(k);
  }
  const p = prisma.securityLog
    .create({ data: { eventType, ip: o.ip.slice(0, 64), userId: o.userId ?? null, details: o.details.slice(0, 500) } })
    .catch((e) => console.error("[security-log] could not write:", e instanceof Error ? e.message : e));
  try {
    waitUntil(p);
  } catch {
    /* not on Vercel: the promise just runs */
  }
}

/** Removes entries older than the retention period (called by the daily cron). */
export async function purgeSecurityLogs(): Promise<number> {
  const r = await prisma.securityLog.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - LOG_RETENTION_DAYS * 86_400_000) } } });
  return r.count;
}
