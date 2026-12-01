import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/session";

export const dynamic = "force-dynamic";

// Super Admin / Manager only (Master Admin included); staff go back to the dashboard. The APIs enforce this too.
const ALLOWED = ["MASTER_ADMIN", "SUPER_ADMIN", "MANAGER"];

export default async function Layout({ children }: { children: React.ReactNode }) {
  const user = await getSessionUser();
  if (!user || !ALLOWED.includes(user.role)) redirect("/dashboard");
  return <>{children}</>;
}
