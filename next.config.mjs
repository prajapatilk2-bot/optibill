/** @type {import('next').NextConfig} */
const nextConfig = {
  // Short links for sharing
  async redirects() {
    return [
      { source: "/tos", destination: "/terms", permanent: true },
      { source: "/pp", destination: "/privacy", permanent: true },
    ];
  },
};
export default nextConfig;
