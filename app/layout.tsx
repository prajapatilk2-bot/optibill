import type { Metadata, Viewport } from "next";
import "./globals.css";
import { ToastProvider } from "@/components/Toast";
import ActionFeedback from "@/components/ActionFeedback";
import { getShop } from "@/lib/shop";
import { getSessionUser } from "@/lib/session";
import { prisma } from "@/lib/db";
import { iconMetadata } from "@/lib/favicon";

// The tab icon and title come from Settings, so they can't be frozen at build time.
export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const [shop, user] = await Promise.all([getShop(), getSessionUser()]);
  let name = shop.shopName;
  let branchFavicon: string | null = null;
  // Branch staff see their own branch's name and favicon
  if (user?.subStoreId) {
    const sub = await prisma.subStore.findUnique({ where: { id: user.subStoreId }, select: { name: true, faviconBase64: true } });
    if (sub) {
      name = sub.name;
      branchFavicon = sub.faviconBase64;
    }
  }
  return {
    title: `${name} — Billing`,
    description: "Billing, customers and prescriptions for an optical shop",
    ...iconMetadata(branchFavicon, shop.favicon),
    // The web app manifest (app/manifest.ts) is linked automatically. iOS "Add to Home Screen" settings:
    appleWebApp: { capable: true, title: "OptiBill", statusBarStyle: "default" },
  };
}

export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#2563eb" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <ToastProvider>{children}</ToastProvider>
        <ActionFeedback />
        {/* Registers the service worker, which is what lets Chrome offer "Install app" */}
        <script
          dangerouslySetInnerHTML={{
            __html: `
    if ('serviceWorker' in navigator) {
      window.addEventListener('load', function() {
        navigator.serviceWorker.register('/sw.js');
      });
    }
  `,
          }}
        />
      </body>
    </html>
  );
}
