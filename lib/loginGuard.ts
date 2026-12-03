import { prisma } from "@/lib/db";

// Per-account login protection, kept in the SecurityLog table (so it holds across serverless instances).
export const LOCK_AFTER_FAILS = 10; // wrong passwords for one login name since its last success / lock …
export const FAIL_WINDOW_MS = 60 * 60_000; // … within one hour lock the account
export const LOCK_MS = 30 * 60_000; // … for 30 minutes
export const IP_MAX_FAILS = 5; // failed logins from one IP …
export const IP_WINDOW_MS = 15 * 60_000; // … per 15 minutes

/** How the log refers to a login name (always lower case): "user=<name>; …" */
export const userTag = (ident: string) => `user=${ident.toLowerCase().slice(0, 120)};`;

/** Wrong passwords for this login name in the last hour since its last successful login or lockout. */
export async function recentFailures(ident: string): Promise<number> {
  const tag = userTag(ident);
  const since = new Date(Date.now() - FAIL_WINDOW_MS);
  const marker = await prisma.securityLog.findFirst({
    where: { eventType: { in: ["LOGIN_SUCCESS", "ACCOUNT_LOCKED"] }, details: { startsWith: tag }, createdAt: { gt: since } },
    orderBy: { id: "desc" },
    select: { createdAt: true },
  });
  return prisma.securityLog.count({ where: { eventType: "LOGIN_FAIL", details: { startsWith: tag }, createdAt: { gt: marker?.createdAt ?? since } } });
}

/** 3 failures in a row: the next attempt waits 2 s, then 4 s, then 8 s (and stays at 8). */
export const backoffSeconds = (failures: number) => (failures >= 3 ? Math.min(8, 2 ** (failures - 2)) : 0);
