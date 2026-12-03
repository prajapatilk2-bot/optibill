import { getShop } from "@/lib/shop";

/** The web app manifest for this deployment: the shop's name and its own icon (Settings → Shop → App Icon), else OptiBill's. */
export async function buildManifest() {
  const shop = await getShop();
  const v = shop.shopAppIconVersion;
  const branded = !!v;
  const name = branded ? shop.shopName : "OptiBill — Optical Shop Software";
  const shortName = branded ? shop.shopName.trim().split(/\s+/)[0] || "OptiBill" : "OptiBill";
  // /api/favicon?size=… is a square PNG with the logo inside a safe margin, so it is fine as a maskable icon too (a phone's round / squircle mask never cuts the logo)
  const icon = (size: 192 | 512) => (branded ? `/api/favicon?size=${size}&v=${v}` : `/icon-${size}.png`);
  return {
    name,
    short_name: shortName,
    description: "Billing software for optical shops",
    start_url: "/dashboard",
    display: "standalone" as const,
    background_color: "#4F46E5",
    theme_color: "#4F46E5",
    orientation: "any" as const,
    icons: [
      { src: icon(192), sizes: "192x192", type: "image/png", purpose: "any maskable" },
      { src: icon(512), sizes: "512x512", type: "image/png", purpose: "any maskable" },
    ],
    shortcuts: [
      { name: "New Bill", short_name: "Bill", url: "/billing/new", description: "Create a new bill" },
      { name: "Customers", short_name: "Customers", url: "/customers", description: "View customers" },
      { name: "Dashboard", short_name: "Home", url: "/dashboard", description: "Open dashboard" },
    ],
  };
}
