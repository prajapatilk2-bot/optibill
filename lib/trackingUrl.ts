/** Public order-tracking link. Uses NEXT_PUBLIC_APP_URL; falls back to the current site when it isn't set. */
export function trackingUrl(token: string): string {
  const base = process.env.NEXT_PUBLIC_APP_URL || (typeof window !== "undefined" ? window.location.origin : "");
  return `${base.replace(/\/+$/, "")}/track/${token}`;
}
