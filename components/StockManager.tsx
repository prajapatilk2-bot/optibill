"use client";

import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";
import { STOCK_REASONS, stockState } from "@/lib/stock";
import { formatDateTime } from "@/lib/format";
import type { Category } from "@/lib/types";
import { EmptyState, Modal, Spinner } from "@/components/ui";
import { useToast } from "@/components/Toast";

interface Adjustment {
  id: number;
  previousStock: number;
  newStock: number;
  reason: string | null;
  userName: string;
  createdAt: string;
}

/** Everything one category row can do: toggle tracking, +/-, set an exact number, change the alert level. */
function useStockActions(category: Category, onChange: (c: Category) => void) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState(String(category.currentStock));
  const [alertDraft, setAlertDraft] = useState(String(category.lowStockAlert));

  // keep the boxes in step with the saved values
  useEffect(() => setDraft(String(category.currentStock)), [category.currentStock]);
  useEffect(() => setAlertDraft(String(category.lowStockAlert)), [category.lowStockAlert]);

  async function run<T>(fn: () => Promise<T>, done?: (r: T) => void) {
    setBusy(true);
    try {
      done?.(await fn());
    } catch (e) {
      toast.error((e as Error).message);
      setDraft(String(category.currentStock));
      setAlertDraft(String(category.lowStockAlert));
    } finally {
      setBusy(false);
    }
  }

  return {
    busy,
    draft,
    setDraft,
    alertDraft,
    setAlertDraft,
    toggle: (on: boolean) =>
      run(() => api<Category>(`/api/categories/${category.id}`, { method: "PUT", json: { stockEnabled: on } }), (c) => {
        onChange(c);
        toast.success(on ? `Tracking stock for ${category.name}` : `Stopped tracking ${category.name}`);
      }),
    nudge: (delta: number) => run(() => api<Category>(`/api/categories/${category.id}/stock`, { method: "POST", json: { delta } }), onChange),
    setExact: () => {
      const n = Number(draft);
      if (draft.trim() === "" || !Number.isInteger(n) || n < 0) {
        toast.error("Enter the stock as a whole number, 0 or more");
        setDraft(String(category.currentStock));
        return;
      }
      if (n === category.currentStock) return;
      run(() => api<Category>(`/api/categories/${category.id}/stock`, { method: "POST", json: { quantity: n } }), (c) => {
        onChange(c);
        toast.success("Stock updated");
      });
    },
    saveAlert: () => {
      const n = Number(alertDraft);
      if (alertDraft.trim() === "" || !Number.isInteger(n) || n < 0) {
        toast.error("Alert level must be a whole number, 0 or more");
        setAlertDraft(String(category.lowStockAlert));
        return;
      }
      if (n === category.lowStockAlert) return;
      run(() => api<Category>(`/api/categories/${category.id}`, { method: "PUT", json: { lowStockAlert: n } }), onChange);
    },
  };
}

type Actions = ReturnType<typeof useStockActions>;

function TrackSwitch({ category, a }: { category: Category; a: Actions }) {
  return (
    <input
      type="checkbox"
      role="switch"
      aria-label={`Track stock for ${category.name}`}
      className="h-6 w-11 shrink-0 cursor-pointer accent-indigo-600"
      checked={category.stockEnabled}
      disabled={a.busy}
      onChange={(e) => a.toggle(e.target.checked)}
    />
  );
}

function Stepper({ category, a }: { category: Category; a: Actions }) {
  return (
    <div className="flex items-center gap-1">
      <button type="button" className="btn-secondary h-10 w-10 px-0 text-lg" disabled={a.busy || category.currentStock <= 0} onClick={() => a.nudge(-1)} aria-label={`Reduce ${category.name} stock by 1`}>
        −
      </button>
      <input
        className="input h-10 min-h-0 w-[4.5rem] px-1 text-center font-semibold"
        type="number"
        inputMode="numeric"
        min="0"
        step="1"
        value={a.draft}
        aria-label={`${category.name} stock`}
        disabled={a.busy}
        onChange={(e) => a.setDraft(e.target.value)}
        onBlur={a.setExact}
        onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
      />
      <button type="button" className="btn-secondary h-10 w-10 px-0 text-lg" disabled={a.busy} onClick={() => a.nudge(1)} aria-label={`Increase ${category.name} stock by 1`}>
        +
      </button>
    </div>
  );
}

