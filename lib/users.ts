import { HttpError, requiredStr, str } from "@/lib/http";
import { ASSIGNABLE_ROLES, type Role } from "@/lib/roles";
import { PERMISSION_KEYS, hasPermission, isPermissionKey, resolvePermissions, type PermissionMap, type PermissionSubject } from "@/lib/permissions";

export const MIN_PASSWORD = 6;

export function parseUsername(raw: unknown): string {
  const u = requiredStr(raw, "Username").toLowerCase();
  if (!/^[a-z0-9._-]{3,30}$/.test(u)) throw new HttpError(400, "Username must be 3–30 letters, numbers, dot, dash or underscore");
  return u;
}

export function parsePassword(raw: unknown): string {
  const p = typeof raw === "string" ? raw : "";
  if (p.length < MIN_PASSWORD) throw new HttpError(400, `Password must be at least ${MIN_PASSWORD} characters`);
  if (p.length > 100) throw new HttpError(400, "Password is too long");
  return p;
}

/** A role a Super Admin may give in Settings → Users. */
export function parseRole(roleRaw: unknown): Role {
  if (typeof roleRaw !== "string" || !(ASSIGNABLE_ROLES as readonly string[]).includes(roleRaw)) throw new HttpError(400, "Choose a valid role");
  return roleRaw as Role;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** Roles that sign in with an email-based password reset. Staff never need an email. */
export const needsEmail = (role: string) => role === "SUPER_ADMIN" || role === "MANAGER";

export function parseEmail(raw: unknown): string | null {
  const e = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  if (!e) return null;
  if (e.length > 120 || !EMAIL.test(e)) throw new HttpError(400, "Enter a valid email address");
  return e;
}

export const optionalText = (v: unknown, max: number, label: string) => {
  const s = str(v);
  if (s && s.length > max) throw new HttpError(400, `${label} is too long`);
  return s;
};

/**
 * The permission overrides sent from the Users form: null / missing = the role's defaults. Otherwise a map of known permission
 * keys to true / false. Returns what to store (null for Super Admin: their access is always full) or throws a 400.
 */
export function parsePermissionsInput(raw: unknown, role: Role): PermissionMap | null {
  if (raw === null || raw === undefined || role === "SUPER_ADMIN") return null;
  if (typeof raw !== "object" || Array.isArray(raw)) throw new HttpError(400, "Permissions must be a list of on / off switches");
  const given = raw as Record<string, unknown>;
  for (const [k, v] of Object.entries(given)) {
    if (!isPermissionKey(k)) throw new HttpError(400, `Unknown permission: ${k}`);
    if (typeof v !== "boolean") throw new HttpError(400, `Permission ${k} must be on or off`);
  }
  // a full map: whatever was not sent keeps the role's default
  const full = resolvePermissions(role, given);
  return Object.fromEntries(PERMISSION_KEYS.map((k) => [k, full[k]])) as PermissionMap;
}

/** Someone with "Manage Users" who is not a Super Admin can't hand out (or change someone who holds) more than they have themselves. */
export function assertNotMorePowerful(actor: PermissionSubject, role: Role, custom: unknown, what: string) {
  if (actor.role === "SUPER_ADMIN" || actor.role === "MASTER_ADMIN") return;
  const perms = resolvePermissions(role, custom);
  const over = PERMISSION_KEYS.find((k) => perms[k] && !hasPermission(actor, k));
  if (over) throw new HttpError(403, `You can't ${what}: it includes permissions you don't have yourself`);
}
