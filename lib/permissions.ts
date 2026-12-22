// Granular permissions (safe to import from client and server code).
//
// Every user has a role (Super Admin, Manager, Staff). The role gives DEFAULT permissions; a Super Admin can override any of them
// for one user (User.permissions: a JSON map key -> true/false, null = just the role's defaults). Super Admin / Master Admin always
// have every permission. All checks go through hasPermission(user, key): never test a role directly for an ordinary feature.

export const PERMISSION_GROUPS = [
  {
    label: "Billing",
    items: [
      { key: "view_bills", label: "View Bills" },
      { key: "create_bills", label: "Create Bills" },
      { key: "edit_bills", label: "Edit Bills" },
      { key: "delete_bills", label: "Delete Bills (move to recycle bin)" },
      { key: "manage_returns", label: "Returns, Refunds & Exchanges (pays money back to customers)" },
      { key: "manage_offers", label: "Create / Edit Offers, Coupons & Membership Plans" },
    ],
  },
  {
    label: "Customers",
    items: [
      { key: "view_customers", label: "View Customers" },
      { key: "edit_customers", label: "Create / Edit Customers" },
      { key: "delete_customers", label: "Delete Customers" },
    ],
  },
  {
    label: "Stock & Inventory",
    items: [
      { key: "view_stock", label: "View Stock" },
      { key: "edit_stock", label: "Add / Edit Stock" },
      { key: "delete_stock", label: "Delete Stock" },
      { key: "view_purchases", label: "View Purchases" },
      { key: "edit_purchases", label: "Create / Edit Purchases" },
    ],
  },
  {
    label: "Reports & Finance",
    items: [
      { key: "view_daily_sales", label: "View Daily Sales" },
      { key: "view_outstanding", label: "View Outstanding Dues" },
      { key: "view_gst_report", label: "View GST Report" },
      { key: "view_sales_report", label: "View Sales Report" },
      { key: "manage_expenses", label: "View / Add Expenses" },
      { key: "export_data", label: "Export Data (CSV/PDF exports)" },
    ],
  },
  {
    label: "Administration",
    items: [
      { key: "manage_recycle_bin", label: "Manage Recycle Bin (restore)" },
      { key: "permanent_delete", label: "Permanently Delete (from recycle bin)" },
      { key: "manage_users", label: "Manage Users (add/edit/disable)" },
      { key: "change_settings", label: "Change Settings" },
      { key: "manage_whatsapp", label: "Connect / Manage WhatsApp" },
    ],
  },
] as const;

export type PermissionKey = (typeof PERMISSION_GROUPS)[number]["items"][number]["key"];
export const PERMISSION_KEYS: PermissionKey[] = PERMISSION_GROUPS.flatMap((g) => g.items.map((i) => i.key));
export type PermissionMap = Record<PermissionKey, boolean>;

export const isPermissionKey = (v: unknown): v is PermissionKey => typeof v === "string" && (PERMISSION_KEYS as string[]).includes(v);

type RoleName = "MASTER_ADMIN" | "SUPER_ADMIN" | "MANAGER" | "STAFF" | string;

const none = (): PermissionMap => Object.fromEntries(PERMISSION_KEYS.map((k) => [k, false])) as PermissionMap;
const only = (...keys: PermissionKey[]): PermissionMap => ({ ...none(), ...Object.fromEntries(keys.map((k) => [k, true])) });

const STAFF_DEFAULTS = only("view_bills", "create_bills", "view_customers");
const MANAGER_DEFAULTS = only(
  "view_bills", "create_bills", "edit_bills", "delete_bills", "manage_returns", "manage_offers",
  "view_customers", "edit_customers", "delete_customers",
  "view_stock", "edit_stock", "delete_stock", "view_purchases", "edit_purchases",
  "view_daily_sales", "view_outstanding", "view_gst_report", "view_sales_report", "manage_expenses",
  "manage_recycle_bin"
);
const ALL: PermissionMap = Object.fromEntries(PERMISSION_KEYS.map((k) => [k, true])) as PermissionMap;

/** What a role can do when nothing was customised. (Super Admin / Master Admin: everything, always.) */
export function roleDefaults(role: RoleName): PermissionMap {
  if (role === "SUPER_ADMIN" || role === "MASTER_ADMIN") return { ...ALL };
  return { ...(role === "MANAGER" ? MANAGER_DEFAULTS : STAFF_DEFAULTS) };
}

/** The user's real permissions: the role's defaults with the saved overrides on top. Super Admin / Master Admin are never restricted. */
export function resolvePermissions(role: RoleName, custom: unknown): PermissionMap {
  const base = roleDefaults(role);
  if (role === "SUPER_ADMIN" || role === "MASTER_ADMIN") return base;
  if (custom && typeof custom === "object" && !Array.isArray(custom)) {
    for (const k of PERMISSION_KEYS) {
      const v = (custom as Record<string, unknown>)[k];
      if (typeof v === "boolean") base[k] = v;
    }
  }
  return base;
}

/** Saved overrides are only meaningful when they differ from nothing: this tells the Users list to show "Customized". */
export const hasCustomPermissions = (custom: unknown): boolean => !!custom && typeof custom === "object" && !Array.isArray(custom) && Object.keys(custom as object).length > 0;

/** Anything with a role and (resolved) permissions: the session user. */
export interface PermissionSubject {
  role: RoleName;
  permissions?: Partial<PermissionMap> | null;
}

/**
 * THE permission check. Super Admin / Master Admin: always yes. Everyone else: the saved (resolved) permission, falling back to the
 * role's defaults when the subject carries none.
 */
export function hasPermission(user: PermissionSubject | null | undefined, key: PermissionKey): boolean {
  if (!user) return false;
  if (user.role === "SUPER_ADMIN" || user.role === "MASTER_ADMIN") return true;
  const p = user.permissions;
  if (p && typeof p[key] === "boolean") return p[key] === true;
  return roleDefaults(user.role)[key];
}

/** true when the user has at least one of the permissions */
export const hasAnyPermission = (user: PermissionSubject | null | undefined, ...keys: PermissionKey[]) => keys.some((k) => hasPermission(user, k));

/**
 * Settings: "full" with the Change Settings permission (shop profile, delivery, payments, everything). A Manager can always reach the
 * limited part (Tax / GST, stock alerts, reminders, WhatsApp, categories). Nobody else gets in.
 */
export function settingsAccess(user: PermissionSubject | null | undefined): "full" | "limited" | "none" {
  if (hasPermission(user, "change_settings")) return "full";
  return user?.role === "MANAGER" ? "limited" : "none";
}

/**
 * WhatsApp settings access: true for Super Admin, Manager, anyone with change_settings OR the new manage_whatsapp permission.
 * This is a narrower check that lets staff be given WhatsApp-only access without granting full settings.
 */
export function canManageWhatsApp(user: PermissionSubject | null | undefined): boolean {
  if (!user) return false;
  if (user.role === "SUPER_ADMIN" || user.role === "MASTER_ADMIN") return true;
  if (user.role === "MANAGER") return true;
  return hasPermission(user, "manage_whatsapp") || hasPermission(user, "change_settings");
}
