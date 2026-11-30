// Roles & permissions (safe to import from client and server code).
export const ROLES = ["SUPER_ADMIN", "MANAGER", "STAFF", "SUB_STORE_STAFF"] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_LABELS: Record<Role, string> = {
  SUPER_ADMIN: "Super Admin",
  MANAGER: "Manager",
  STAFF: "Staff",
  SUB_STORE_STAFF: "Sub-Store Staff",
};

export const isRole = (v: unknown): v is Role => typeof v === "string" && (ROLES as readonly string[]).includes(v);

/** Expenses, reports and the Branch column: Super Admin and Manager only. */
export const canSeeFinance = (r: Role) => r === "SUPER_ADMIN" || r === "MANAGER";
/** Stock management (the /stock page and its APIs): Super Admin and Manager. */
export const canManageStock = (r: Role) => r === "SUPER_ADMIN" || r === "MANAGER";
/** Edit / delete customers and bills: Super Admin and Manager. */
export const canEditRecords = (r: Role) => r === "SUPER_ADMIN" || r === "MANAGER";
export const isSuperAdmin = (r: Role) => r === "SUPER_ADMIN";
