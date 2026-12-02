import { handle, ok } from "@/lib/http";
import { requireUser } from "@/lib/session";

export const dynamic = "force-dynamic";

// The shop's licence key (the LICENSE_KEY environment variable of this deployment), for the shop owner to see in Settings → Shop.
// It is unique per deployment: it is the proof of purchase, and the vendor can spot (and suspend) a duplicate use of it.
// Owner only, and not part of the shop data every user receives. null = none set (e.g. the vendor's own deployment).
export const GET = handle(async () => {
  await requireUser("SUPER_ADMIN");
  return ok({ licenseKey: (process.env.LICENSE_KEY ?? "").trim() || null });
});
