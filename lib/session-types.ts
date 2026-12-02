import type { Role } from "@/lib/roles";

/** Shape of the logged-in user as passed to client components. */
export interface SessionUser {
  id: number;
  name: string;
  username: string;
  role: Role;
  /** a new account with a temporary password: it must choose its own before doing anything else */
  mustChangePassword: boolean;
}
