"use client";

import { useCallback, useEffect, useState } from "react";
import { formatDateTime } from "@/lib/format";
import { useToast } from "@/components/Toast";
import { chooseFolder, downloadBackupFile, folderPermission, forgetFolder, getFolder, getLast, remindOn, runFolderBackup, saveBackupAs, setRemind, supportsFolder, supportsSaveAs, type FolderHandle } from "@/lib/deviceBackup";

const size = (n: number) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);

export default function DeviceBackupCard() {
  const toast = useToast();
  const [ready, setReady] = useState(false);
  const [folder, setFolder] = useState<FolderHandle | null>(null);
  const [last, setLast] = useState<{ date: string; at: string; path: string; bytes: number } | null>(null);
  const [remind, setRemindState] = useState(false);
  const [busy, setBusy] = useState("");
  const canFolder = ready && supportsFolder();

  const load = useCallback(async () => {
    setFolder(await getFolder());
    setLast(await getLast());
    setRemindState(remindOn());
    setReady(true);
  }, []);
  useEffect(() => {
    void load();
    window.addEventListener("optibill-device-backup", load);
    return () => window.removeEventListener("optibill-device-backup", load);
  }, [load]);

  async function pick() {
    setBusy("pick");
    try {
      const h = await chooseFolder();
      if (!h) return;
      if ((await folderPermission(h, true)) !== "granted") throw new Error("Permission to the folder was not given.");
      const r = await runFolderBackup(h); // a first backup straight away proves that it works
      toast.success(`Saved ${r.path}`);
    } catch (e) {
      toast.error((e as Error).message || "Could not use that folder. Choose another one (not Downloads or Desktop themselves).");
    } finally {
      setBusy("");
    }
  }
  async function now() {
    setBusy("now");
    try {
      if (folder) {
        if ((await folderPermission(folder, true)) !== "granted") throw new Error("Permission to the folder was not given.");
        const r = await runFolderBackup(folder);
        toast.success(`Saved ${r.path}`);
      } else {
        const r = await downloadBackupFile();
        toast.success(`Downloaded ${r.path}`);
      }
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy("");
    }
  }

  async function manual() {
    setBusy("manual");
    try {
      const r = await saveBackupAs();
      if (r) toast.success(r.viaPicker ? `Saved ${r.path}` : `Downloaded ${r.path} (see your browser's Downloads)`);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy("");
    }
  }

  if (!ready) return null;
  return (
    <div className="card space-y-3 p-4 sm:p-5">
      <div>
        <h2 className="font-semibold text-gray-900">Backup on this device</h2>
        <p className="text-xs text-gray-500">
          Besides the nightly e-mail, OptiBill can save the day&apos;s backup into a folder on this computer by itself, month by month. It is the same encrypted file, so it is only useful with your backup passphrase.
        </p>
      </div>

      {canFolder ? (
        <>
          <div className="rounded-lg border border-gray-200 bg-gray-50 p-3 text-sm">
            {folder ? (
              <>
                <p>
                  Folder: <b>{folder.name}</b>
                </p>
                <p className="mt-1 font-mono text-xs text-gray-500">{folder.name} / OptiBill Backups / {new Date().getFullYear()}-{String(new Date().getMonth() + 1).padStart(2, "0")} / optibill-backup-{new Date().getFullYear()}-{String(new Date().getMonth() + 1).padStart(2, "0")}-DD.optibackup</p>
              </>
            ) : (
              <p className="text-gray-600">No folder chosen on this device yet.</p>
            )}
            <p className="mt-2 text-xs text-gray-600">
              Last saved here: {last ? <b>{formatDateTime(new Date(last.at))} ({size(last.bytes)})</b> : "never"}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-primary" disabled={!!busy} onClick={() => void pick()}>
              {busy === "pick" ? "Saving…" : folder ? "Change folder" : "Choose backup folder"}
            </button>
            {folder && (
              <>
                <button type="button" className="btn-secondary" disabled={!!busy} onClick={() => void now()}>
                  {busy === "now" ? "Saving…" : "Save today's backup now"}
                </button>
                {supportsSaveAs() && (
                  <button type="button" className="btn-secondary" disabled={!!busy} onClick={() => void manual()}>
                    {busy === "manual" ? "Saving…" : "Manual backup: save to a folder I choose…"}
                  </button>
                )}
                <button type="button" className="btn-secondary" disabled={!!busy} onClick={() => void forgetFolder()}>
                  Stop on this device
                </button>
              </>
            )}
          </div>
          <ul className="list-disc space-y-1 pl-5 text-xs text-gray-500">
            <li>Choose (or create) a folder such as <b>OptiBill backup</b> in Documents. Chrome does not allow Downloads or Desktop themselves.</li>
            <li>When Chrome asks, choose <b>“Allow on every visit”</b>. Then the backup is saved without any click, the first time OptiBill is open each day.</li>
            <li>It works only while OptiBill is open in this browser: a computer that is switched off, or OptiBill never opened that day, saves nothing that day. The nightly e-mail still arrives.</li>
          </ul>
        </>
      ) : (
        <>
          <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
            This browser (phones, tablets, Firefox and Safari) cannot save into a folder by itself. Use Chrome or Edge on a computer for the automatic folder, or download the backup file here. The file name carries the date.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" className="btn-primary" disabled={!!busy} onClick={() => void now()}>
              {busy === "now" ? "Preparing…" : "Download today's backup"}
            </button>
            <label className="flex items-center gap-2 text-sm text-gray-700">
              <input type="checkbox" className="h-4 w-4" checked={remind} onChange={(e) => setRemind(e.target.checked)} />
              Remind me every day on this device
            </label>
          </div>
          {last && <p className="text-xs text-gray-500">Last downloaded here: {formatDateTime(new Date(last.at))}</p>}
        </>
      )}
    </div>
  );
}
