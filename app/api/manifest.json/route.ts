import { buildManifest } from "@/lib/manifest";

export const dynamic = "force-dynamic";

// PUBLIC (a browser fetches the manifest without cookies): GET /api/manifest.json, the manifest the pages link to. It follows Settings, so
// "Add to Home Screen" gets the shop's name and logo.
export async function GET() {
  return new Response(JSON.stringify(await buildManifest()), { headers: { "Content-Type": "application/manifest+json", "Cache-Control": "public, max-age=300, s-maxage=300" } });
}
