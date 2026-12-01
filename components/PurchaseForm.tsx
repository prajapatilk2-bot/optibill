"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { api } from "@/lib/api";
import { formatMoney } from "@/lib/format";
import { toDateStr } from "@/lib/dates";
import { COUNT_UNITS, PURCHASE_STATUSES, PURCHASE_STATUS_LABELS, UNITS, purchaseLine, type PurchaseRow, type SupplierRow } from "@/lib/purchaseTypes";
import type { Category, StockItem } from "@/lib/types";
import { stockFor } from "@/lib/stock";
import { PageHeader } from "@/components/ui";
import { useToast } from "@/components/Toast";
import { useShop } from "@/components/SessionContext";

interface Row {
  key: number;
  productName: string;
  categoryId: string;
  subCategoryId: string;
  qty: string;
  unit: string;
  costPrice: string;
  gstRate: string;
}
let rowKey = 1;
const newRow = (): Row => ({ key: rowKey++, productName: "", categoryId: "", subCategoryId: "", qty: "1", unit: "pcs", costPrice: "", gstRate: "0" });
const selectAll = (e: React.FocusEvent<HTMLInputElement>) => e.target.select();
const LABEL = "block text-xs font-semibold text-gray-600";

const lineOf = (r: Row) => purchaseLine(Number(r.costPrice) || 0, Number(r.qty) || 0, Number(r.gstRate) || 0);

