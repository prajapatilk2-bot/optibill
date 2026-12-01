import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/session";

export const dynamic = "force-dynamic";

// /admin: the vendor's client panel. Master Admin only (the API enforces this too).
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const user = await getSessionUser();
  if (!user || user.role !== "MASTER_ADMIN") redirect("/dashboard");
  return <>{children}</>;
}
