import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { getShop } from "@/lib/shop";
import { toDateStr } from "@/lib/dates";
import { SOFT_DELETE_MODELS } from "@/lib/softDelete";
import { emailConfigured, sendEmail } from "@/lib/email";
import { createNotification } from "@/lib/whatsappAlerts";
import { packBackup, type BackupRow, type BackupTables } from "@/lib/backupFormat";

// Full database backup: every table (found from the Prisma schema itself, so tables added later are included automatically),
// read in ONE consistent snapshot, compressed, encrypted and e-mailed to the owner. Restore: scripts/restore-backup.ts.

/** Tables that are not worth keeping: short-lived codes and the backup log itself. */
const SKIP = new Set(["OtpChallenge", "BackupRun"]);
/** Largest file we will e-mail (providers cap an e-mail at about 25-40 MB). A bigger one can still be downloaded in Settings. */
export const MAX_EMAIL_BYTES = 15 * 1024 * 1024; // e-mail turns an attachment into ~4/3 its size: 15 MB stays under Gmail's 25 MB limit
const PAGE = 2000;

const lcFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

/** The passphrase the file is encrypted with: BACKUP_PASSPHRASE if set, otherwise the app's JWT_SECRET. */
export function backupPassphrase(): { value: string; source: "BACKUP_PASSPHRASE" | "JWT_SECRET" } | null {
  const own = process.env.BACKUP_PASSPHRASE?.trim();
  if (own) return { value: own, source: "BACKUP_PASSPHRASE" };
  const jwt = process.env.JWT_SECRET?.trim();
  return jwt ? { value: jwt, source: "JWT_SECRET" } : null;
}

/** Where the backup is e-mailed: the address the owner typed in Settings → Backups, else BACKUP_EMAIL, else the owner's login e-mail, else ADMIN_EMAIL. */
export async function backupRecipient(): Promise<string | null> {
  const chosen = (await prisma.shopSettings.findUnique({ where: { id: 1 }, select: { backupEmail: true } }))?.backupEmail?.trim();
  if (chosen) return chosen;
  const fromEnv = process.env.BACKUP_EMAIL?.trim();
  if (fromEnv) return fromEnv;
  const owner = await prisma.user.findFirst({ where: { role: "SUPER_ADMIN", isActive: true, email: { not: null } }, orderBy: { id: "asc" }, select: { email: true } });
  return owner?.email ?? process.env.ADMIN_EMAIL?.trim() ?? null;
}

type Delegate = { findMany: (args: Record<string, unknown>) => Promise<BackupRow[]> };

/** Reads every table inside one repeatable-read transaction: the copy is a single moment in time, never half old and half new. */
export async function readAllTables(): Promise<BackupTables> {
  const models = Prisma.dmmf?.datamodel?.models;
  if (!models || models.length < 10 || !["Bill", "Customer", "User"].every((n) => models.some((m) => m.name === n))) {
    throw new Error("Could not read the list of tables from Prisma: refusing to make an empty backup");
  }
  return prisma.$transaction(
    async (tx) => {
      const out: BackupTables = {};
      for (const m of models) {
        if (SKIP.has(m.name)) continue;
        const delegate = (tx as unknown as Record<string, Delegate>)[lcFirst(m.name)];
        // the app's client hides Recycle-Bin rows from every read; a backup must keep them (their bill items etc. point at them)
        const all = (SOFT_DELETE_MODELS as readonly string[]).includes(m.name) ? { where: { deletedAt: undefined } } : {};
        if (!delegate) throw new Error(`No table access for ${m.name}`);
        const idField = m.fields.find((f) => f.isId && (f.type === "Int" || f.type === "String"));
        const rows: BackupRow[] = [];
        if (idField && m.fields.filter((f) => f.isId).length === 1) {
          let cursor: unknown = undefined;
          for (;;) {
            const page: BackupRow[] = await delegate.findMany({ ...all, take: PAGE, orderBy: { [idField.name]: "asc" }, ...(cursor !== undefined ? { cursor: { [idField.name]: cursor }, skip: 1 } : {}) });
            rows.push(...page);
            if (page.length < PAGE) break;
            cursor = page[page.length - 1][idField.name];
          }
        } else rows.push(...(await delegate.findMany({ ...all })));
        out[m.name] = rows;
      }
      return out;
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, maxWait: 10_000, timeout: 35_000 }
  );
}

export interface BackupBuild {
  file: Buffer;
  filename: string;
  tables: number;
  rows: number;
}

export async function buildBackup(): Promise<BackupBuild> {
  const pass = backupPassphrase();
  if (!pass) throw new Error("No passphrase to encrypt the backup with: set BACKUP_PASSPHRASE (or JWT_SECRET) in the environment");
  const tables = await readAllTables();
  const { file, meta } = packBackup(tables, pass.value);
  const rows = Object.values(meta.counts).reduce((s, n) => s + n, 0);
  return { file, filename: `optibill-backup-${toDateStr()}.optibackup`, tables: Object.keys(meta.counts).length, rows };
}

