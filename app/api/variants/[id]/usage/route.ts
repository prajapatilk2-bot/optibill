import { handle, ok, parseId, HttpError } from "@/lib/http";
import { requireUser } from "@/lib/session";
import { variantUsage } from "@/lib/categoryDelete";

export const dynamic = "force-dynamic";

export const GET = handle(async (_req: Request, { params }: { params: { id: string } }) => {
  await requireUser("SUPER_ADMIN", "MANAGER");
  const u = await variantUsage(parseId(params.id));
  if (!u) throw new HttpError(404, "Variant not found");
  return ok(u);
});
