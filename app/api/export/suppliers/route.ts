import { handle } from "@/lib/http";
import { requireUser } from "@/lib/session";
import { EXPORTS, csvResponse, stamp } from "@/lib/export";

export const dynamic = "force-dynamic";

// CSV download, straight from the database. Super Admin only.
export const GET = handle(async () => {
  await requireUser("SUPER_ADMIN");
  const e = EXPORTS.suppliers;
  return csvResponse(await e.build(), `${e.file}-${stamp()}.csv`);
});
