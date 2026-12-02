import JSZip from "jszip";
import { handle } from "@/lib/http";
import { requirePermission } from "@/lib/session";
import { EXPORTS, stamp } from "@/lib/export";

export const dynamic = "force-dynamic";

// All four CSVs in one ZIP. Super Admin only.
export const GET = handle(async () => {
  await requirePermission("export_data");
  const zip = new JSZip();
  const files = await Promise.all(Object.values(EXPORTS).map(async (e) => [e.file, await e.build()] as const));
  for (const [name, csv] of files) zip.file(`${name}.csv`, csv);
  const body = await zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
  return new Response(body, {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="optibill-export-${stamp()}.zip"`,
      "Cache-Control": "no-store",
    },
  });
});
