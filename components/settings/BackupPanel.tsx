"use client";

import { useState } from "react";
import useSWR from "swr";
import { api } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { useToast } from "@/components/Toast";

interface Run {
  id: number;
  trigger: "CRON" | "MANUAL" | "DOWNLOAD";
  status: "RUNNING" | "OK" | "FAILED";
  startedAt: string;
  bytes: number | null;
  rows: number | null;
  sentTo: string | null;
  error: string | null;
}
interface Status {
  emailReady: boolean;
  recipient: string | null;
  passphraseSource: "BACKUP_PASSPHRASE" | "JWT_SECRET" | null;
  cronReady: boolean;
  lastOkAt: string | null;
  runs: Run[];
}

const size = (n: number | null) => (n == null ? "" : n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);
const WHEN = { CRON: "Automatic", MANUAL: "Back up now", DOWNLOAD: "Download" } as const;

function Check({ ok, children }: { ok: boolean; children: React.ReactNode }) {
  return (
    <li className={`flex items-start gap-2 text-sm ${ok ? "text-gray-700" : "text-red-700"}`}>
      <span aria-hidden="true">{ok ? "✅" : "⚠️"}</span>
      <span>{children}</span>
    </li>
  );
}

/** Settings → Backups (owner): a daily encrypted copy of the whole database is e-mailed; this shows whether it is really working. */
export default function BackupPanel() {
  const toast = useToast();
  const { data, mutate } = useSWR<Status>("/api/backup/status");
  const [busy, setBusy] = useState<"run" | "download" | "">("");

  async function runNow() {
    setBusy("run");
    try {
      const r = await api<{ ok: boolean; sentTo?: string; rows?: number; error?: string }>("/api/backup/run", { method: "POST" });
      if (r.ok) toast.success(`Backup e-mailed to ${r.sentTo} (${r.rows} records)`);
      else toast.error(r.error ?? "Backup failed");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy("");
      void mutate();
    }
  }

  async function download() {
    setBusy("download");
    try {
      const res = await fetch("/api/backup/download", { cache: "no-store" });
      if (!res.ok) throw new Error((await res.json().catch(() => ({ error: "" }))).error || "Backup failed");
      const name = /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") ?? "")?.[1] ?? "optibill-backup.optibackup";
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement("a");
      a.href = url;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      toast.success(`Downloaded ${name}`);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy("");
      void mutate();
    }
  }

  const staleDays = data?.lastOkAt ? (Date.now() - new Date(data.lastOkAt).getTime()) / 86_400_000 : null;

  return (
    <div className="card space-y-4 p-4 sm:p-5">
      <div>
        <h2 className="font-semibold text-gray-900">Backups</h2>
        <p className="text-xs text-gray-500">
          Every night a complete, encrypted copy of your data (bills, customers, stock, memberships, users…) is e-mailed to the owner. Keep a few of the latest e-mails: they are your safety net if the database is ever lost or damaged.
        </p>
      </div>

      {!data ? (
        <p className="text-sm text-gray-500">Loading…</p>
      ) : (
        <>
          <ul className="space-y-1.5">
            <Check ok={data.cronReady}>
              {data.cronReady ? "Nightly schedule is on (about 2:00 AM)." : <>Nightly schedule is <b>OFF</b>: add <code>CRON_SECRET</code> (any long random text) in Vercel → Settings → Environment Variables, then redeploy.</>}
            </Check>
            <Check ok={data.emailReady}>{data.emailReady ? "E-mail sending is set up." : <>E-mail is <b>not set up</b> (<code>RESEND_API_KEY</code> or SMTP settings), so backups can't be sent. You can still download them below.</>}</Check>
            <Check ok={!!data.recipient}>{data.recipient ? <>Backups go to <b>{data.recipient}</b>.</> : <>No e-mail address to send to: add an e-mail to the owner's login, or set <code>BACKUP_EMAIL</code>.</>}</Check>
            <Check ok={data.passphraseSource === "BACKUP_PASSPHRASE"}>
              {data.passphraseSource === "BACKUP_PASSPHRASE"
                ? "Encrypted with your own backup passphrase."
                : data.passphraseSource === "JWT_SECRET"
                  ? <>Encrypted with your app secret (<code>JWT_SECRET</code>). Better: set your own <code>BACKUP_PASSPHRASE</code> in Vercel and write it down somewhere safe. Without the passphrase a backup can't be opened.</>
                  : <>No passphrase available: set <code>BACKUP_PASSPHRASE</code> in Vercel.</>}
            </Check>
            <Check ok={data.lastOkAt != null && (staleDays ?? 99) < 2}>
              {data.lastOkAt ? <>Last successful backup: <b>{formatDateTime(data.lastOkAt)}</b>.</> : "No successful backup yet: press “Back up now” to test it."}
              {staleDays != null && staleDays >= 2 ? " That is more than 2 days ago: check the list below." : ""}
            </Check>
          </ul>

          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-primary" disabled={busy !== ""} onClick={runNow}>{busy === "run" ? "Backing up…" : "Back up now (e-mail me)"}</button>
            <button type="button" className="btn-secondary" disabled={busy !== ""} onClick={download}>{busy === "download" ? "Preparing…" : "Download backup file"}</button>
          </div>

          {data.runs.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="text-gray-500">
                  <tr><th className="py-1 pr-3">When</th><th className="pr-3">Type</th><th className="pr-3">Result</th><th className="pr-3">Size</th><th>Records</th></tr>
                </thead>
                <tbody>
                  {data.runs.map((r) => (
                    <tr key={r.id} className="border-t border-gray-100 align-top">
                      <td className="py-1 pr-3 whitespace-nowrap">{formatDateTime(r.startedAt)}</td>
                      <td className="pr-3">{WHEN[r.trigger]}</td>
                      <td className={`pr-3 ${r.status === "OK" ? "text-green-700" : r.status === "FAILED" ? "text-red-700" : "text-gray-500"}`}>
                        {r.status === "OK" ? "✓ Done" : r.status === "FAILED" ? `✗ ${r.error ?? "Failed"}` : "Running…"}
                      </td>
                      <td className="pr-3 whitespace-nowrap">{size(r.bytes)}</td>
                      <td>{r.rows ?? ""}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  );
}
