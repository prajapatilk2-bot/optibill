"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import useSWR from "swr";
import { api, qs } from "@/lib/api";
import { useDebounce } from "@/hooks/useDebounce";
import { todayStr } from "@/lib/format";
import { APP_TIMEZONE } from "@/lib/dates";
import { hasPermission } from "@/lib/permissions";
import { useUser } from "@/components/SessionContext";
import { useToast } from "@/components/Toast";
import PasswordConfirmModal from "@/components/PasswordConfirmModal";
import { ConfirmDialog, EmptyState, PageHeader, SearchInput } from "@/components/ui";
import { RowsSkeleton } from "@/components/Skeleton";
import type { BinItem, BinType } from "@/lib/recycleBin";

interface BinData {
  groups: Record<BinType, BinItem[]>;
  total: number;
  retentionDays: number;
  canDeleteForever: boolean;
}

const GROUPS: { key: BinType; icon: string; one: string; many: string }[] = [
  { key: "customer", icon: "👤", one: "Customer", many: "Customers" },
  { key: "bill", icon: "🧾", one: "Bill", many: "Bills" },
  { key: "prescription", icon: "👁️", one: "Prescription", many: "Prescriptions" },
  { key: "stock", icon: "📦", one: "Stock", many: "Stock" },
  { key: "supplier", icon: "🚚", one: "Supplier", many: "Suppliers" },
  { key: "purchase", icon: "🛒", one: "Purchase", many: "Purchases" },
  { key: "category", icon: "🏷️", one: "Category", many: "Categories" },
  { key: "subcategory", icon: "🏷️", one: "Sub-category", many: "Sub-categories" },
  { key: "variant", icon: "🏷️", one: "Variant", many: "Variants" },
];

const TYPE_FILTERS: { key: string; label: string; types: BinType[] }[] = [
  { key: "all", label: "All", types: [] },
  { key: "customer", label: "Customers", types: ["customer"] },
  { key: "bill", label: "Bills", types: ["bill"] },
  { key: "prescription", label: "Prescriptions", types: ["prescription"] },
  { key: "stock", label: "Stock", types: ["stock"] },
  { key: "supplier", label: "Suppliers", types: ["supplier"] },
  { key: "purchase", label: "Purchases", types: ["purchase"] },
  { key: "category", label: "Categories", types: ["category", "subcategory", "variant"] },
];

const DATE_FILTERS = [
  { key: "all", label: "All", days: 0 },
  { key: "today", label: "Today", days: 1 },
  { key: "7", label: "Last 7 days", days: 7 },
  { key: "30", label: "Last 30 days", days: 30 },
] as const;

/** YYYY-MM-DD, `back` days before `day` (calendar arithmetic only, no time zones involved). */
function daysBefore(day: string, back: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - back);
  return d.toISOString().slice(0, 10);
}

/** "2 Dec 2026, 11:30 am" in the shop's time zone */
function deletedWhen(iso: string): string {
  const d = new Date(iso);
  const date = d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: APP_TIMEZONE });
  const time = d.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: APP_TIMEZONE });
  return `${date}, ${time}`;
}

