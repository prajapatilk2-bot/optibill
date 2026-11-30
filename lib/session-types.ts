import type { Role } from "@/lib/roles";

/** Shape of the logged-in user as passed to client components. */
export interface SessionUser {
  id: number;
  name: string;
  username: string;
  role: Role;
  subStoreId: number | null;
  subStoreName: string | null;
}