const mb = (n: number) => `${(n / 1024 / 1024).toFixed(n < 1024 * 1024 ? 2 : 1)} MB`;

async function finish(id: number, data: Prisma.BackupRunUpdateInput) {
  await prisma.backupRun.update({ where: { id }, data: { finishedAt: new Date(), ...data } }).catch(() => {});
  // keep the log short
  const old = await prisma.backupRun.findMany({ orderBy: { id: "desc" }, skip: 90, select: { id: true } }).catch(() => []);
  if (old.length) await prisma.backupRun.deleteMany({ where: { id: { in: old.map((o) => o.id) } } }).catch(() => {});
}

export interface BackupResult {
  ok: boolean;
  bytes?: number;
  rows?: number;
  tables?: number;
  sentTo?: string;
  error?: string;
}

/** Makes a backup and e-mails it. Every run is logged; a failed automatic run also raises a notification in the app. */
export async function runEmailBackup(trigger: "CRON" | "MANUAL"): Promise<BackupResult> {
  // an earlier run that never finished (the server was stopped mid-way) is marked failed, and the owner is told about it
  const dead = await prisma.backupRun.findMany({ where: { status: "RUNNING", startedAt: { lt: new Date(Date.now() - 10 * 60_000) } }, select: { id: true, trigger: true } }).catch(() => []);
  for (const d of dead) {
    await prisma.backupRun.update({ where: { id: d.id }, data: { status: "FAILED", finishedAt: new Date(), error: "Did not finish (the server stopped before it was done)" } }).catch(() => {});
    if (d.trigger === "CRON") await createNotification("BACKUP_FAILED", "An earlier automatic backup did not finish.").catch(() => {});
  }
  const run = await prisma.backupRun.create({ data: { trigger }, select: { id: true } });
  const fail = async (error: string): Promise<BackupResult> => {
    await finish(run.id, { status: "FAILED", error: error.slice(0, 500) });
    if (trigger === "CRON") await createNotification("BACKUP_FAILED", `The automatic backup failed: ${error.slice(0, 200)}`).catch(() => {});
    console.error(`[backup] FAILED (${trigger}): ${error}`);
    return { ok: false, error };
  };
  try {
    if (!emailConfigured()) return await fail("E-mail is not set up on this server (RESEND_API_KEY or SMTP settings), so the backup can't be sent. Use \"Download backup\" in Settings.");
    const to = await backupRecipient();
    if (!to) return await fail("No e-mail address to send the backup to. Set BACKUP_EMAIL, or add an e-mail to the owner's login.");
    const b = await buildBackup();
    if (b.file.length > MAX_EMAIL_BYTES) return await fail(`The backup is ${mb(b.file.length)}, too large to e-mail. Use "Download backup" in Settings.`);
    const shop = await getShop();
    const sent = await sendEmail({
      to,
      subject: `OptiBill backup - ${shop.shopName} - ${toDateStr()} (${mb(b.file.length)})`,
      text: `Your OptiBill backup is attached (${b.rows} records from ${b.tables} tables, ${mb(b.file.length)}).\n\nIt is encrypted: it can only be opened with the backup passphrase (BACKUP_PASSPHRASE on your server, or your JWT_SECRET if that was never set). Keep this e-mail safe, keep a few of the latest ones, and never share the file or the passphrase.\n\nTo restore it into an empty database, run: npx tsx scripts/restore-backup.ts <file>`,
      html: `<p>Your OptiBill backup is attached (<b>${b.rows}</b> records from ${b.tables} tables, ${mb(b.file.length)}).</p><p>It is <b>encrypted</b>: it can only be opened with the backup passphrase (<code>BACKUP_PASSPHRASE</code> on your server, or your <code>JWT_SECRET</code> if that was never set). Keep this e-mail safe, keep a few of the latest ones, and never share the file or the passphrase.</p><p>To restore it into an empty database, run: <code>npx tsx scripts/restore-backup.ts &lt;file&gt;</code></p>`,
      attachments: [{ filename: b.filename, content: b.file }],
    });
    if (!sent.ok) return await fail(`The e-mail could not be sent: ${sent.error}`);
    await finish(run.id, { status: "OK", bytes: b.file.length, tables: b.tables, rows: b.rows, sentTo: to });
    console.log(`[backup] OK (${trigger}): ${b.rows} records, ${mb(b.file.length)} -> ${to}`);
    return { ok: true, bytes: b.file.length, rows: b.rows, tables: b.tables, sentTo: to };
  } catch (e) {
    return await fail(e instanceof Error ? e.message : String(e));
  }
}

/** For the Settings "Download backup" button: builds the file and logs it. */
export async function runDownloadBackup(): Promise<BackupBuild> {
  const run = await prisma.backupRun.create({ data: { trigger: "DOWNLOAD" }, select: { id: true } });
  try {
    const b = await buildBackup();
    await finish(run.id, { status: "OK", bytes: b.file.length, tables: b.tables, rows: b.rows });
    return b;
  } catch (e) {
    await finish(run.id, { status: "FAILED", error: (e instanceof Error ? e.message : String(e)).slice(0, 500) });
    throw e;
  }
}
