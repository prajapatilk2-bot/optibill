"use client";
// Saves the daily backup into a folder on THIS computer (Chrome / Edge on a PC, Mac or Chromebook), month by month:
//     <chosen folder>/OptiBill Backups/2026-12/optibill-backup-2026-12-21.optibackup
// The owner picks the folder ONCE; the browser remembers it (the folder handle is kept in this browser's IndexedDB) and OptiBill then writes the
// day's file by itself, the first time OptiBill is open each day. The file is the same encrypted backup as the e-mailed one (/api/backup/download).
// Phones, tablets, Firefox and Safari cannot write into a folder from a web page: there the app offers a one-tap "download today's backup" instead.
import { toDateStr } from "@/lib/dates";

// the browser's File System Access API (not in every TypeScript version's DOM types)
interface DirHandle {
  name: string;
  getDirectoryHandle(name: string, o?: { create?: boolean }): Promise<DirHandle>;
  getFileHandle(name: string, o?: { create?: boolean }): Promise<{ createWritable(): Promise<{ write(d: BufferSource): Promise<void>; close(): Promise<void> }>; getFile(): Promise<File> }>;
  queryPermission?(o: { mode: "readwrite" }): Promise<"granted" | "prompt" | "denied">;
  requestPermission?(o: { mode: "readwrite" }): Promise<"granted" | "prompt" | "denied">;
}
export type FolderHandle = DirHandle;

export const supportsFolder = (): boolean => typeof window !== "undefined" && window.isSecureContext && "showDirectoryPicker" in window;

