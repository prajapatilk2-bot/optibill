import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/session";

export const dynamic = "force-dynamic";

const ALLOWED = ["MASTER_ADMIN", "SUPER_ADMIN", "MANAGER"];

export default async function Layout({ children }: { children: React.ReactNode }) {
  const user = await getSessionUser();
  if (!user || !ALLOWED.includes(user.role)) redirect("/dashboard");
  return <>{children}</>;
}
