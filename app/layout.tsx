import type { Metadata, Viewport } from "next";
import "./globals.css";
import { ToastProvider } from "@/components/Toast";
import ActionFeedback from "@/components/ActionFeedback";
import { getShop } from "@/lib/shop";
import { iconMetadata } from "@/lib/favicon";

// The tab icon and title come from Settings, so they can't be frozen at build time.
export const dynamic = "force-dynamic";

const base = (() => {
  try {
    return process.env.NEXT_PUBLIC_APP_URL?.startsWith("http") ? new URL(process.env.NEXT_PUBLIC_APP_URL) : null;
  } catch {
    return null;
  }
})();

export async function generateMetadata(): Promise<Metadata> {
  const shop = await getShop();
  return {
    ...(base ? { metadataBase: base } : {}), // absolute icon / share URLs when this deployment's address is known
    title: `${shop.shopName} — Billing`,
    description: "Billing, customers and prescriptions for an optical shop",
    manifest: "/api/manifest.json", // dynamic: the shop's own name and logo
    ...iconMetadata(shop),
    // The manifest is /api/manifest.json (lib/manifest.ts). iOS "Add to Home Screen" settings:
    appleWebApp: { capable: true, title: shop.shopAppIconVersion ? shop.shopName : "OptiBill", statusBarStyle: "default" },
  };
}

export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#4f46e5" };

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