// ---- the little key/value store (IndexedDB) that remembers the folder and the last run on this device
const DB = "optibill-device-backup";
function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore("kv");
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function kvGet<T>(key: string): Promise<T | null> {
  try {
    const db = await open();
    return await new Promise<T | null>((resolve, reject) => {
      const r = db.transaction("kv").objectStore("kv").get(key);
      r.onsuccess = () => resolve((r.result as T) ?? null);
      r.onerror = () => reject(r.error);
    });
  } catch {
    return null;
  }
}
async function kvSet(key: string, value: unknown): Promise<void> {
  const db = await open();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction("kv", "readwrite");
    tx.objectStore("kv").put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
async function kvDel(key: string): Promise<void> {
  try {
    const db = await open();
    await new Promise<void>((resolve) => {
      const tx = db.transaction("kv", "readwrite");
      tx.objectStore("kv").delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    /* nothing to forget */
  }
}

export const changed = () => window.dispatchEvent(new Event("optibill-device-backup"));

export const getFolder = () => kvGet<DirHandle>("folder");
export const getLast = () => kvGet<{ date: string; at: string; path: string; bytes: number }>("last");

/** Opens the browser's folder picker; the chosen folder is remembered. Returns null when the person cancels. */
export async function chooseFolder(): Promise<DirHandle | null> {
  try {
    const pick = (window as unknown as { showDirectoryPicker: (o: object) => Promise<DirHandle> }).showDirectoryPicker;
    const h = await pick.call(window, { id: "optibill-backups", mode: "readwrite" });
    await kvSet("folder", h);
    changed();
    return h;
  } catch (e) {
    if ((e as Error).name === "AbortError") return null;
    throw e;
  }
}
export async function forgetFolder() {
  await kvDel("folder");
  changed();
}

/** "granted" = it can write now; "prompt" = the browser must ask (needs a click); "denied" */
export async function folderPermission(h: DirHandle, ask = false): Promise<"granted" | "prompt" | "denied"> {
  try {
    const cur = (await h.queryPermission?.({ mode: "readwrite" })) ?? "prompt";
    if (cur === "granted" || !ask) return cur;
    return (await h.requestPermission?.({ mode: "readwrite" })) ?? "denied"; // only works inside a click
  } catch {
    return "denied";
  }
}

/** Gets today's backup from the server (the same encrypted file that is e-mailed). */
async function fetchBackup(): Promise<{ bytes: Uint8Array; name: string }> {
  const res = await fetch("/api/backup/download", { cache: "no-store", credentials: "same-origin" });
  if (!res.ok) throw new Error((await res.json().catch(() => ({ error: "" }))).error || `The backup could not be made (error ${res.status})`);
  const name = /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") ?? "")?.[1] ?? `optibill-backup-${toDateStr()}.optibackup`;
  const bytes = new Uint8Array(await res.arrayBuffer());
  const want = Number(res.headers.get("Content-Length"));
  if (bytes.length < 100 || (want > 0 && want !== bytes.length)) throw new Error("The backup download was cut short. Try again.");
  return { bytes, name };
}

/** Writes today's backup into <folder>/OptiBill Backups/YYYY-MM/. An existing file of the same day is replaced only once the new one is complete. */
export async function runFolderBackup(h: DirHandle): Promise<{ path: string; bytes: number }> {
  if ((await folderPermission(h)) !== "granted") throw new Error("OptiBill is not allowed to write to that folder right now.");
  const { bytes, name } = await fetchBackup();
  const month = toDateStr().slice(0, 7);
  const root = await h.getDirectoryHandle("OptiBill Backups", { create: true });
  const dir = await root.getDirectoryHandle(month, { create: true });
  const file = await dir.getFileHandle(name, { create: true });
  const w = await file.createWritable(); // writes to a temporary copy: the old file stays untouched until close() succeeds
  await w.write(bytes as unknown as BufferSource);
  await w.close();
  if ((await file.getFile()).size !== bytes.length) throw new Error("The file was not saved completely. Check that the disk has free space.");
  const path = `OptiBill Backups/${month}/${name}`;
  await kvSet("last", { date: toDateStr(), at: new Date().toISOString(), path, bytes: bytes.length });
  changed();
  return { path, bytes: bytes.length };
}

/** For phones / tablets / other browsers: an ordinary download (the file name carries the date). Must be called from a click. */
export async function downloadBackupFile(): Promise<{ path: string; bytes: number }> {
  const { bytes, name } = await fetchBackup();
  const url = URL.createObjectURL(new Blob([bytes as unknown as BlobPart], { type: "application/octet-stream" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
  await kvSet("last", { date: toDateStr(), at: new Date().toISOString(), path: name, bytes: bytes.length });
  changed();
  return { path: name, bytes: bytes.length };
}

/** Where the browser lets us ask "save as…" (Chrome / Edge on a computer): the owner picks ANY folder each time, e.g. a separate "OptiBill manual backups" folder or a USB drive. */
export const supportsSaveAs = (): boolean => typeof window !== "undefined" && window.isSecureContext && "showSaveFilePicker" in window;

/**
 * Manual backup: today's file, saved wherever the owner chooses (a separate folder). Must be called from a click.
 * Browsers without a folder picker (phones, Firefox, Safari) get an ordinary download instead, into the browser's own downloads folder.
 * Returns null when the owner closed the picker without saving.
 */
export async function saveBackupAs(): Promise<{ path: string; bytes: number; viaPicker: boolean } | null> {
  if (!supportsSaveAs()) {
    const r = await downloadBackupFile();
    return { ...r, viaPicker: false };
  }
  // the picker must open straight from the click, so the (slow) backup is requested only after the owner has chosen where to put it
  const stamp = `optibill-manual-backup-${toDateStr()}.optibackup`;
  let handle: { name: string; createWritable(): Promise<{ write(d: BufferSource): Promise<void>; close(): Promise<void> }>; getFile(): Promise<File> };
  try {
    handle = await (window as unknown as { showSaveFilePicker(o: unknown): Promise<typeof handle> }).showSaveFilePicker({
      suggestedName: stamp,
      startIn: "documents",
      types: [{ description: "OptiBill backup", accept: { "application/octet-stream": [".optibackup"] } }],
    });
  } catch (e) {
    if ((e as Error).name === "AbortError") return null; // closed the window: nothing to do
    throw e;
  }
  const { bytes } = await fetchBackup();
  const w = await handle.createWritable();
  await w.write(bytes as unknown as BufferSource);
  await w.close();
  if ((await handle.getFile()).size !== bytes.length) throw new Error("The file was not saved completely. Check that the disk has free space.");
  await kvSet("last", { date: toDateStr(), at: new Date().toISOString(), path: handle.name, bytes: bytes.length });
  changed();
  return { path: handle.name, bytes: bytes.length, viaPicker: true };
}

// "remind me every day to download a backup" (devices that cannot save into a folder)
export const remindOn = () => typeof localStorage !== "undefined" && localStorage.getItem("optibill-backup-remind") === "1";
export function setRemind(on: boolean) {
  try {
    if (on) localStorage.setItem("optibill-backup-remind", "1");
    else localStorage.removeItem("optibill-backup-remind");
  } catch {
    /* private mode: nothing to remember */
  }
  changed();
}
