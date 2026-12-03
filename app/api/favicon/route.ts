import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

// PUBLIC (browsers ask for icons without a login): the shop's own app icon from Settings → Shop → App Icon, used as the favicon, the
// iOS home-screen icon and the installed-app icon. Without one it falls back to the OptiBill icon. The page links to
// /api/favicon?v=<version>, so a changed icon shows at once even though the image itself is cached for a day.
export async function GET() {
  const row = await prisma.shopSettings.findUnique({ where: { id: 1 }, select: { shopAppIcon: true } });
  const m = row?.shopAppIcon?.match(/^data:(image\/(?:png|jpeg));base64,([A-Za-z0-9+/=]+)$/);
  if (!m) {
    // no icon set: the OptiBill default (a short cache, so a newly uploaded icon is picked up soon)
    return new Response(null, { status: 307, headers: { Location: "/icon.png", "Cache-Control": "public, max-age=300" } });
  }
  return new Response(new Uint8Array(Buffer.from(m[2], "base64")), {
    headers: { "Content-Type": m[1], "Cache-Control": "public, max-age=86400" },
  });
}
