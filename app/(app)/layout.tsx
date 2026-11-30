import { redirect } from "next/navigation";
import AppShell from "@/components/AppShell";
import { getSessionUser } from "@/lib/session";
import { getShop } from "@/lib/shop";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await getSessionUser();
  // Deactivated / removed user with a still-valid cookie: send to login (the flag avoids a redirect loop).
  if (!user) redirect("/login?expired=1");
  const shop = await getShop();
  return (
    <AppShell user={user} shop={shop}>
      {children}
    </AppShell>
  );
}
