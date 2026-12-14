import { handle } from "@/lib/http";
import { requireUser } from "@/lib/session";
import { rateLimit } from "@/lib/rateLimit";
import { runDownloadBackup } from "@/lib/backup";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// GET /api/backup/download — the same encrypted backup file, downloaded instead of e-mailed (owner only)
export const GET = handle(async (req: Request) => {
  const user = await requireUser("SUPER_ADMIN");
  rateLimit(req, "backup-download", 6, 3_600_000, user.id);
  const b = await runDownloadBackup();
  // streamed in pieces: Vercel limits a one-piece response to 4.5 MB, a streamed one can be larger
  const bytes = new Uint8Array(b.file);
  const STEP = 256 * 1024;
  let at = 0;
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (at >= bytes.length) return controller.close();
      controller.enqueue(bytes.subarray(at, at + STEP));
      at += STEP;
    },
  });
  return new Response(body, {
    headers: { "Content-Length": String(bytes.length), "Content-Type": "application/octet-stream", "Content-Disposition": `attachment; filename="${b.filename}"`, "Cache-Control": "no-store" },
  });
});
