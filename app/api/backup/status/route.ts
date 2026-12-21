import { handle, ok } from "@/lib/http";
import { requireUser } from "@/lib/session";
import { prisma } from "@/lib/db";
import { emailConfigured } from "@/lib/email";
import { backupPassphrase, backupRecipient } from "@/lib/backup";

export const dynamic = "force-dynamic";

const mask = (e: string) => e.replace(/^(.{2}).*(@.*)$/, "$1***$2");

// GET /api/backup/status — Settings -> Backups (owner only): recent runs + what is missing for the automatic backup to work
export const GET = handle(async () => {
  await requireUser("SUPER_ADMIN");
  const runs = await prisma.backupRun.findMany({ orderBy: { id: "desc" }, take: 10 });
  const lastOk = await prisma.backupRun.findFirst({ where: { status: "OK", trigger: { in: ["CRON", "MANUAL"] } }, orderBy: { id: "desc" }, select: { finishedAt: true } });
  const to = await backupRecipient();
  const chosen = !!(await prisma.shopSettings.findUnique({ where: { id: 1 }, select: { backupEmail: true } }))?.backupEmail?.trim();
  const stale = Date.now() - 10 * 60_000; // a run still "RUNNING" after 10 minutes died
  return ok({
    emailReady: emailConfigured(),
    recipient: to ? mask(to) : null,
    recipientFull: to, // the owner is the only one who can see this route
    recipientChosen: !!chosen,
    passphraseSource: backupPassphrase()?.source ?? null,
    cronReady: !!process.env.CRON_SECRET,
    lastOkAt: lastOk?.finishedAt ?? null,
    runs: runs.map((r) => ({ ...r, status: r.status === "RUNNING" && r.startedAt.getTime() < stale ? "FAILED" : r.status, error: r.status === "RUNNING" && r.startedAt.getTime() < stale ? "Did not finish" : r.error })),
  });
});
