"use client";

import { useCallback, useMemo, useState } from "react";
import { ConfirmDialog } from "@/components/ui";
import { useToast } from "@/components/Toast";

// Bulk select + bulk delete for the list screens: a checkbox column (shown on hover, or always once something is ticked, and always on
// phones where there is no hover), "select all on this page" in the header, and a floating bar with Delete selected / Cancel.

export interface BulkState {
  selected: Set<string>;
  any: boolean;
  has: (id: string | number) => boolean;
  toggle: (id: string | number) => void;
  setMany: (ids: (string | number)[], on: boolean) => void;
  clear: () => void;
}

export function useBulk(): BulkState {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const toggle = useCallback((id: string | number) => {
    setSelected((cur) => {
      const n = new Set(cur);
      const k = String(id);
      if (n.has(k)) n.delete(k);
      else n.add(k);
      return n;
    });
  }, []);
  const setMany = useCallback((ids: (string | number)[], on: boolean) => {
    setSelected((cur) => {
      const n = new Set(cur);
      for (const id of ids) (on ? n.add(String(id)) : n.delete(String(id)));
      return n;
    });
  }, []);
  const clear = useCallback(() => setSelected(new Set()), []);
  return useMemo(() => ({ selected, any: selected.size > 0, has: (id) => selected.has(String(id)), toggle, setMany, clear }), [selected, toggle, setMany, clear]);
}

/** The checkbox of one row. Put the row (<tr> / <li>) in a `group` so it appears on hover. */
export function RowCheck({ bulk, id, label }: { bulk: BulkState; id: string | number; label: string }) {
  return (
    <input
      type="checkbox"
      className={`h-4 w-4 shrink-0 cursor-pointer rounded border-gray-300 accent-indigo-600 transition-opacity focus:opacity-100 ${bulk.any || bulk.has(id) ? "opacity-100" : "opacity-100 md:opacity-0 md:group-hover:opacity-100"}`}
      checked={bulk.has(id)}
      onChange={() => bulk.toggle(id)}
      onClick={(e) => e.stopPropagation()}
      aria-label={`Select ${label}`}
    />
  );
}

/** "Select all on this page" */
export function HeaderCheck({ bulk, ids }: { bulk: BulkState; ids: (string | number)[] }) {
  const all = ids.length > 0 && ids.every((i) => bulk.has(i));
  const some = !all && ids.some((i) => bulk.has(i));
  return (
    <input
      type="checkbox"
      className="h-4 w-4 cursor-pointer rounded border-gray-300 accent-indigo-600"
      checked={all}
      ref={(el) => {
        if (el) el.indeterminate = some;
      }}
      onChange={(e) => bulk.setMany(ids, e.target.checked)}
      aria-label="Select all on this page"
    />
  );
}

/** The floating bar (only while something is ticked) and its confirmation. `onDelete` gets the ticked ids and does the deleting. */
export function BulkBar({ bulk, noun, onDelete, recoverable = true, note }: { bulk: BulkState; noun: string; onDelete: (ids: string[]) => Promise<void>; recoverable?: boolean; note?: string }) {
  const toast = useToast();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const n = bulk.selected.size;
  if (n === 0 && !asking) return null;
  async function run() {
    setBusy(true);
    try {
      await onDelete([...bulk.selected]);
      bulk.clear();
      setAsking(false);
    } catch (e) {
      toast.error((e as Error).message);
      setAsking(false);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      {n > 0 && (
        <div className="no-print fixed bottom-20 left-1/2 z-50 flex -translate-x-1/2 items-center gap-3 rounded-full border border-gray-200 bg-white px-4 py-2 shadow-xl md:bottom-4" role="region" aria-label="Bulk actions">
          <span className="text-sm font-semibold text-gray-800">{n} selected</span>
          <button type="button" className="rounded-full bg-red-600 px-4 py-1.5 text-sm font-semibold text-white hover:bg-red-700" onClick={() => setAsking(true)}>Delete selected</button>
          <button type="button" className="rounded-full px-3 py-1.5 text-sm font-medium text-gray-600 hover:bg-gray-100" onClick={bulk.clear}>Cancel</button>
        </div>
      )}
      {asking && (
        <ConfirmDialog
          title={`Delete ${n} ${n === 1 ? noun : `${noun}s`}?`}
          message={`Delete ${n} ${n === 1 ? "item" : "items"}? This cannot be undone.${recoverable ? " (They go to the Recycle Bin and can be restored there for 30 days.)" : ""}${note ? ` ${note}` : ""}`}
          confirmLabel="Delete"
          busy={busy}
          onConfirm={run}
          onCancel={() => setAsking(false)}
        />
      )}
    </>
  );
}

/** Calls DELETE <url> with { ids } and reports the outcome: a toast, and an error when nothing could be deleted. */
export async function bulkDeleteRequest(url: string, ids: string[], extra: Record<string, unknown> = {}): Promise<{ deleted: number; failed?: { id: string; reason: string }[] }> {
  const res = await fetch(url, { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids, ...extra }) });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.error || "Could not delete");
  return data;
}
