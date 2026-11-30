"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { STOCK_REASONS, stockState } from "@/lib/stock";
import { formatDateTime } from "@/lib/format";
import type { Category } from "@/lib/types";
import { Modal } from "@/components/ui";
import { useToast } from "@/components/Toast";

interface Adjustment {
  id: number;
  previousStock: number;
  newStock: number;
  reason: string | null;
  userName: string;
  createdAt: string;
}

/** Stock controls for one category row on the Categories page. */
export default function CategoryStock({ category, onChange }: { category: Category; onChange: (c: Category) => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState(String(category.currentStock));
  const [alertDraft, setAlertDraft] = useState(String(category.lowStockAlert));
  const [adjusting, setAdjusting] = useState(false);

  // keep the boxes in step with the saved values
  useEffect(() => setDraft(String(category.currentStock)), [category.currentStock]);
  useEffect(() => setAlertDraft(String(category.lowStockAlert)), [category.lowStockAlert]);

  const state = stockState(category);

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

  const toggle = (on: boolean) =>
    run(() => api<Category>(`/api/categories/${category.id}`, { method: "PUT", json: { stockEnabled: on } }), (c) => {
      onChange(c);
      toast.success(on ? "Stock tracking on" : "Stock tracking off");
    });

  const nudge = (delta: number) =>
    run(() => api<Category>(`/api/categories/${category.id}/stock`, { method: "POST", json: { delta } }), onChange);

  const setExact = () => {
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
  };

  const saveAlert = () => {
    const n = Number(alertDraft);
    if (alertDraft.trim() === "" || !Number.isInteger(n) || n < 0) {
      toast.error("Alert level must be a whole number, 0 or more");
      setAlertDraft(String(category.lowStockAlert));
      return;
    }
    if (n === category.lowStockAlert) return;
    run(() => api<Category>(`/api/categories/${category.id}`, { method: "PUT", json: { lowStockAlert: n } }), onChange);
  };

  return (
    <div className="mt-2 border-t border-gray-100 pt-2">
      <label className="flex min-h-[40px] cursor-pointer items-center justify-between gap-3">
        <span className="text-sm font-medium text-gray-700">Manage Stock</span>
        <input
          type="checkbox"
          role="switch"
          aria-label={`Manage stock for ${category.name}`}
          className="h-6 w-11 shrink-0 cursor-pointer accent-indigo-600"
          checked={category.stockEnabled}
          disabled={busy}
          onChange={(e) => toggle(e.target.checked)}
        />
      </label>

      {category.stockEnabled && (
        <div className="mt-2 space-y-2 rounded-lg bg-gray-50 p-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm text-gray-600">In stock</span>
            <div className="flex items-center gap-1">
              <button type="button" className="btn-secondary h-11 w-11 px-0 text-lg" disabled={busy || category.currentStock <= 0} onClick={() => nudge(-1)} aria-label={`Reduce ${category.name} stock by 1`}>
                −
              </button>
              <input
                className="input w-20 text-center font-semibold"
                type="number"
                inputMode="numeric"
                min="0"
                step="1"
                value={draft}
                aria-label={`${category.name} stock`}
                disabled={busy}
                onChange={(e) => setDraft(e.target.value)}
                onBlur={setExact}
                onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
              />
              <button type="button" className="btn-secondary h-11 w-11 px-0 text-lg" disabled={busy} onClick={() => nudge(1)} aria-label={`Increase ${category.name} stock by 1`}>
                +
              </button>
            </div>
            {state === "out" && <span className="rounded-full bg-red-100 px-2.5 py-0.5 text-xs font-bold text-red-800">OUT OF STOCK</span>}
            {state === "low" && <span className="rounded-full bg-orange-100 px-2.5 py-0.5 text-xs font-bold text-orange-800">LOW STOCK</span>}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="flex items-center gap-2 text-sm text-gray-600">
              Alert when stock ≤
              <input
                className="input w-16 text-center"
                type="number"
                inputMode="numeric"
                min="0"
                step="1"
                value={alertDraft}
                aria-label={`${category.name} low-stock alert level`}
                disabled={busy}
                onChange={(e) => setAlertDraft(e.target.value)}
                onBlur={saveAlert}
                onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
              />
            </label>
            <button type="button" className="btn-secondary" onClick={() => setAdjusting(true)}>
              Adjust Stock
            </button>
          </div>
        </div>
      )}

      {adjusting && (
        <AdjustStockModal
          category={category}
          onClose={() => setAdjusting(false)}
          onSaved={(c) => {
            onChange(c);
            setAdjusting(false);
            toast.success("Stock updated");
          }}
        />
      )}
    </div>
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
