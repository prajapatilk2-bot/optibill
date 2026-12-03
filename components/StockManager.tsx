"use client";

import ExportCsvButton from "@/components/ExportCsvButton";
import { STOCK_COLUMNS, downloadCsv, stockRows } from "@/lib/csvExport";
import { useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import CategoryCascade, { EMPTY_CASCADE, type CascadeValue } from "@/components/CategoryCascade";
import CostPriceField, { blankCost, costPayload, costValueOf, type CostValue } from "@/components/CostPriceField";
import { api } from "@/lib/api";
import { STOCK_REASONS, stockState } from "@/lib/stock";
import { formatDateTime } from "@/lib/format";
import type { Category, StockItem } from "@/lib/types";
import { ConfirmDialog, EmptyState, Modal } from "@/components/ui";
import { RowsSkeleton, StatCardsSkeleton } from "@/components/Skeleton";
import useSWR from "swr";
import { fresh } from "@/lib/swr";
import { useToast } from "@/components/Toast";
import { BulkBar, HeaderCheck, RowCheck, bulkDeleteRequest, useBulk, type BulkState } from "@/components/Bulk";
import { useUser } from "@/components/SessionContext";
import { hasPermission } from "@/lib/permissions";

interface Adjustment {
  id: number;
  previousStock: number;
  newStock: number;
  reason: string | null;
  userName: string;
  createdAt: string;
}

/** What one stock line can do: +/-, set an exact number, change its alert level. */
function useStockActions(item: StockItem, onChange: (s: StockItem) => void) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState(String(item.currentStock));
  const [alertDraft, setAlertDraft] = useState(String(item.lowStockAlert));
  const [priceDraft, setPriceDraft] = useState(item.sellingPrice != null ? String(item.sellingPrice) : "");

  useEffect(() => setDraft(String(item.currentStock)), [item.currentStock]);
  useEffect(() => setPriceDraft(item.sellingPrice != null ? String(item.sellingPrice) : ""), [item.sellingPrice]);
  useEffect(() => setAlertDraft(String(item.lowStockAlert)), [item.lowStockAlert]);

  // The count shown on screen (changes at once on a tap) and what the server last confirmed
  const shown = useRef(item.currentStock);
  const confirmed = useRef(item.currentStock);
  const latest = useRef(item);
  latest.current = item;
  const queued = useRef(0); // +/- taps not sent yet
  const flying = useRef(false);
  useEffect(() => {
    // the list was reloaded or changed elsewhere (e.g. the Adjust Stock dialog): follow it, unless taps are still on their way
    if (!flying.current && queued.current === 0) {
      shown.current = item.currentStock;
      confirmed.current = item.currentStock;
    }
  }, [item.currentStock]);
  async function flush() {
    if (flying.current || queued.current === 0) return;
    const delta = queued.current;
    queued.current = 0;
    flying.current = true;
    try {
      const saved = await api<StockItem>(`/api/stock/${item.id}/adjust`, { method: "POST", json: { delta } });
      confirmed.current = saved.currentStock;
      shown.current = Math.max(0, saved.currentStock + queued.current); // taps made while this was on its way stay on screen
      onChange({ ...saved, currentStock: shown.current });
      setDraft(String(shown.current));
    } catch (e) {
      toast.error(`Stock not changed: ${(e as Error).message}`);
      queued.current = 0;
      shown.current = confirmed.current;
      onChange({ ...latest.current, currentStock: confirmed.current });
      setDraft(String(confirmed.current));
    } finally {
      flying.current = false;
      if (queued.current !== 0) flush();
    }
  }

  async function run(fn: () => Promise<StockItem>, ok?: string, optimistic?: Partial<StockItem>) {
    setBusy(true);
    const before = latest.current;
    if (optimistic) onChange({ ...before, ...optimistic }); // show the new value at once
    try {
      const saved = await fn();
      confirmed.current = saved.currentStock;
      shown.current = saved.currentStock;
      onChange(saved);
      if (ok) toast.success(ok);
    } catch (e) {
      if (optimistic) onChange(before); // the server said no: back to what it was
      toast.error((e as Error).message);
      setDraft(String(item.currentStock));
      setAlertDraft(String(item.lowStockAlert));
      setPriceDraft(item.sellingPrice != null ? String(item.sellingPrice) : "");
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
    priceDraft,
    setPriceDraft,
    savePrice: () => {
      const raw = priceDraft.trim();
      const n = raw === "" ? null : Number(raw);
      if (n !== null && (!Number.isFinite(n) || n < 0)) {
        toast.error("Selling price must be a number, 0 or more");
        setPriceDraft(item.sellingPrice != null ? String(item.sellingPrice) : "");
        return;
      }
      if (n !== (item.sellingPrice ?? null)) run(() => api<StockItem>(`/api/stock/${item.id}`, { method: "PUT", json: { sellingPrice: n } }), "Selling price saved");
    },
    // +/- : the number changes on the very tap; taps made while a request is on its way are sent together right after it
    nudge: (delta: number) => {
      const next = Math.max(0, shown.current + delta);
      if (next === shown.current) return;
      queued.current += next - shown.current;
      shown.current = next;
      onChange({ ...latest.current, currentStock: next });
      setDraft(String(next));
      flush();
    },
    setExact: () => {
      const n = Number(draft);
      if (draft.trim() === "" || !Number.isInteger(n) || n < 0) {
        toast.error("Enter the stock as a whole number, 0 or more");
        setDraft(String(item.currentStock));
        return;
      }
      if (n !== item.currentStock) run(() => api<StockItem>(`/api/stock/${item.id}/adjust`, { method: "POST", json: { quantity: n } }), "Stock updated", { currentStock: n });
    },
    saveAlert: () => {
      const n = Number(alertDraft);
      if (alertDraft.trim() === "" || !Number.isInteger(n) || n < 0) {
        toast.error("Alert level must be a whole number, 0 or more");
        setAlertDraft(String(item.lowStockAlert));
        return;
      }
      if (n !== item.lowStockAlert) run(() => api<StockItem>(`/api/stock/${item.id}`, { method: "PUT", json: { lowStockAlert: n } }));
    },
  };
}
type Actions = ReturnType<typeof useStockActions>;

const label = (s: StockItem) => s.productName;

/** Stock count colour: red = out, orange = at or below the alert level, green = healthy */
const STOCK_TEXT: Record<ReturnType<typeof stockState>, string> = { off: "", ok: "text-green-700", low: "text-orange-600", out: "text-red-600" };

function Stepper({ item, a }: { item: StockItem; a: Actions }) {
  return (
    <div className="flex items-center gap-1">
      <button type="button" data-repeat className="btn-secondary h-10 w-10 px-0 text-lg" disabled={a.busy || item.currentStock <= 0} onClick={() => a.nudge(-1)} aria-label={`Reduce ${label(item)} stock by 1`}>
        −
      </button>
      <input
        className={`input h-10 min-h-0 w-[4.5rem] px-1 text-center font-bold ${STOCK_TEXT[stockState(item)]}`}
        type="number"
        inputMode="numeric"
        min="0"
        step="1"
        value={a.draft}
        aria-label={`${label(item)} stock`}
        disabled={a.busy}
        onChange={(e) => a.setDraft(e.target.value)}
        onBlur={a.setExact}
        onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
      />
      <button type="button" data-repeat className="btn-secondary h-10 w-10 px-0 text-lg" disabled={a.busy} onClick={() => a.nudge(1)} aria-label={`Increase ${label(item)} stock by 1`}>
        +
      </button>
    </div>
  );
}

function AlertInput({ item, a }: { item: StockItem; a: Actions }) {
  return (
    <input
      className="input h-10 min-h-0 w-16 px-1 text-center"
      type="number"
      inputMode="numeric"
      min="0"
      step="1"
      value={a.alertDraft}
      aria-label={`${label(item)} low-stock alert level`}
      disabled={a.busy}
      onChange={(e) => a.setAlertDraft(e.target.value)}
      onBlur={a.saveAlert}
      onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
    />
  );
}

function PriceInput({ item, a }: { item: StockItem; a: Actions }) {
  return (
    <input
      className="input h-10 min-h-0 w-24 px-2 text-right"
      type="number"
      inputMode="decimal"
      min="0"
      step="any"
      placeholder="—"
      value={a.priceDraft}
      aria-label={`${label(item)} selling price`}
      disabled={a.busy}
      onChange={(e) => a.setPriceDraft(e.target.value)}
      onBlur={a.savePrice}
      onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
    />
  );
}

function StockBadge({ item }: { item: StockItem }) {
  const state = stockState(item);
  if (state === "out") return <span className="rounded-full bg-red-100 px-2.5 py-0.5 text-xs font-bold text-red-800">OUT OF STOCK</span>;
  if (state === "low") return <span className="rounded-full bg-orange-100 px-2.5 py-0.5 text-xs font-bold text-orange-800">LOW STOCK</span>;
  return <span className="rounded-full bg-green-100 px-2.5 py-0.5 text-xs font-semibold text-green-800">In stock</span>;
}

function Row({
  item,
  variant,
  onChange,
  onAdjust,
  onRemove,
  bulk,
}: {
  bulk?: BulkState;
  item: StockItem;
  variant: "card" | "row";
  onChange: (s: StockItem) => void;
  onAdjust: (s: StockItem) => void;
  onRemove: (s: StockItem) => void;
}) {
  const a = useStockActions(item, onChange);
  const sub = [item.subCategory?.name, item.variant?.name].filter(Boolean).join(" › ");

  if (variant === "card")
    return (
      <li className="card group p-3">
        {bulk && <div className="mb-2"><RowCheck bulk={bulk} id={item.id} label={item.productName} /></div>}
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="font-semibold text-gray-900">{item.productName}</p>
            <p className="text-xs text-gray-500">
              {item.category?.name}
              {sub ? ` › ${sub}` : ""}
            </p>
          </div>
          <StockBadge item={item} />
        </div>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
          <Stepper item={item} a={a} />
          <label className="flex items-center gap-2 text-sm text-gray-600">
            Alert level <AlertInput item={item} a={a} />
          </label>
        </div>
        <label className="mt-2 flex items-center justify-between gap-2 text-sm text-gray-600">
          Selling price (₹) <PriceInput item={item} a={a} />
        </label>
        <div className="mt-2 flex justify-end gap-2">
          <button type="button" className="btn-secondary" onClick={() => onAdjust(item)}>Adjust Stock</button>
          <button type="button" className="btn-icon" onClick={() => onRemove(item)} aria-label={`Stop tracking ${item.productName}`}>🗑️</button>
        </div>
      </li>
    );

  return (
    <tr className={`group hover:bg-gray-50 ${bulk?.has(item.id) ? "bg-indigo-50/50" : ""}`}>
      {bulk && <td className="td w-10"><RowCheck bulk={bulk} id={item.id} label={item.productName} /></td>}
      <td className="td font-medium text-gray-900">{item.category?.name}</td>
      <td className="td">{sub ?? <span className="text-gray-300">—</span>}</td>
      <td className="td">{item.productName}</td>
      <td className="td"><Stepper item={item} a={a} /></td>
      <td className="td"><PriceInput item={item} a={a} /></td>
      <td className="td"><AlertInput item={item} a={a} /></td>
      <td className="td"><StockBadge item={item} /></td>
      <td className="td whitespace-nowrap text-right">
        <button type="button" className="btn-secondary" onClick={() => onAdjust(item)}>Adjust Stock</button>
        <button type="button" className="btn-icon inline-flex align-middle" onClick={() => onRemove(item)} aria-label={`Stop tracking ${item.productName}`}>🗑️</button>
      </td>
    </tr>
  );
}

/** The Stock Management screen: report cards + one row per tracked category / sub-category. */
export default function StockManager() {
  const toast = useToast();
  const [adjusting, setAdjusting] = useState<StockItem | null>(null);
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<StockItem | null>(null);
  const [busy, setBusy] = useState(false);
  const me = useUser();
  const canDelete = hasPermission(me, "delete_stock");
  const canImport = hasPermission(me, "edit_stock");
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [importErrors, setImportErrors] = useState<{ row: number; reason: string }[] | null>(null);

  // "Upload Stock": an Excel / CSV sheet in the template's layout (see /api/stock/template); the reply says what happened
  async function upload(file: File) {
    setUploading(true);
    setImportErrors(null);
    try {
      const body = new FormData();
      body.append("file", file);
      const res = await fetch("/api/stock/bulk-upload", { method: "POST", body });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error || "Could not import that file");
      toast.success(`✅ Stock updated: ${data.created} created, ${data.updated} updated, ${data.skipped} skipped`);
      if (data.errors?.length) setImportErrors(data.errors);
      await load();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }
  const bulk = useBulk();
  const params = useSearchParams();
  const router = useRouter();
  const onlyLow = params.get("filter") === "low"; // /stock?filter=low shows only low / out-of-stock lines

  // Cached lists (SWR): opening Stock again shows the last result at once and refreshes it quietly.
  const { data: stockData, error, mutate: mutateItems } = useSWR<StockItem[]>("/api/stock");
  const { data: categoryData, mutate: mutateCategories } = useSWR<Category[]>("/api/categories");
  const items = stockData ?? (error ? [] : undefined);
  const categories = categoryData ?? [];
  useEffect(() => {
    if (error) toast.error((error as Error).message);
  }, [error, toast]);
  /** Refetch both lists (past the browser cache) after something was added / removed */
  const load = () => Promise.all([mutateItems(fresh<StockItem[]>("/api/stock"), { revalidate: false }), mutateCategories(fresh<Category[]>("/api/categories"), { revalidate: false })]);

  const replace = (s: StockItem) => mutateItems((list) => (list ? list.map((x) => (x.id === s.id ? { ...x, ...s } : x)) : list), { revalidate: false });

  async function remove() {
    if (!removing) return;
    setBusy(true);
    try {
      await api(`/api/stock/${removing.id}`, { method: "DELETE" });
      toast.success("Stopped tracking stock");
      setRemoving(null);
      await load();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (items === undefined) return (
    <>
      <StatCardsSkeleton count={3} />
      <RowsSkeleton rows={7} cols={6} />
    </>
  );

  const shown = onlyLow ? items.filter((s) => ["low", "out"].includes(stockState(s))) : items;
  const low = items.filter((s) => stockState(s) === "low").length;
  const out = items.filter((s) => stockState(s) === "out").length;

  return (
    <>
      {/* Stock report */}
      <div className="mb-4 grid grid-cols-3 gap-3">
        <div className="card p-3 sm:p-4">
          <p className="text-xs font-medium text-gray-500 sm:text-sm">📦 Stock lines tracked</p>
          <p className="mt-1 text-2xl font-bold text-gray-900">{items.length}</p>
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

      {importErrors && importErrors.length > 0 && (
        <details className="card mb-3 border-amber-300 bg-amber-50 p-3" open aria-label="Import problems">
          <summary className="cursor-pointer text-sm font-semibold text-amber-900">⚠️ {importErrors.length} row{importErrors.length === 1 ? "" : "s"} not imported</summary>
          <ul className="mt-2 max-h-56 list-disc space-y-0.5 overflow-auto pl-5 text-sm text-amber-900">
            {importErrors.map((e, i) => <li key={i}>Row {e.row}: {e.reason}</li>)}
          </ul>
          <button type="button" className="mt-2 text-xs text-amber-800 underline" onClick={() => setImportErrors(null)}>Dismiss</button>
        </details>
      )}

      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <p className="max-w-xl text-sm text-gray-600">
          Stock is optional. Add a line for a category, or for one of its subcategories. Saving a bill deducts what was sold from the
          matching line (never below 0); out-of-stock items can still be billed.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          {canImport && (
            <>
              <a href="/api/stock/template" download className="btn-secondary no-print">⬇ Download Template</a>
              <button type="button" className="btn-secondary no-print" disabled={uploading} onClick={() => fileRef.current?.click()}>{uploading ? "Uploading…" : "⬆ Upload Stock"}</button>
              <input ref={fileRef} type="file" accept=".xlsx,.xls,.csv" className="hidden" aria-label="Stock file" onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
            </>
          )}
          <ExportCsvButton disabled={shown.length === 0} onExport={() => downloadCsv("stock", stockRows(shown), [...STOCK_COLUMNS])} />
          <button type="button" className="btn-primary" onClick={() => setAdding(true)}>+ Add Stock</button>
        </div>
      </div>

      {items.length > 0 && (
        <div className="mb-3 inline-flex gap-1 rounded-lg bg-gray-200 p-1" role="tablist" aria-label="Stock filter">
          {([["", "All"], ["low", `Low / Out (${low + out})`]] as const).map(([v, label]) => (
            <button key={v || "all"} role="tab" aria-selected={onlyLow === (v === "low")} onClick={() => router.replace(v ? `/stock?filter=${v}` : "/stock")} className={`min-h-[36px] rounded-md px-3 text-sm font-medium ${onlyLow === (v === "low") ? "bg-white text-indigo-700 shadow" : "text-gray-600"}`}>
              {label}
            </button>
          ))}
        </div>
      )}

      {items.length === 0 ? (
        <div className="card">
          <EmptyState icon="📦" title="No stock tracked yet" hint="Add stock for a category (e.g. Frame) or a subcategory (e.g. Frame › Rimless)." action={<button className="btn-primary" onClick={() => setAdding(true)}>+ Add Stock</button>} />
        </div>
      ) : (
        <>
          {shown.length === 0 && <div className="card mb-3"><EmptyState icon="✅" title="All stock levels are healthy" hint="Nothing is low or out of stock." /></div>}
          <ul className="space-y-2 md:hidden">
            {shown.map((s) => (
              <Row key={s.id} variant="card" item={s} onChange={replace} onAdjust={setAdjusting} onRemove={setRemoving} bulk={canDelete ? bulk : undefined} />
            ))}
          </ul>
          <div className="card hidden overflow-x-auto md:block">
            <table className="w-full">
              <thead className="border-b border-gray-200 bg-gray-50">
                <tr>
                  {canDelete && <th className="th w-10"><HeaderCheck bulk={bulk} ids={shown.map((s) => s.id)} /></th>}
                  <th className="th">Category</th>
                  <th className="th">SubCategory</th>
                  <th className="th">Product Name</th>
                  <th className="th">Stock Count</th>
                  <th className="th" title="Filled in as the price when this product is picked on a bill">Selling Price (₹)</th>
                  <th className="th" title="WhatsApp alert when stock reaches this level. 0 = no alerts for this product.">Low Stock Alert Level</th>
                  <th className="th">Status</th>
                  <th className="th" />
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {shown.map((s) => (
                  <Row key={s.id} variant="row" item={s} onChange={replace} onAdjust={setAdjusting} onRemove={setRemoving} bulk={canDelete ? bulk : undefined} />
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {canDelete && (
        <BulkBar
          bulk={bulk}
          noun="stock item"
          onDelete={async (ids) => {
            const r = await bulkDeleteRequest("/api/stock/bulk", ids);
            if (r.failed?.length) toast.error(`${r.failed.length} could not be deleted: ${r.failed[0].reason}`);
            if (r.deleted > 0) toast.success(`${r.deleted} deleted`);
            await load();
          }}
        />
      )}

      {adding && (
        <AddStockModal
          onCategoriesChange={(update) => mutateCategories((list) => (list ? update(list) : list), { revalidate: false })}
          categories={categories}
          existing={items}
          onClose={() => setAdding(false)}
          onSaved={async () => {
            setAdding(false);
            toast.success("Stock added");
            await load();
          }}
        />
      )}
      {adjusting && (
        <AdjustStockModal
          categories={categories}
          item={items.find((s) => s.id === adjusting.id) ?? adjusting}
          onClose={() => setAdjusting(null)}
          onSaved={(s) => {
            replace(s);
            setAdjusting(null);
            toast.success("Stock updated");
          }}
        />
      )}
      {removing && (
        <ConfirmDialog
          title="Stop tracking stock?"
          message={`"${removing.productName}" will no longer be tracked. It goes to the Recycle Bin and can be restored for 30 days. Bills are not affected.`}
          confirmLabel="Stop tracking"
          busy={busy}
          onConfirm={remove}
          onCancel={() => setRemoving(null)}
        />
      )}
    </>
  );
}

function AddStockModal({ categories, existing, onClose, onSaved, onCategoriesChange }: { categories: Category[]; existing: StockItem[]; onClose: () => void; onSaved: () => void; onCategoriesChange?: (update: (list: Category[]) => Category[]) => void }) {
  const [pick, setPick] = useState<CascadeValue>(EMPTY_CASCADE); // category -> subcategory -> variant
  const [productName, setProductName] = useState("");
  const [count, setCount] = useState("0");
  const [alert, setAlert] = useState("5");
  const [cost, setCost] = useState<CostValue>(blankCost());
  const [selling, setSelling] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const cat = categories.find((c) => String(c.id) === pick.categoryId);
  const sub = (cat?.subCategories ?? []).find((s) => String(s.id) === pick.subCategoryId);
  const variant = (sub?.variants ?? []).find((v) => String(v.id) === pick.variantId);
  const duplicate = !!cat && !!productName.trim() && existing.some((s) => s.categoryId === cat.id && (s.subCategoryId ?? null) === (sub ? sub.id : null) && (s.variantId ?? null) === (variant ? variant.id : null) && s.productName.trim().toLowerCase() === productName.trim().toLowerCase());

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!cat) return setError("Choose a category");
    if (!productName.trim()) return setError("Enter a product name");
    const costBody = costPayload(cost);
    if (typeof costBody === "string") return setError(costBody);
    if (duplicate) return setError(`A stock line named "${productName.trim()}" already exists here`);
    setBusy(true);
    setError("");
    try {
      await api("/api/stock", {
        method: "POST",
        json: { categoryId: cat.id, subCategoryId: sub?.id ?? null, variantId: variant?.id ?? null, productName, currentStock: count || 0, lowStockAlert: alert || 0, ...costBody, sellingPrice: selling },
      });
      onSaved();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <Modal title="Add Stock" onClose={onClose}>
      <form onSubmit={save} className="space-y-3">
        <div>
          <label className="label" htmlFor="st-cat">Category / Subcategory / Variant *</label>
          <CategoryCascade idPrefix="st" className="input" categories={categories} onCategoriesChange={onCategoriesChange} placeholder="Choose…" value={pick} onChange={setPick} autoFocus />
          <p className="mt-1 text-xs text-gray-500">Choose a category, then (optionally) its subcategory and variant. Each product is its own stock line; a bill that types a category, subcategory or variant by hand (without picking a product) uses the one line there, else the line above it.</p>
        </div>
        <div>
          <label className="label" htmlFor="st-name">Product Name *</label>
          <input id="st-name" className="input" value={productName} onChange={(e) => setProductName(e.target.value)} maxLength={80} placeholder="e.g. Rimless frames" />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label" htmlFor="st-count">Stock Count</label>
            <input id="st-count" className="input" type="number" inputMode="numeric" min="0" step="1" value={count} onChange={(e) => setCount(e.target.value)} />
          </div>
          <div>
            <label className="label" htmlFor="st-alert">Low Stock Alert Level</label>
            <input id="st-alert" className="input" type="number" inputMode="numeric" min="0" step="1" value={alert} onChange={(e) => setAlert(e.target.value)} />
          </div>
        </div>
        <p className="-mt-1 text-xs text-gray-500">Send WhatsApp alert when stock reaches the alert level. Set 0 to disable alerts for this product.</p>
        <div>
          <CostPriceField idPrefix="st" value={cost} onChange={setCost} optional />
          <p className="mt-1 text-xs text-gray-500">A received purchase updates it automatically (with its price without GST).</p>
        </div>
        <div>
          <label className="label" htmlFor="st-sell">Selling Price <span className="font-normal text-gray-500">(₹ per unit — optional)</span></label>
          <input id="st-sell" className="input" type="number" inputMode="decimal" min="0" step="any" placeholder="—" value={selling} onChange={(e) => setSelling(e.target.value)} />
          <p className="mt-1 text-xs text-gray-500">Filled in as the price when this product is picked on a bill (it can still be changed there).</p>
        </div>
        {duplicate && <p className="text-sm text-amber-700">A stock line named &quot;{productName.trim()}&quot; already exists here.</p>}
        {error && <p className="text-sm text-red-600">{error}</p>}
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn-primary" disabled={busy || duplicate}>{busy ? "Saving…" : "Add Stock"}</button>
        </div>
      </form>
    </Modal>
  );
}

function AdjustStockModal({ item, categories, onClose, onSaved }: { item: StockItem; categories: Category[]; onClose: () => void; onSaved: (s: StockItem) => void }) {
  const [quantity, setQuantity] = useState(String(item.currentStock));
  const [reason, setReason] = useState("");
  const [name, setName] = useState(item.productName);
  const [cost, setCost] = useState<CostValue>(costValueOf(item));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [history, setHistory] = useState<Adjustment[]>([]);

  useEffect(() => {
    api<Adjustment[]>(`/api/stock/${item.id}/adjust`).then(setHistory).catch(() => {});
  }, [item.id]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const n = Number(quantity);
    if (quantity.trim() === "" || !Number.isInteger(n) || n < 0) return setError("Enter the new quantity as a whole number, 0 or more");
    if (!name.trim()) return setError("Product name can't be empty");
    setBusy(true);
    setError("");
    try {
      const costBody = costPayload(cost);
      if (typeof costBody === "string") throw new Error(costBody);
      const changes: Record<string, unknown> = {};
      if (name.trim() !== item.productName) changes.productName = name;
      if (costBody.costPrice !== (item.costPrice ?? 0) || costBody.costPriceIncludesGst !== (item.costPriceIncludesGst ?? false) || costBody.costGstRate !== (item.costGstRate ?? null)) Object.assign(changes, costBody);
      if (Object.keys(changes).length > 0) await api(`/api/stock/${item.id}`, { method: "PUT", json: changes });
      onSaved(await api<StockItem>(`/api/stock/${item.id}/adjust`, { method: "POST", json: { quantity: n, reason: reason || undefined } }));
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <Modal title={`Adjust Stock — ${[item.category?.name, item.subCategory?.name, item.variant?.name].filter(Boolean).join(" › ")}`} onClose={onClose}>
      <form onSubmit={save} className="space-y-3">
        <p className="text-sm text-gray-600">
          Current stock: <b className="text-gray-900">{item.currentStock}</b>
        </p>
        <div>
          <label className="label" htmlFor="adj-cat">Category</label>
          <CategoryCascade idPrefix="adj" className="input" categories={categories} disabled value={{ categoryId: String(item.categoryId), subCategoryId: item.subCategoryId ? String(item.subCategoryId) : "", variantId: item.variantId ? String(item.variantId) : "" }} onChange={() => {}} />
          <p className="mt-1 text-xs text-gray-500">A stock line stays with its category. To track a different one, stop tracking this line and add a new one.</p>
        </div>
        <div>
          <label className="label" htmlFor="adj-name">Product Name</label>
          <input id="adj-name" className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
        </div>
        <CostPriceField idPrefix="adj" value={cost} onChange={setCost} />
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
