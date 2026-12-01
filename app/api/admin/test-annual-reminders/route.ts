import { handle, ok } from "@/lib/http";
import { requireUser } from "@/lib/session";
import { sendAnnualCheckupReminders } from "@/lib/annualReminders";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Master Admin: run the annual reminder job now, without waiting for the daily cron. This REALLY sends the WhatsApp messages to
// every customer who is due. { "dryRun": true } only counts who would get one.
export const POST = handle(async (req: Request) => {
  await requireUser("MASTER_ADMIN");
  let dryRun = false;
  try {
    dryRun = (await req.json())?.dryRun === true;
  } catch {}
  const r = await sendAnnualCheckupReminders({ dryRun });
  const message = r.skipped
    ? `Nothing sent: ${r.skipped}`
    : dryRun
      ? `${r.eligible} customer${r.eligible === 1 ? " is" : "s are"} due a reminder (nothing was sent)`
      : `Sent ${r.sent} reminder${r.sent === 1 ? "" : "s"}${r.failed ? `, ${r.failed} failed` : ""}${r.eligible > r.sent + r.failed ? `, ${r.eligible - r.sent - r.failed} left for the next run` : ""}`;
  return ok({ ...r, message });
});
