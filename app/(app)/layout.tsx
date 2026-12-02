import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { COOKIE_NAME, verifyToken } from "@/lib/auth";
import { getSubscription, vendorWhatsappLink } from "@/lib/subscription";
import SubscriptionWarningBanner from "@/components/SubscriptionWarningBanner";
import AppShell from "@/components/AppShell";
import { getSessionUser } from "@/lib/session";
import { getShop } from "@/lib/shop";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  // Everything the layout needs is looked up together (not one after the other)
  const [user, subscription, login, main] = await Promise.all([
    getSessionUser(),
    getSubscription(),
    verifyToken(cookies().get(COOKIE_NAME)?.value), // its issue time identifies this login
    getShop(),
  ]);
  // Deactivated / removed user with a still-valid cookie: send to login (the flag avoids a redirect loop).
  if (!user) redirect("/login?expired=1");
  // A temporary password has to be replaced before anything else
  if (user.mustChangePassword) redirect("/change-password");
  // Suspended / expired subscription: the whole app is locked (the Master Admin is never locked out)
  const plan = user.role === "MASTER_ADMIN" ? null : subscription;
  if (plan?.blocked) redirect("/subscription-expired");
  return (
    <AppShell user={user} shop={main}>
      {plan?.warn && plan.daysLeft !== null && (
        <SubscriptionWarningBanner daysLeft={plan.daysLeft} loginKey={String(login?.iat ?? "")} whatsappUrl={vendorWhatsappLink(plan.shopName)} />
      )}
      {children}
    </AppShell>
  );
}