export default function RecycleBinPage() {
  const user = useUser();
  const router = useRouter();
  const toast = useToast();
  const owner = hasPermission(user, "permanent_delete"); // permanent deletion / "Empty Recycle Bin"

  // ---- password gate: unlocked for this browser tab only (sessionStorage, never localStorage)
  const lockKey = `optibill-recycle-bin:${user.id}`;
  const [unlocked, setUnlocked] = useState<boolean | null>(null);
  useEffect(() => {
    try {
      setUnlocked(sessionStorage.getItem(lockKey) === "1");
    } catch {
      setUnlocked(false);
    }
  }, [lockKey]);
  async function unlock(password: string) {
    const r = await api<{ valid: boolean }>("/api/auth/verify-password", { method: "POST", json: { password } });
    if (!r.valid) throw new Error("Incorrect password");
    try {
      sessionStorage.setItem(lockKey, "1");
    } catch {
      /* the page still opens; it just asks again next time */
    }
    setUnlocked(true);
  }
  function lock() {
    try {
      sessionStorage.removeItem(lockKey);
    } catch {}
    router.push("/dashboard");
  }

  // ---- filters
  const [typeKey, setTypeKey] = useState("all");
  const [dateKey, setDateKey] = useState<(typeof DATE_FILTERS)[number]["key"]>("all");
  const [search, setSearch] = useState("");
  const q = useDebounce(search, 300);
  const today = todayStr();
  const days = DATE_FILTERS.find((d) => d.key === dateKey)!.days;
  const types = TYPE_FILTERS.find((t) => t.key === typeKey)!.types;
  const key = unlocked ? `/api/recycle-bin${qs({ type: types.join(","), from: days ? daysBefore(today, days - 1) : "", to: days ? today : "", q })}` : null;
  const { data, error, mutate } = useSWR<BinData>(key);
  const { data: everything, mutate: mutateAll } = useSWR<BinData>(unlocked ? "/api/recycle-bin" : null); // the whole bin: for the "Restore All" / "Empty Bin" counts
  useEffect(() => {
    if (error) toast.error((error as Error).message);
  }, [error, toast]);
  const refresh = useCallback(() => Promise.all([mutate(), mutateAll()]), [mutate, mutateAll]);

  // ---- actions
  const [busy, setBusy] = useState<string | null>(null); // "<type>:<id>" of the row being worked on
  const [forever, setForever] = useState<BinItem | null>(null);
  const [restoreAllAsk, setRestoreAllAsk] = useState(false);
  const [emptyAsk, setEmptyAsk] = useState(false);

  async function restore(it: BinItem) {
    setBusy(`${it.type}:${it.id}`);
    try {
      await api("/api/recycle-bin/restore", { method: "POST", json: { type: it.type, id: it.id } });
      toast.success(`Restored: ${it.label}`);
      await refresh();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(null);
    }
  }
  async function deleteForever() {
    const it = forever;
    if (!it) return;
    setBusy(`${it.type}:${it.id}`);
    try {
      await api("/api/recycle-bin/permanent", { method: "DELETE", json: { type: it.type, id: it.id } });
      toast.success(`Deleted forever: ${it.label}`);
      await refresh();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(null);
      setForever(null);
    }
  }
  async function restoreEverything() {
    setBusy("all");
    try {
      const r = await api<{ done: number; skipped: { label: string; reason: string }[] }>("/api/recycle-bin/restore-all", { method: "POST" });
      if (r.skipped.length > 0) toast.warning(`Restored ${r.done}. ${r.skipped.length} could not come back: ${r.skipped[0].reason}`);
      else toast.success(`Restored ${r.done} item${r.done === 1 ? "" : "s"}`);
      await refresh();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(null);
      setRestoreAllAsk(false);
    }
  }
  async function emptyBin(password: string) {
    try {
      const r = await api<{ done: number; skipped: { reason: string }[] }>("/api/recycle-bin/empty", { method: "POST", json: { password } });
      setEmptyAsk(false);
      if (r.skipped.length > 0) toast.warning(`Deleted ${r.done}. ${r.skipped.length} kept because past records still use them.`);
      else toast.success(`Recycle Bin emptied (${r.done} deleted)`);
      await refresh();
    } catch (e) {
      throw new Error(/wrong password|incorrect/i.test((e as Error).message) ? "Incorrect password" : (e as Error).message); // stays in the dialog
    }
  }

  // ---- render
  if (unlocked === null) return <RowsSkeleton rows={4} cols={3} />;
  if (!unlocked) {
    return (
      <>
        <PageHeader title="Recycle Bin" />
        <p className="text-sm text-gray-600">The Recycle Bin is locked.</p>
        <PasswordConfirmModal title="Enter your password to access Recycle Bin" hint="Deleted items can be restored or removed for good here, so please confirm it is you." onConfirm={unlock} onCancel={() => router.push("/dashboard")} />
      </>
    );
  }

  const total = data?.total ?? 0;
  const allCount = everything?.total ?? 0;
  const filtered = typeKey !== "all" || dateKey !== "all" || q.trim() !== "";
  const retention = data?.retentionDays ?? 30;

  return (
    <>
      <PageHeader title="Recycle Bin">
        <button type="button" className="btn-secondary" onClick={lock}>🔒 Lock</button>
        <button type="button" className="btn-secondary" disabled={allCount === 0 || busy === "all"} onClick={() => setRestoreAllAsk(true)}>↩️ Restore All{allCount > 0 ? ` (${allCount})` : ""}</button>
        {owner && (
          <button type="button" className="btn-danger" disabled={allCount === 0} onClick={() => setEmptyAsk(true)}>🗑️ Empty Bin</button>
        )}
      </PageHeader>

      {/* Filters */}
      <section className="card mb-4 space-y-3 p-3 sm:p-4" aria-label="Filters">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Type">
          {TYPE_FILTERS.map((t) => (
            <button key={t.key} type="button" aria-pressed={typeKey === t.key} onClick={() => setTypeKey(t.key)} className={`min-h-[40px] rounded-full px-3.5 text-sm font-medium ${typeKey === t.key ? "bg-indigo-600 text-white" : "bg-gray-100 text-gray-700 hover:bg-gray-200"}`}>
              {t.label}
            </button>
          ))}
        </div>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="flex flex-wrap gap-2" role="group" aria-label="Deleted">
            {DATE_FILTERS.map((d) => (
              <button key={d.key} type="button" aria-pressed={dateKey === d.key} onClick={() => setDateKey(d.key)} className={`min-h-[36px] rounded-lg px-3 text-sm font-medium ${dateKey === d.key ? "bg-gray-800 text-white" : "bg-gray-100 text-gray-700 hover:bg-gray-200"}`}>
                {d.label}
              </button>
            ))}
          </div>
          <div className="sm:ml-auto sm:w-72">
            <SearchInput value={search} onChange={setSearch} placeholder="Search deleted items…" />
          </div>
        </div>
      </section>

      {!data ? (
        <RowsSkeleton rows={5} cols={3} />
      ) : total === 0 ? (
        <EmptyState icon="🗑️" title={filtered ? "Nothing matches" : "The Recycle Bin is empty"} hint={filtered ? "Try another type, date or search." : "Deleted items will wait here so you can bring them back."} />
      ) : (
        <div className="space-y-5">
          {GROUPS.filter((g) => data.groups[g.key].length > 0).map((g) => (
            <section key={g.key} aria-label={g.many}>
              <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-gray-500">{g.icon} {g.many} ({data.groups[g.key].length})</h2>
              <ul className="card divide-y divide-gray-100">
                {data.groups[g.key].map((it) => {
                  const rowBusy = busy === `${it.type}:${it.id}`;
                  return (
                    <li key={`${it.type}:${it.id}`} className="flex flex-col gap-2 p-3 sm:flex-row sm:items-center sm:justify-between sm:p-4">
                      <div className="min-w-0">
                        <p className="truncate font-medium text-gray-900"><span aria-hidden="true">{g.icon}</span> <span className="text-xs font-semibold uppercase text-gray-500">{g.one}</span> · {it.label}</p>
                        {it.detail && <p className="truncate text-sm text-gray-600">{it.detail}</p>}
                        <p className="text-xs text-gray-500">Deleted {deletedWhen(it.deletedAt)}</p>
                      </div>
                      <div className="flex shrink-0 gap-2">
                        <button type="button" className="btn-secondary" disabled={rowBusy} onClick={() => restore(it)}>{rowBusy ? "Please wait…" : "↩️ Restore"}</button>
                        {data.canDeleteForever && (
                          <button type="button" className="btn border border-red-600 bg-white text-red-600 hover:bg-red-50" disabled={rowBusy} onClick={() => setForever(it)}>🗑️ Delete Forever</button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      )}

      <p className="mt-6 text-center text-xs text-gray-500">Items are automatically permanently deleted after {retention} days</p>

      {forever && (
        <ConfirmDialog
          title="Delete forever?"
          message={`"${forever.label}" will be permanently deleted. This cannot be undone.`}
          confirmLabel="Delete Forever"
          busy={busy === `${forever.type}:${forever.id}`}
          onConfirm={deleteForever}
          onCancel={() => setForever(null)}
        />
      )}
      {restoreAllAsk && (
        <ConfirmDialog
          title="Restore everything?"
          message={`All ${allCount} item${allCount === 1 ? "" : "s"} in the Recycle Bin${filtered ? " (not only the ones shown)" : ""} will be put back.`}
          confirmLabel="Restore All"
          busy={busy === "all"}
          onConfirm={restoreEverything}
          onCancel={() => setRestoreAllAsk(false)}
        />
      )}
      {emptyAsk && (
        <PasswordConfirmModal
          title="Empty the Recycle Bin?"
          hint={`This permanently deletes all ${allCount} item${allCount === 1 ? "" : "s"}${filtered ? " (not only the ones shown)" : ""}. It cannot be undone. Enter your password to continue.`}
          onConfirm={emptyBin}
          onCancel={() => setEmptyAsk(false)}
        />
      )}
    </>
  );
}
