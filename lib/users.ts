import { HttpError, requiredStr, str } from "@/lib/http";
import { ASSIGNABLE_ROLES, type Role } from "@/lib/roles";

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
