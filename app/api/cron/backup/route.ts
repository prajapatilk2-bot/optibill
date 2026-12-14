import crypto from "crypto";
import { handle, ok, HttpError } from "@/lib/http";
import { runEmailBackup } from "@/lib/backup";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Vercel Cron sends "Authorization: Bearer <CRON_SECRET>". Without CRON_SECRET set, the route stays closed. */
function authorized(req: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const given = Buffer.from(req.headers.get("authorization") ?? "");
  const want = Buffer.from(`Bearer ${secret}`);
  return given.length === want.length && crypto.timingSafeEqual(given, want);
}

// Runs daily (vercel.json): an encrypted copy of the whole database is e-mailed to the owner.
export const GET = handle(async (req: Request) => {
  if (!authorized(req)) throw new HttpError(401, "Unauthorized");
  const r = await runEmailBackup("CRON");
  return ok({ ok: r.ok, rows: r.rows ?? 0, bytes: r.bytes ?? 0, error: r.error ?? null });
});
