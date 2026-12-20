"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toDateStr } from "@/lib/dates";
import { downloadBackupFile, folderPermission, getFolder, getLast, remindOn, runFolderBackup, supportsFolder } from "@/lib/deviceBackup";

// Owner only. Once a day, the first time OptiBill is open on this device, the day's backup is saved into the folder the owner chose
// (see lib/deviceBackup.ts). Normally it is silent. It only shows a bar when the browser needs a click (permission to the folder
// expires when Chrome is restarted unless the owner picked "Allow on every visit") or when something went wrong.
export default function DeviceBackupRunner() {
  const [bar, setBar] = useState<null | { kind: "allow" | "download" | "error"; text: string }>(null);
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const lastTry = useRef(0);

  const check = useCallback(async () => {
    if (running.current || document.visibilityState !== "visible") return;
    try {
      const last = await getLast();
      if (last?.date === toDateStr()) return setBar(null); // today's copy is already on this device
      if (Date.now() - lastTry.current < 20 * 60_000) return; // a failed try is repeated after 20 minutes, not in a loop
      if (supportsFolder()) {
        const h = await getFolder();
        if (!h) return; // no folder chosen on this device: nothing to do
        const p = await folderPermission(h);
        if (p === "granted") {
          running.current = true;
          lastTry.current = Date.now();
          try {
            await runFolderBackup(h);
            setBar(null);
          } catch (e) {
            setBar({ kind: "error", text: `Today's backup could not be saved to your folder: ${(e as Error).message}` });
          } finally {
            running.current = false;
          }
        } else {
          setBar({ kind: "allow", text: "Today's backup is ready to be saved to your backup folder. Chrome needs one click to allow it." });
        }
      } else if (remindOn()) {
        setBar({ kind: "download", text: "Download today's OptiBill backup to this device." });
      }
    } catch {
      /* private mode / storage unavailable: no device backup */
    }
  }, []);

  useEffect(() => {
    void check();
    const t = setInterval(() => void check(), 30 * 60_000);
    const onVis = () => void check();
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("optibill-device-backup", onVis);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("optibill-device-backup", onVis);
    };
  }, [check]);

  if (!bar) return null;

  async function act() {
    setBusy(true);
    running.current = true;
    try {
      if (bar?.kind === "download") await downloadBackupFile();
      else {
        const h = await getFolder();
        if (!h) throw new Error("No backup folder is chosen. Choose one in Settings → Export & Backup.");
        if ((await folderPermission(h, true)) !== "granted") throw new Error("Permission to the folder was not given.");
        await runFolderBackup(h);
      }
      setBar(null);
    } catch (e) {
      lastTry.current = Date.now();
      setBar({ kind: "error", text: `Backup failed: ${(e as Error).message}` });
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  return (
    <div className={`no-print mb-3 flex flex-wrap items-center gap-2 rounded-xl border px-3 py-2 text-sm ${bar.kind === "error" ? "border-red-200 bg-red-50 text-red-800" : "border-indigo-200 bg-indigo-50 text-indigo-900"}`} role="status">
      <span aria-hidden="true">💾</span>
      <span className="min-w-0 flex-1">{bar.text}</span>
      <button type="button" className="btn-primary py-1.5 text-sm" disabled={busy} onClick={() => void act()}>
        {busy ? "Saving…" : bar.kind === "error" ? "Try again" : bar.kind === "download" ? "Download" : "Allow & back up"}
      </button>
    </div>
  );
}
