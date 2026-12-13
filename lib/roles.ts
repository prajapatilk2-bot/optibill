// Roles & permissions (safe to import from client and server code).
// MASTER_ADMIN (the vendor, on the vendor's own deployment) can do everything a SUPER_ADMIN can, plus the /admin client panel.
export const ROLES = ["MASTER_ADMIN", "SUPER_ADMIN", "MANAGER", "STAFF"] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_LABELS: Record<Role, string> = {
  MASTER_ADMIN: "Master Admin",
  SUPER_ADMIN: "Super Admin",
  MANAGER: "Manager",
  STAFF: "Staff",
};

export const isRole = (v: unknown): v is Role => typeof v === "string" && (ROLES as readonly string[]).includes(v);

/** Expenses and reports: Super Admin and Manager only. */
export const canSeeFinance = (r: Role) => isSuperAdmin(r) || r === "MANAGER";
/** Stock management (the /stock page and its APIs): Super Admin and Manager. */
export const canManageStock = (r: Role) => isSuperAdmin(r) || r === "MANAGER";
/** Edit / delete customers and bills: Super Admin and Manager. */
export const canEditRecords = (r: Role) => isSuperAdmin(r) || r === "MANAGER";
/** Super Admin powers (a Master Admin has them too). Declared as a function so the helpers above can use it. */
export function isSuperAdmin(r: Role) {
  return r === "SUPER_ADMIN" || r === "MASTER_ADMIN";
}
export const isMasterAdmin = (r: Role) => r === "MASTER_ADMIN";
/** True for MANAGER role (use isSuperAdmin for SUPER_ADMIN/MASTER_ADMIN, canSeeFinance for either). */
export const isManager = (r: Role) => r === "MANAGER";
/** Roles a Super Admin can give to a user in Settings → Users (a Master Admin is only created by the seed). */
export const ASSIGNABLE_ROLES = ROLES.filter((r) => r !== "MASTER_ADMIN");
