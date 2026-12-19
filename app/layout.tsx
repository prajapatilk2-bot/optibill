import type { Metadata, Viewport } from "next";
import "./globals.css";
import { ToastProvider } from "@/components/Toast";
import ActionFeedback from "@/components/ActionFeedback";

export const metadata: Metadata = {
  title: "OptiBill — Billing",
  description: "Billing, customers and prescriptions for an optical shop",
  manifest: "/api/manifest.json",
  appleWebApp: { capable: true, title: "OptiBill", statusBarStyle: "default" },
};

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
