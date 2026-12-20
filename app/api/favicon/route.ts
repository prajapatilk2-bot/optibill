import sharp from "sharp";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const SIZES = [180, 192, 512];

// PUBLIC (browsers ask for icons without a login): the shop's own app icon from Settings → Shop → App Icon, used as the favicon, the iOS
// home-screen icon and the installed-app icon. The page links to /api/favicon?size=192&v=<version>, so a changed icon shows at once.
//  - ?size=192 | 512 (180 for iOS): a SQUARE PNG of exactly that size. The logo is fitted inside the middle 80% on a white square, so the
//    phone's icon mask (round, squircle) never cuts it and a wide or tall logo is not stretched.
//  - no size: the uploaded image as it is.
//  - no icon uploaded: the OptiBill icon (/icon-192.png or /icon-512.png).
export async function GET(req: Request) {
  const raw = Number(new URL(req.url).searchParams.get("size"));
  const size = SIZES.includes(raw) ? raw : null;
  const row = await prisma.shopSettings.findUnique({ where: { id: 1 }, select: { shopAppIcon: true } });
  const m = row?.shopAppIcon?.match(/^data:(image\/(?:png|jpeg));base64,([A-Za-z0-9+/=]+)$/);
  if (!m) return new Response(null, { status: 307, headers: { Location: size === 512 ? "/icon-512.png" : size ? "/icon-192.png" : "/icon.png", "Cache-Control": "public, max-age=300, s-maxage=300" } });
  const bytes = Buffer.from(m[2], "base64");
  const cache = "public, max-age=86400, s-maxage=86400"; // s-maxage: Vercel keeps it too, so other devices / link previews do not read the icon from the database (a changed icon has a new ?v= address)
  if (!size) return new Response(new Uint8Array(bytes), { headers: { "Content-Type": m[1], "Cache-Control": cache } });
  try {
    const inner = Math.round(size * 0.8);
    const logo = await sharp(bytes).rotate().resize(inner, inner, { fit: "contain", background: { r: 255, g: 255, b: 255, alpha: 0 } }).png().toBuffer();
    const png = await sharp({ create: { width: size, height: size, channels: 4, background: { r: 255, g: 255, b: 255, alpha: 1 } } })
      .composite([{ input: logo, gravity: "centre" }])
      .png()
      .toBuffer();
    return new Response(new Uint8Array(png), { headers: { "Content-Type": "image/png", "Cache-Control": cache } });
  } catch {
    return new Response(null, { status: 307, headers: { Location: size === 512 ? "/icon-512.png" : "/icon-192.png", "Cache-Control": "public, max-age=300, s-maxage=300" } }); // an unreadable image: the default icon
  }
}
