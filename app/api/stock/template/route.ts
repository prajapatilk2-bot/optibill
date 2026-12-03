import { handle } from "@/lib/http";
import { requirePermission } from "@/lib/session";
import { stockTemplateBuffer } from "@/lib/stockImport";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// GET /api/stock/template -> stock-import-template.xlsx (header row, two example rows and a note)
export const GET = handle(async () => {
  await requirePermission("edit_stock");
  return new Response(new Uint8Array(stockTemplateBuffer()), {
    headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": 'attachment; filename="stock-import-template.xlsx"', "Cache-Control": "no-store" },
  });
});
