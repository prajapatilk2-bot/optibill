// DELETE /api/settings/users/[id]: remove a Manager / Staff account (same rules and handler as /api/users/[id]:
// Super Admin only, never yourself or another Super Admin).
export { DELETE } from "@/app/api/users/[id]/route";

export const dynamic = "force-dynamic";
