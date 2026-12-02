import type { Role } from "@/lib/roles";
import type { PermissionMap } from "@/lib/permissions";

/** Shape of the logged-in user as passed to client components. */
export interface SessionUser {
  id: number;
  name: string;
  username: string;
  role: Role;
  /** a new account with a temporary password: it must choose its own before doing anything else */
  mustChangePassword: boolean;
  /** what this user may do: the role's defaults with their saved overrides applied (use hasPermission) */
  permissions: PermissionMap;
}
