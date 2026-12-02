import { handle, ok } from "@/lib/http";
import { requireUser } from "@/lib/session";
import { restoreAll } from "@/lib/recycleBin";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Puts everything in the bin back. Items that can't come back (e.g. a name that is taken now) stay in the bin and are listed in `skipped`. */
export const POST = handle(async () => {
  await requireUser("SUPER_ADMIN", "MANAGER");
  return ok(await restoreAll());
});
