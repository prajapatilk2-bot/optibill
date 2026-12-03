import type { Metadata } from "next";

// Default tab icon (a pair of glasses) used until a favicon is uploaded in Settings.
const DEFAULT_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#4f46e5"/><g fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round"><circle cx="19" cy="35" r="10"/><circle cx="45" cy="35" r="10"/><path d="M29 34q3-4 6 0"/><path d="M9 33 5 24M55 33l4-9"/></g></svg>`;
export const DEFAULT_FAVICON = `data:image/svg+xml,${encodeURIComponent(DEFAULT_SVG)}`;

/** The shop's own app icon (Settings → Shop → App Icon), served by /api/favicon. The version busts the browser's 24-hour cache after a change. */
export const shopAppIconUrl = (version: number) => `/api/favicon?v=${version}`;

/**
 * Next.js metadata for the browser tab and the home-screen icon. With an app icon uploaded, that is the favicon and the iOS
 * home-screen icon (`<link rel="icon">` / `<link rel="apple-touch-icon">` point at /api/favicon). Otherwise the uploaded
 * favicon, or the default glasses icon, and the OptiBill PNG for iOS.
 */
export function iconMetadata(shop: { favicon?: string | null; shopAppIconVersion?: number | null }): Pick<Metadata, "icons"> {
  if (shop.shopAppIconVersion) {
    const icon = shopAppIconUrl(shop.shopAppIconVersion);
    // the home-screen icon is the square, padded 192px version (an iPhone does not like a wide or transparent logo)
    return { icons: { icon, shortcut: icon, apple: `/api/favicon?size=192&v=${shop.shopAppIconVersion}` } };
  }
  const icon = shop.favicon || DEFAULT_FAVICON;
  // iOS home-screen icon: the PNG app icon (iOS ignores data-URL icons)
  return { icons: { icon, shortcut: icon, apple: "/icon-192.png" } };
}