function AlertInput({ category, a }: { category: Category; a: Actions }) {
  return (
    <input
      className="input h-10 min-h-0 w-16 px-1 text-center"
      type="number"
      inputMode="numeric"
      min="0"
      step="1"
      value={a.alertDraft}
      aria-label={`${category.name} low-stock alert level`}
      disabled={a.busy}
      onChange={(e) => a.setAlertDraft(e.target.value)}
      onBlur={a.saveAlert}
      onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
    />
  );
}

function StockBadge({ category }: { category: Category }) {
  const state = stockState(category);
  if (state === "out") return <span className="rounded-full bg-red-100 px-2.5 py-0.5 text-xs font-bold text-red-800">OUT OF STOCK</span>;
  if (state === "low") return <span className="rounded-full bg-orange-100 px-2.5 py-0.5 text-xs font-bold text-orange-800">LOW STOCK</span>;
  if (state === "ok") return <span className="rounded-full bg-green-100 px-2.5 py-0.5 text-xs font-semibold text-green-800">In stock</span>;
  return <span className="text-xs text-gray-400">Not tracked</span>;
}

function Row({
  category,
  variant,
  onChange,
  onAdjust,
}: {
  category: Category;
  variant: "card" | "row";
  onChange: (c: Category) => void;
  onAdjust: (c: Category) => void;
}) {
  const a = useStockActions(category, onChange);
  const on = category.stockEnabled;

  // Phone: a card inside the <ul>
  if (variant === "card")
    return (
      <li className="card p-3">
        <div className="flex items-center justify-between gap-2">
          <span className="font-semibold text-gray-900">{category.name}</span>
          <label className="flex items-center gap-2 text-sm text-gray-600">
            Track Stock
            <TrackSwitch category={category} a={a} />
          </label>
        </div>
        {on && (
          <div className="mt-2 space-y-2 border-t border-gray-100 pt-2">
            <div className="flex flex-wrap items-center gap-2">
              <Stepper category={category} a={a} />
              <StockBadge category={category} />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="flex items-center gap-2 text-sm text-gray-600">
                Alert when ≤ <AlertInput category={category} a={a} />
              </label>
              <button type="button" className="btn-secondary" onClick={() => onAdjust(category)}>
                Adjust Stock
              </button>
            </div>
          </div>
        )}
      </li>
    );

  // Desktop: a table row inside the <tbody>
  return (
      <tr className="hover:bg-gray-50">
        <td className="td font-medium text-gray-900">{category.name}</td>
        <td className="td">
          <TrackSwitch category={category} a={a} />
        </td>
        <td className="td">{on ? <Stepper category={category} a={a} /> : <span className="text-gray-300">—</span>}</td>
        <td className="td">
          <StockBadge category={category} />
        </td>
        <td className="td">{on ? <AlertInput category={category} a={a} /> : <span className="text-gray-300">—</span>}</td>
        <td className="td text-right">
          {on && (
            <button type="button" className="btn-secondary" onClick={() => onAdjust(category)}>
              Adjust Stock
            </button>
          )}
        </td>
      </tr>
  );
}

