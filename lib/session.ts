import { cookies } from "next/headers";
import { COOKIE_NAME, verifyToken } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { HttpError } from "@/lib/http";
import { isRole, type Role } from "@/lib/roles";
import { getSubscription } from "@/lib/subscription";
import type { SessionUser } from "@/lib/session-types";

export type { SessionUser };

/**
 * The logged-in user, re-checked against the database on every call, so a deactivated user
 * or a changed role/branch takes effect immediately (not only after the cookie expires).
 */
export async function getSessionUser(): Promise<SessionUser | null> {
  const payload = await verifyToken(cookies().get(COOKIE_NAME)?.value);
  const id = Number(payload?.sub);
  if (!payload || !Number.isInteger(id)) return null;
  const u = await prisma.user.findUnique({ where: { id }, include: { subStore: { select: { name: true } } } });
  if (!u || !u.isActive || !isRole(u.role)) return null;
  // A password reset / change signs the user out of every older login
  if (u.passwordChangedAt && (Number(payload.iat) || 0) < Math.floor(u.passwordChangedAt.getTime() / 1000)) return null;
  return {
    id: u.id,
    name: u.name,
    username: u.username,
    role: u.role,
    subStoreId: u.subStoreId,
    subStoreName: u.subStore?.name ?? null,
  };
}

/** For API routes: returns the user or throws 401 / 403. Pass roles to restrict access. */
export async function requireUser(...roles: Role[]): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) throw new HttpError(401, "Unauthorized");
  // A Master Admin can do everything a Super Admin can
  const allowed = roles.length === 0 || roles.includes(user.role) || (user.role === "MASTER_ADMIN" && roles.includes("SUPER_ADMIN"));
  if (!allowed) throw new HttpError(403, "You don't have permission to do this");
  // A suspended / expired subscription locks the whole app (the Master Admin is never locked out)
  if (user.role !== "MASTER_ADMIN") {
    const sub = await getSubscription();
    if (sub.blocked) throw new HttpError(402, "Your subscription has expired. Contact your vendor to renew.");
  }
  return user;
}

export const isScoped = (u: SessionUser) => u.role === "SUB_STORE_STAFF";

/** Prisma `where` fragment: sub-store staff only ever see their own branch's records. */
export function scopeFilter(u: SessionUser): { subStoreId?: number } {
  return isScoped(u) ? { subStoreId: u.subStoreId ?? -1 } : {};
}
