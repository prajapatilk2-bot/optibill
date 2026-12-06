import { cookies } from "next/headers";
import { headers } from "next/headers";
import { COOKIE_NAME, tokenProblem, verifyToken } from "@/lib/auth";
import { clientIp } from "@/lib/rateLimit";
import { logSecurity } from "@/lib/securityLog";
import { prisma } from "@/lib/db";
import { HttpError } from "@/lib/http";
import { isRole, type Role } from "@/lib/roles";
import { hasAnyPermission, resolvePermissions, settingsAccess, canManageWhatsApp, type PermissionKey } from "@/lib/permissions";
import { getSubscription } from "@/lib/subscription";
import type { SessionUser } from "@/lib/session-types";

export type { SessionUser };

/** The caller's address, for the security log (route handlers only; "unknown" elsewhere). */
function callerIp(): string {
  try {
    return clientIp({ headers: headers() } as unknown as Request);
  } catch {
    return "unknown";
  }
}
/** What was asked (set by the middleware), for the security log. */
function callerPath(): string {
  try {
    return headers().get("x-op-path") ?? "";
  } catch {
    return "";
  }
}

/** A refused request: logged (who, what, from where) and turned into the 403 the caller sees. */
function denied(user: { id: number; role: string }, why: string): HttpError {
  logSecurity("PERMISSION_DENIED", { ip: callerIp(), userId: String(user.id), details: `${user.role} ${callerPath()} ${why}`.trim(), onceKey: `${user.id}:${callerPath()}:${why}` });
  return new HttpError(403, "You don't have permission to do this");
}

/**
 * The logged-in user, re-checked against the database on every call, so a deactivated user
 * or a changed role takes effect immediately (not only after the cookie expires).
 */
export async function getSessionUser(): Promise<SessionUser | null> {
  const token = cookies().get(COOKIE_NAME)?.value;
  const payload = await verifyToken(token);
  const id = Number(payload?.sub);
  if (payload?.scope) return null; // a companion-app token is not a login
  if (!payload || !Number.isInteger(id)) {
    if (token && (await tokenProblem(token)) === "tampered") logSecurity("SUSPICIOUS_REQUEST", { ip: callerIp(), details: "a login cookie that this app did not sign was presented", onceKey: callerIp() });
    return null;
  }
  const u = await prisma.user.findUnique({ where: { id } });
  if (!u || !u.isActive || !isRole(u.role)) return null;
  // The token must be for THIS user (id and username) and the current session generation; a locked account is refused at once
  if (payload.username !== u.username || (Number(payload.tv) || 0) !== u.tokenVersion) return null;
  if (u.lockedUntil && u.lockedUntil.getTime() > Date.now()) return null;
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
  if (!hasAnyPermission(user, ...keys)) throw denied(user, `needs ${keys.join(" or ")}`);
  return user;
}

/** Settings screens: needs the Change Settings permission, or the Manager role (who always reach the limited part: Tax / GST, alerts, WhatsApp). */
export async function requireSettingsAccess(): Promise<SessionUser> {
  const user = await requireUser();
  if (settingsAccess(user) === "none") throw denied(user, "needs settings access");
  return user;
}

/**
 * WhatsApp API routes: accepts Super Admin, Master Admin, Manager, users with change_settings OR manage_whatsapp.
 * This lets a shop owner give a staff member WhatsApp-only access without granting full settings.
 */
export async function requireWhatsAppAccess(): Promise<SessionUser> {
  const user = await requireUser();
  if (!canManageWhatsApp(user)) throw denied(user, "needs manage_whatsapp or settings access");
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
  if (!allowed) throw denied(user, `needs role ${roles.join(" or ")}`);
  // A suspended / expired subscription locks the whole app (the Master Admin is never locked out)
  if (user.role !== "MASTER_ADMIN" && sub.blocked) throw new HttpError(402, "Your subscription has expired. Contact your vendor to renew.");
  return user;
}
