import { redirect } from "next/navigation";
import AppShell from "@/components/AppShell";
import { getSessionUser } from "@/lib/session";
import { getShop } from "@/lib/shop";
import { prisma } from "@/lib/db";
import { resolveBranding, subStoreBrandingSelect } from "@/lib/branding";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await getSessionUser();
  // Deactivated / removed user with a still-valid cookie: send to login (the flag avoids a redirect loop).
  if (!user) redirect("/login?expired=1");
  const main = await getShop();
  // Branch staff work under their branch's own branding (sidebar logo + name); bills carry their own branding anyway.
  const sub = user.subStoreId ? await prisma.subStore.findUnique({ where: { id: user.subStoreId }, select: subStoreBrandingSelect }) : null;
  return (
    <AppShell user={user} shop={resolveBranding(main, sub)}>
      {children}
    </AppShell>
  );
}
