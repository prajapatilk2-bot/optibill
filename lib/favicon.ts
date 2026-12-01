import type { Metadata } from "next";

// Default tab icon (a pair of glasses) used until a favicon is uploaded in Settings.
const DEFAULT_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#4f46e5"/><g fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round"><circle cx="19" cy="35" r="10"/><circle cx="45" cy="35" r="10"/><path d="M29 34q3-4 6 0"/><path d="M9 33 5 24M55 33l4-9"/></g></svg>`;
export const DEFAULT_FAVICON = `data:image/svg+xml,${encodeURIComponent(DEFAULT_SVG)}`;

/** Next.js metadata for the browser tab: the uploaded favicon (branch first, then main shop) or the default icon. */
export function iconMetadata(...candidates: (string | null | undefined)[]): Pick<Metadata, "icons"> {
  const icon = candidates.find((c) => !!c) || DEFAULT_FAVICON;
  // iOS home-screen icon: the PNG app icon (iOS ignores data-URL icons)
  return { icons: { icon, shortcut: icon, apple: "/icon-192.png" } };
}
