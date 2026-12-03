const origin = (u) => {
  try {
    return u ? new URL(u).origin : "";
  } catch {
    return "";
  }
};

// Browser-side connections: this app, plus the WhatsApp server and the vendor's master deployment when they are configured.
const connectSrc = ["'self'", origin(process.env.WHATSAPP_SERVER_URL), origin(process.env.LICENSE_SERVER_URL || process.env.MASTER_URL)].filter(Boolean).join(" ");

// Content-Security-Policy. 'unsafe-inline' / 'unsafe-eval' are needed by Next.js itself (its inline bootstrap scripts, and the PDF libraries).
const csp = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  `connect-src ${connectSrc}`,
  "frame-ancestors 'none'",
  "object-src 'self' blob:", // a generated bill PDF is opened from a blob: address
  "frame-src 'self' blob:",
  "base-uri 'self'",
].join("; ");

const securityHeaders = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-XSS-Protection", value: "1; mode=block" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // geolocation is allowed for this app itself ((self): the shop location button and the delivery distance); camera and microphone stay off
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(self)" },
  { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
  { key: "Content-Security-Policy", value: csp },
];

/** @type {import('next').NextConfig} */
const nextConfig = {
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
  // Short links for sharing
  async redirects() {
    return [
      { source: "/tos", destination: "/terms", permanent: true },
      { source: "/pp", destination: "/privacy", permanent: true },
    ];
  },
};
export default nextConfig;
