import { cookies } from "next/headers";
import { COOKIE_NAME, verifyToken } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { HttpError } from "@/lib/http";
import { isRole, type Role } from "@/lib/roles";
import { hasAnyPermission, resolvePermissions, settingsAccess, type PermissionKey } from "@/lib/permissions";
import { getSubscription } from "@/lib/subscription";
import type { SessionUser } from "@/lib/session-types";

export type { SessionUser };

/**
 * The logged-in user, re-checked against the database on every call, so a deactivated user
 * or a changed role takes effect immediately (not only after the cookie expires).
 */
export async function getSessionUser(): Promise<SessionUser | null> {
  const payload = await verifyToken(cookies().get(COOKIE_NAME)?.value);
  const id = Number(payload?.sub);
  if (!payload || !Number.isInteger(id)) return null;
  const u = await prisma.user.findUnique({ where: { id } });
  if (!u || !u.isActive || !isRole(u.role)) return null;
  // A password reset / change signs the user out of every older login
  if (u.passwordChangedAt && (Number(payload.iat) || 0) < Math.floor(u.passwordChangedAt.getTime() / 1000)) return null;
  return {
    id: u.id,
    name: u.name,
    username: u.username,
    role: u.role,
    mustChangePassword: u.mustChangePassword,
    permissions: resolvePermissions(u.role, u.permissions),
  };
}

/** For API routes: returns the user or throws 401 / 403. Pass roles to restrict access. */
export const PASSWORD_CHANGE_REQUIRED = "PASSWORD_CHANGE_REQUIRED";

export async function requireUser(...roles: Role[]): Promise<SessionUser> {
  return requireUserWith({ allowPasswordChange: false }, roles);
}

/** For API routes: the user, or 401 / 403 unless they have at least one of the permissions (custom overrides first, then the role's defaults). */
export async function requirePermission(...keys: PermissionKey[]): Promise<SessionUser> {
  const user = await requireUser();
  if (!hasAnyPermission(user, ...keys)) throw new HttpError(403, "You don't have permission to do this");
  return user;
}

/** Settings screens: needs the Change Settings permission, or the Manager role (who always reach the limited part: Tax / GST, alerts, WhatsApp). */
export async function requireSettingsAccess(): Promise<SessionUser> {
  const user = await requireUser();
  if (settingsAccess(user) === "none") throw new HttpError(403, "You don't have permission to do this");
  return user;
}

/** Like requireUser, but also lets through a user who still has to choose a new password (only the change-password endpoint). */
export async function requireUserAllowingPasswordChange(): Promise<SessionUser> {
  return requireUserWith({ allowPasswordChange: true }, []);
}

async function requireUserWith(opts: { allowPasswordChange: boolean }, roles: Role[]): Promise<SessionUser> {
  // The login lookup and the subscription check (cached for 30 s) start together, not one after the other
  const [user, sub] = await Promise.all([getSessionUser(), getSubscription()]);
  if (!user) throw new HttpError(401, "Unauthorized");
  // A new account with a temporary password can do nothing but choose its own password
  if (user.mustChangePassword && !opts.allowPasswordChange) throw new HttpError(403, "Please set a new password first", PASSWORD_CHANGE_REQUIRED);
  // A Master Admin can do everything a Super Admin can
  const allowed = roles.length === 0 || roles.includes(user.role) || (user.role === "MASTER_ADMIN" && roles.includes("SUPER_ADMIN"));
  if (!allowed) throw new HttpError(403, "You don't have permission to do this");
  // A suspended / expired subscription locks the whole app (the Master Admin is never locked out)
  if (user.role !== "MASTER_ADMIN" && sub.blocked) throw new HttpError(402, "Your subscription has expired. Contact your vendor to renew.");
  return user;
}
