import type { MetadataRoute } from 'next'

// Served at /manifest.webmanifest — makes OptiBill installable from Chrome / Edge / Safari on PC, tablet and phone.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'OptiBill — Optical Shop Software',
    short_name: 'OptiBill',
    description: 'Billing software for optical shops',
    start_url: '/dashboard',
    display: 'standalone',
    background_color: '#ffffff',
    theme_color: '#2563eb',
    orientation: 'any',
    // Each icon is listed for "any" and for "maskable" (Next's types don't accept the combined "any maskable")
    icons: [
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
    shortcuts: [
      { name: 'New Bill', short_name: 'Bill', url: '/billing/new', description: 'Create a new bill' },
      { name: 'Customers', short_name: 'Customers', url: '/customers', description: 'View customers' },
      { name: 'Dashboard', short_name: 'Home', url: '/dashboard', description: 'Open dashboard' },
    ],
  }
}