/** New / edit purchase (pass `purchase` to edit). "Save & Update Stock" saves the purchase and adds the quantities to the tracked stock. */
export default function PurchaseForm({ purchase }: { purchase?: PurchaseRow }) {
  const router = useRouter();
  const toast = useToast();
  const params = useSearchParams();
  const shop = useShop();
  const editing = !!purchase;

  const [suppliers, setSuppliers] = useState<SupplierRow[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [stock, setStock] = useState<StockItem[]>([]);
  const [supplierId, setSupplierId] = useState(purchase?.supplierId ?? params.get("supplierId") ?? "");
  const [supplierQuery, setSupplierQuery] = useState("");
  const [invoiceNo, setInvoiceNo] = useState(purchase?.invoiceNo ?? "");
  const [invoiceDate, setInvoiceDate] = useState(purchase ? toDateStr(new Date(purchase.invoiceDate)) : toDateStr());
  const [status, setStatus] = useState(purchase?.status ?? "RECEIVED");
  const [notes, setNotes] = useState(purchase?.notes ?? "");
  const [rows, setRows] = useState<Row[]>(() =>
    purchase
      ? purchase.items.map((it) => ({
          key: rowKey++, productName: it.productName, categoryId: it.categoryId != null ? String(it.categoryId) : "",
          subCategoryId: it.subCategoryId != null ? String(it.subCategoryId) : "", qty: String(it.qty), unit: it.unit ?? "pcs",
          costPrice: String(it.costPrice), gstRate: String(it.gstRate),
        }))
      : [newRow()]
  );
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    // new purchases offer active suppliers only; an old one keeps its own supplier in the list
    api<SupplierRow[]>(`/api/suppliers${editing ? "" : "?active=1"}`).then(setSuppliers).catch((e) => toast.error(e.message));
    api<Category[]>("/api/categories").then(setCategories).catch(() => {});
    api<StockItem[]>("/api/stock").then(setStock).catch(() => {});
  }, [editing, toast]);

  // GST rates: no GST, plus the same slabs as billing (an old purchase keeps any rate it already used)
  const rates = useMemo(() => {
    const set = new Set<number>([0, ...shop.gstSlabs.map((s) => s.rate)]);
    for (const r of rows) set.add(Number(r.gstRate) || 0);
    return [...set].sort((a, b) => a - b);
  }, [shop.gstSlabs, rows]);

  const update = (key: number, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const remove = (key: number) => setRows((rs) => (rs.length === 1 ? [newRow()] : rs.filter((r) => r.key !== key)));

  const totals = useMemo(() => {
    let subtotal = 0, gst = 0;
    for (const r of rows) {
      const l = lineOf(r);
      subtotal += l.base;
      gst += l.gstAmount;
    }
    subtotal = Math.round(subtotal * 100) / 100;
    gst = Math.round(gst * 100) / 100;
    return { subtotal, gst, total: Math.round((subtotal + gst) * 100) / 100 };
  }, [rows]);

  const used = rows.filter((r) => r.productName.trim() || r.costPrice || r.categoryId);
  const addsStock = status === "RECEIVED";

  const shownSuppliers = suppliers.filter((s) => s.id === supplierId || !supplierQuery.trim() || `${s.name} ${s.gstin ?? ""} ${s.city ?? ""}`.toLowerCase().includes(supplierQuery.trim().toLowerCase()));

  function validate(): string | null {
    if (!supplierId) return "Choose a supplier";
    if (!invoiceDate) return "Choose the invoice date";
    if (used.length === 0) return "Add at least one item";
    for (const [i, r] of used.entries()) {
      if (!r.productName.trim()) return `Item ${i + 1}: enter the product name`;
      if (!(Number(r.qty) > 0)) return `Item ${i + 1}: quantity must be more than 0`;
      if (r.costPrice === "" || !(Number(r.costPrice) >= 0)) return `Item ${i + 1}: enter the cost price (without GST)`;
    }
    return null;
  }

  async function save() {
    const err = validate();
    if (err) return toast.error(err);
    setSaving(true);
    try {
      const saved = await api<PurchaseRow & { stock: { updated: number; skipped: number } | null }>(purchase ? `/api/purchases/${purchase.id}` : "/api/purchases", {
        method: purchase ? "PUT" : "POST",
        json: {
          supplierId, invoiceNo, invoiceDate, status, notes,
          items: used.map((r) => ({
            productName: r.productName, categoryId: r.categoryId ? Number(r.categoryId) : null, subCategoryId: r.subCategoryId ? Number(r.subCategoryId) : null,
            qty: Number(r.qty), unit: r.unit, costPrice: Number(r.costPrice), gstRate: Number(r.gstRate) || 0,
          })),
        },
      });
      const st = saved.stock;
      const stockMsg = !st ? "" : st.updated > 0 ? ` · stock updated for ${st.updated} line${st.updated === 1 ? "" : "s"}${st.skipped ? ` (${st.skipped} item${st.skipped === 1 ? "" : "s"} not tracked in Stock)` : ""}` : st.skipped ? " · no tracked stock to update" : "";
      toast.success(`${purchase ? "Purchase updated" : "Purchase saved"}${stockMsg}`);
      router.push(`/purchases/${saved.id}`);
    } catch (e) {
      toast.error((e as Error).message);
      setSaving(false);
    }
  }

  const back = purchase ? `/purchases/${purchase.id}` : "/purchases";

  return (
    <div className="pb-28 md:pb-0">
      <PageHeader title={purchase ? `Edit Purchase${purchase.invoiceNo ? ` ${purchase.invoiceNo}` : ""}` : "New Purchase"}>
        <Link href={back} className="btn-secondary">← Back</Link>
      </PageHeader>

      <section className="card mb-3 grid gap-3 p-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="sm:col-span-2">
          <label className={LABEL} htmlFor="p-sup-q">Supplier *</label>
          <input id="p-sup-q" className="input-sm mb-1" placeholder="Search supplier…" value={supplierQuery} onChange={(e) => setSupplierQuery(e.target.value)} />
          <select className="input-sm" aria-label="Supplier" value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
            <option value="">Select supplier…</option>
            {shownSuppliers.map((s) => <option key={s.id} value={s.id}>{s.name}{s.city ? ` — ${s.city}` : ""}{s.isActive ? "" : " (inactive)"}</option>)}
          </select>
          {suppliers.length === 0 && <p className="mt-1 text-xs text-gray-500">No suppliers yet. <Link href="/suppliers/new" className="font-medium text-indigo-600 underline">Add one</Link>.</p>}
        </div>
        <div>
          <label className={LABEL} htmlFor="p-inv">Invoice Number <span className="font-normal text-gray-500">(optional)</span></label>
          <input id="p-inv" className="input-sm" value={invoiceNo} onChange={(e) => setInvoiceNo(e.target.value)} maxLength={60} />
        </div>
        <div>
          <label className={LABEL} htmlFor="p-date">Invoice Date</label>
          <input id="p-date" type="date" className="input-sm" value={invoiceDate} onChange={(e) => setInvoiceDate(e.target.value)} />
        </div>
      </section>

      <section className="card mb-3 p-3">
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-sm font-bold text-gray-800">Items</h2>
          <button type="button" className="btn-secondary min-h-[36px] px-3 text-sm" onClick={() => setRows((r) => [...r, newRow()])}>+ Add Item</button>
        </div>
        <div className="space-y-3">
          {rows.map((r, i) => {
            const cat = categories.find((c) => String(c.id) === r.categoryId);
            const subs = cat?.subCategories ?? [];
            const l = lineOf(r);
            const line = addsStock ? stockFor(stock, cat?.id, r.subCategoryId ? Number(r.subCategoryId) : null) : null;
            const counts = COUNT_UNITS.includes(r.unit);
            return (
              <div key={r.key} className="rounded-lg border border-gray-200 p-2.5" role="group" aria-label={`Item ${i + 1}`}>
                <div className="grid grid-cols-2 gap-2 lg:grid-cols-12">
                  <div className="col-span-2 lg:col-span-4">
                    <span className={LABEL}>Item {i + 1} · Product name</span>
                    <input className="input-sm" value={r.productName} onChange={(e) => update(r.key, { productName: e.target.value })} placeholder="e.g. Ray-Ban frame RB3025" maxLength={120} aria-label={`Item ${i + 1} product name`} />
                  </div>
                  <div className="col-span-2 lg:col-span-3">
                    <span className={LABEL}>Category <span className="font-normal text-gray-500">(optional)</span></span>
                    <select className="input-sm" value={r.categoryId} onChange={(e) => update(r.key, { categoryId: e.target.value, subCategoryId: "" })} aria-label={`Item ${i + 1} category`}>
                      <option value="">None</option>
                      {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </select>
                    {subs.length > 0 && (
                      <select className="mt-1 input-sm" value={r.subCategoryId} onChange={(e) => update(r.key, { subCategoryId: e.target.value })} aria-label={`Item ${i + 1} subcategory`}>
                        <option value="">SubCategory (optional)</option>
                        {subs.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                      </select>
                    )}
                  </div>
                  <div className="lg:col-span-2">
                    <span className={LABEL}>Qty</span>
                    <input className="input-sm text-right" type="number" inputMode="decimal" min="0" step="any" value={r.qty} onFocus={selectAll} onChange={(e) => update(r.key, { qty: e.target.value })} aria-label={`Item ${i + 1} quantity`} />
                  </div>
                  <div className="lg:col-span-2">
                    <span className={LABEL}>Unit</span>
                    <select className="input-sm" value={r.unit} onChange={(e) => update(r.key, { unit: e.target.value })} aria-label={`Item ${i + 1} unit`}>
                      {UNITS.map((u) => <option key={u}>{u}</option>)}
                    </select>
                  </div>
                  <div className="hidden lg:col-span-1 lg:block" />
                  <div className="lg:col-span-3">
                    <span className={LABEL}>Cost price / unit <span className="font-normal text-gray-500">(without GST)</span></span>
                    <input className="input-sm text-right" type="number" inputMode="decimal" min="0" step="any" placeholder="0" value={r.costPrice} onFocus={selectAll} onChange={(e) => update(r.key, { costPrice: e.target.value })} aria-label={`Item ${i + 1} cost price`} />
                  </div>
                  <div className="lg:col-span-2">
                    <span className={LABEL}>GST %</span>
                    <select className="input-sm" value={r.gstRate} onChange={(e) => update(r.key, { gstRate: e.target.value })} aria-label={`Item ${i + 1} GST rate`}>
                      {rates.map((g) => <option key={g} value={g}>{g}%</option>)}
                    </select>
                  </div>
                  <div className="lg:col-span-2">
                    <span className={LABEL}>GST amount</span>
                    <p className="flex h-10 items-center justify-end rounded-md bg-gray-50 px-2 text-sm tabular-nums text-gray-700" aria-label={`Item ${i + 1} GST amount`}>{formatMoney(l.gstAmount)}</p>
                  </div>
                  <div className="col-span-2 lg:col-span-4">
                    <span className={LABEL}>Total</span>
                    <div className="flex items-center justify-between gap-2">
                      <p className="flex h-10 flex-1 items-center justify-end rounded-md bg-gray-50 px-2 text-sm font-bold tabular-nums text-gray-900" aria-label={`Item ${i + 1} total`}>{formatMoney(l.totalAmount)}</p>
                      <button type="button" className="h-10 w-10 shrink-0 rounded-md text-gray-400 hover:bg-red-50 hover:text-red-600" onClick={() => remove(r.key)} aria-label={`Remove item ${i + 1}`}>✕</button>
                    </div>
                  </div>
                </div>
                {addsStock && cat && (
                  <p className={`mt-1.5 text-xs ${line && counts ? "text-green-700" : "text-gray-500"}`}>
                    {line && counts ? `✓ Stock +${Math.round(Number(r.qty) || 0)} for ${cat.name}${r.subCategoryId && line.subCategoryId ? ` › ${subs.find((s) => s.id === line.subCategoryId)?.name}` : ""}` : counts ? `${cat.name} isn't tracked in Stock, so its stock won't change.` : `Stock only changes for pcs / pairs / boxes / sets.`}
                  </p>
                )}
              </div>
            );
          })}
        </div>

        <div className="ml-auto mt-3 w-full max-w-sm space-y-1 text-sm">
          <div className="flex justify-between"><span className="text-gray-600">Subtotal</span><span className="font-medium tabular-nums">{formatMoney(totals.subtotal)}</span></div>
          <div className="flex justify-between"><span className="text-gray-600">Total GST</span><span className="font-medium tabular-nums">{formatMoney(totals.gst)}</span></div>
          <div className="flex items-center justify-between border-t-2 border-gray-300 pt-1.5">
            <span className="text-base font-bold text-gray-900">Grand Total</span>
            <span className="text-2xl font-bold tabular-nums text-indigo-700">{formatMoney(totals.total)}</span>
          </div>
        </div>
      </section>

      <section className="card mb-3 grid gap-3 p-3 sm:grid-cols-3">
        <div className="sm:col-span-2">
          <label className={LABEL} htmlFor="p-notes">Notes</label>
          <textarea id="p-notes" className="input-sm h-auto py-1.5" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={1000} />
        </div>
        <div>
          <label className={LABEL} htmlFor="p-status">Status</label>
          <select id="p-status" className="input-sm" value={status} onChange={(e) => setStatus(e.target.value)}>
            {PURCHASE_STATUSES.map((s) => <option key={s} value={s}>{PURCHASE_STATUS_LABELS[s]}</option>)}
          </select>
          <p className="mt-1 text-xs text-gray-500">Stock is added only when the goods are <b>Received</b>.</p>
        </div>
      </section>

      <div className="fixed inset-x-0 bottom-[calc(3.5rem+env(safe-area-inset-bottom))] z-30 border-t border-gray-200 bg-white/95 p-2 backdrop-blur md:static md:z-auto md:border-0 md:bg-transparent md:p-0">
        <div className="mx-auto grid max-w-6xl grid-cols-2 gap-2 md:ml-auto md:max-w-md">
          <Link href={back} className="btn-secondary min-h-[46px]">Cancel</Link>
          <button className="btn-primary min-h-[46px]" disabled={saving} onClick={save}>
            {saving ? "Saving…" : purchase ? "Save Changes" : addsStock ? "Save & Update Stock" : "Save Purchase"}
          </button>
        </div>
      </div>
    </div>
  );
}
