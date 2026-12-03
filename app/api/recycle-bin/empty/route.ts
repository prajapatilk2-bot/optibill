import { handle, ok, HttpError } from "@/lib/http";
import { requirePermission } from "@/lib/session";
import { checkOwnPassword } from "@/lib/passwordGuard";
import { purgeAll } from "@/lib/recycleBin";
import { readBody, passwordOnlySchema } from "@/lib/schemas";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Empty Bin: removes everything for good. Super Admin only, and the caller must type their password again: { password }. */
export const POST = handle(async (req: Request) => {
  const user = await requirePermission("permanent_delete");
  const { password } = await readBody(req, passwordOnlySchema);
  if (!(await checkOwnPassword(user.id, password))) throw new HttpError(403, "Wrong password");
  const r = await purgeAll();
  console.log(`[recycle-bin] emptied by user ${user.id}: ${r.done} removed, ${r.skipped.length} kept`);
  return ok(r);
});
