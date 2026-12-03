import type { MetadataRoute } from 'next'
import { getShop } from '@/lib/shop'
import { shopAppIconUrl } from '@/lib/favicon'

// Served at /manifest.webmanifest: makes the app installable from Chrome / Edge / Safari on PC, tablet and phone.
// It follows Settings: with the shop's own app icon uploaded, the installed app shows the shop's name and logo (otherwise OptiBill).
export const dynamic = 'force-dynamic'

export default async function manifest(): Promise<MetadataRoute.Manifest> {
  const shop = await getShop()
  const branded = !!shop.shopAppIconVersion
  const name = branded ? shop.shopName : 'OptiBill — Optical Shop Software'
  const shortName = branded ? shop.shopName.trim().split(/\s+/)[0] || 'OptiBill' : 'OptiBill'
  // The shop's icon is listed as "any" only: a maskable icon would be cropped by the phone, cutting the logo
  const icons: MetadataRoute.Manifest['icons'] = branded
    ? [
        { src: shopAppIconUrl(shop.shopAppIconVersion!), sizes: '192x192', type: 'image/png', purpose: 'any' },
        { src: shopAppIconUrl(shop.shopAppIconVersion!), sizes: '512x512', type: 'image/png', purpose: 'any' },
      ]
    : [
        // Each icon is listed for "any" and for "maskable" (Next's types don't accept the combined "any maskable")
        { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
        { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
        { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
        { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      ]
  return {
    name,
    short_name: shortName,
    description: 'Billing software for optical shops',
    start_url: '/dashboard',
    display: 'standalone',
    background_color: '#ffffff',
    theme_color: '#4f46e5', // the app's primary (indigo) brand colour
    orientation: 'any',
    icons,
    shortcuts: [
      { name: 'New Bill', short_name: 'Bill', url: '/billing/new', description: 'Create a new bill' },
      { name: 'Customers', short_name: 'Customers', url: '/customers', description: 'View customers' },
      { name: 'Dashboard', short_name: 'Home', url: '/dashboard', description: 'Open dashboard' },
    ],
  }
}
