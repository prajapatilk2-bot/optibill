import { handle, ok } from "@/lib/http";
import { requireUser } from "@/lib/session";
import { rateLimit } from "@/lib/rateLimit";
import { runEmailBackup } from "@/lib/backup";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// POST /api/backup/run — "Back up now": makes a backup and e-mails it (owner only)
export const POST = handle(async (req: Request) => {
  const user = await requireUser("SUPER_ADMIN");
  rateLimit(req, "backup-run", 6, 3_600_000, user.id);
  const r = await runEmailBackup("MANUAL");
  return ok(r, r.ok ? 200 : 502);
});