/** The Stock Management screen: report cards + one row per category. */
export default function StockManager() {
  const toast = useToast();
  const [categories, setCategories] = useState<Category[] | null>(null);
  const [adjusting, setAdjusting] = useState<Category | null>(null);

  const load = useCallback(async () => {
    try {
      setCategories(await api<Category[]>("/api/categories"));
    } catch (e) {
      toast.error((e as Error).message);
      setCategories([]);
    }
  }, [toast]);
  useEffect(() => {
    load();
  }, [load]);

  const replace = (c: Category) => setCategories((list) => (list ? list.map((x) => (x.id === c.id ? { ...x, ...c } : x)) : list));

  if (categories === null) return <Spinner />;
  if (categories.length === 0)
    return (
      <div className="card">
        <EmptyState icon="📦" title="No categories yet" hint="Add categories first, then track their stock here." />
      </div>
    );

  const tracked = categories.filter((c) => c.stockEnabled);
  const low = tracked.filter((c) => stockState(c) === "low").length;
  const out = tracked.filter((c) => stockState(c) === "out").length;

  return (
    <>
      {/* Stock report */}
      <div className="mb-4 grid grid-cols-3 gap-3">
        <div className="card p-3 sm:p-4">
          <p className="text-xs font-medium text-gray-500 sm:text-sm">📦 Categories tracked</p>
          <p className="mt-1 text-2xl font-bold text-gray-900">{tracked.length}</p>
          <p className="text-xs text-gray-500">of {categories.length}</p>
        </div>
        <div className={`card p-3 sm:p-4 ${low > 0 ? "border-orange-200 bg-orange-50" : ""}`}>
          <p className="text-xs font-medium text-gray-500 sm:text-sm">⚠️ Low stock</p>
          <p className={`mt-1 text-2xl font-bold ${low > 0 ? "text-orange-600" : "text-gray-900"}`}>{low}</p>
        </div>
        <div className={`card p-3 sm:p-4 ${out > 0 ? "border-red-200 bg-red-50" : ""}`}>
          <p className="text-xs font-medium text-gray-500 sm:text-sm">⛔ Out of stock</p>
          <p className={`mt-1 text-2xl font-bold ${out > 0 ? "text-red-600" : "text-gray-900"}`}>{out}</p>
        </div>
      </div>

      <p className="mb-3 text-sm text-gray-600">
        Stock tracking is optional and off by default. When it is on for a category, saving a bill deducts what was sold
        (never below 0); out-of-stock items can still be billed.
      </p>

      <ul className="space-y-2 md:hidden">
        {categories.map((c) => (
          <Row key={c.id} variant="card" category={c} onChange={replace} onAdjust={setAdjusting} />
        ))}
      </ul>
      <div className="card hidden overflow-x-auto md:block">
        <table className="w-full">
          <thead className="border-b border-gray-200 bg-gray-50">
            <tr>
              <th className="th">Category</th>
              <th className="th">Track Stock</th>
              <th className="th">Current stock</th>
              <th className="th">Status</th>
              <th className="th">Alert when ≤</th>
              <th className="th" />
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {categories.map((c) => (
              <Row key={c.id} variant="row" category={c} onChange={replace} onAdjust={setAdjusting} />
            ))}
          </tbody>
        </table>
      </div>

      {adjusting && (
        <AdjustStockModal
          category={categories.find((c) => c.id === adjusting.id) ?? adjusting}
          onClose={() => setAdjusting(null)}
          onSaved={(c) => {
            replace(c);
            setAdjusting(null);
            toast.success("Stock updated");
          }}
        />
      )}
    </>
  );
}

function AdjustStockModal({ category, onClose, onSaved }: { category: Category; onClose: () => void; onSaved: (c: Category) => void }) {
  const [quantity, setQuantity] = useState(String(category.currentStock));
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [history, setHistory] = useState<Adjustment[]>([]);

  useEffect(() => {
    api<Adjustment[]>(`/api/categories/${category.id}/stock`).then(setHistory).catch(() => {});
  }, [category.id]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const n = Number(quantity);
    if (quantity.trim() === "" || !Number.isInteger(n) || n < 0) return setError("Enter the new quantity as a whole number, 0 or more");
    setBusy(true);
    setError("");
    try {
      onSaved(await api<Category>(`/api/categories/${category.id}/stock`, { method: "POST", json: { quantity: n, reason: reason || undefined } }));
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <Modal title={`Adjust Stock — ${category.name}`} onClose={onClose}>
      <form onSubmit={save} className="space-y-3">
        <p className="text-sm text-gray-600">
          Current stock: <b className="text-gray-900">{category.currentStock}</b>
        </p>
        <div>
          <label className="label" htmlFor="adj-qty">New quantity</label>
          <input id="adj-qty" className="input" type="number" inputMode="numeric" min="0" step="1" value={quantity} onChange={(e) => setQuantity(e.target.value)} autoFocus />
          <p className="mt-1 text-xs text-gray-500">This sets the stock to exactly this number (it does not add to it).</p>
        </div>
        <div>
          <label className="label" htmlFor="adj-reason">Reason <span className="font-normal text-gray-500">(optional)</span></label>
          <select id="adj-reason" className="input" value={reason} onChange={(e) => setReason(e.target.value)}>
            <option value="">—</option>
            {STOCK_REASONS.map((r) => (
              <option key={r}>{r}</option>
            ))}
          </select>
        </div>
        {error && <p className="text-sm text-red-600">{error}</p>}
        {history.length > 0 && (
          <div>
            <p className="label">Recent adjustments</p>
            <ul className="divide-y divide-gray-100 rounded-lg border border-gray-200 text-xs text-gray-600">
              {history.map((h) => (
                <li key={h.id} className="px-3 py-1.5">
                  <b>{h.previousStock} → {h.newStock}</b>
                  {h.reason ? ` · ${h.reason}` : ""} · {h.userName}
                  <span className="block text-gray-400">{formatDateTime(h.createdAt)}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn-primary" disabled={busy}>{busy ? "Saving…" : "Save"}</button>
        </div>
      </form>
    </Modal>
  );
}
