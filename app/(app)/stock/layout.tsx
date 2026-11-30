import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/session";
import { canManageStock } from "@/lib/roles";

export const dynamic = "force-dynamic";

export default async function Layout({ children }: { children: React.ReactNode }) {
  const user = await getSessionUser();
  if (!user || !canManageStock(user.role)) redirect("/dashboard");
  return <>{children}</>;
}
