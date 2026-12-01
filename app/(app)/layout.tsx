import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { COOKIE_NAME, verifyToken } from "@/lib/auth";
import { getSubscription, vendorWhatsappLink } from "@/lib/subscription";
import SubscriptionWarningBanner from "@/components/SubscriptionWarningBanner";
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
  // Suspended / expired subscription: the whole app is locked (the Master Admin is never locked out)
  const plan = user.role === "MASTER_ADMIN" ? null : await getSubscription();
  if (plan?.blocked) redirect("/subscription-expired");
  const login = await verifyToken(cookies().get(COOKIE_NAME)?.value); // its issue time identifies this login
  const main = await getShop();
  // Branch staff work under their branch's own branding (sidebar logo + name); bills carry their own branding anyway.
  const sub = user.subStoreId ? await prisma.subStore.findUnique({ where: { id: user.subStoreId }, select: subStoreBrandingSelect }) : null;
  return (
    <AppShell user={user} shop={resolveBranding(main, sub)}>
      {plan?.warn && plan.daysLeft !== null && (
        <SubscriptionWarningBanner daysLeft={plan.daysLeft} loginKey={String(login?.iat ?? "")} whatsappUrl={vendorWhatsappLink(plan.shopName)} />
      )}
      {children}
    </AppShell>
  );
}
