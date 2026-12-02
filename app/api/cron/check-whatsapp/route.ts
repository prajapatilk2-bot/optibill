import crypto from "crypto";
import { handle, ok, HttpError } from "@/lib/http";
import { currentWhatsappState } from "@/lib/whatsappState";
import { pruneNotifications } from "@/lib/whatsappAlerts";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/** Vercel Cron sends "Authorization: Bearer <CRON_SECRET>". Without CRON_SECRET set, the route stays closed. */
function authorized(req: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const given = Buffer.from(req.headers.get("authorization") ?? "");
  const want = Buffer.from(`Bearer ${secret}`);
  return given.length === want.length && crypto.timingSafeEqual(given, want);
}

// Runs daily (vercel.json; Hobby allows nothing more often; the dashboard re-checks every 2 minutes while open): checks the WhatsApp session. currentWhatsappState() also writes the notification when the
// state changed (connected -> disconnected, disconnected -> connected; never twice for the same change).
export const GET = handle(async (req: Request) => {
  if (!authorized(req)) throw new HttpError(401, "Unauthorized");
  const state = await currentWhatsappState(true);
  const pruned = await pruneNotifications();
  console.log(`[whatsapp] check: ${state.status}${pruned ? `, ${pruned} old notifications removed` : ""}`);
  return ok({ status: state.status, connected: state.connected, pruned });
});
