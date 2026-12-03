import { buildManifest } from "@/lib/manifest";

export const dynamic = "force-dynamic";

// The old manifest address (apps installed earlier still ask for it): the same content as /api/manifest.json, which the pages now link.
export async function GET() {
  return new Response(JSON.stringify(await buildManifest()), { headers: { "Content-Type": "application/manifest+json", "Cache-Control": "public, max-age=300" } });
}
