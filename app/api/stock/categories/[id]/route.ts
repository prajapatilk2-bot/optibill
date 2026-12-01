// DELETE /api/stock/categories/[id]: same as DELETE /api/categories/[id] (soft delete, Super Admin / Manager).
export { DELETE } from "@/app/api/categories/[id]/route";

export const dynamic = "force-dynamic";
