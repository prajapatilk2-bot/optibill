"use client";

import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { api } from "@/lib/api";
import { formatMoney, todayStr } from "@/lib/format";
import { whatsappShareUrl } from "@/lib/whatsapp";
import { PAYMENT_MODES, type Bill, type Category, type Customer, type PaymentMode } from "@/lib/types";
import { PAYMENT_STATUS_LABELS, PAYMENT_STATUS_STYLES, round2, summarizePayments } from "@/lib/payments";
import { amountFromPercent, lineDiscountAmount, percentFromAmount, type DiscountType } from "@/lib/discount";
import { categoryOptionLabel, stockState } from "@/lib/stock";
import BillCustomer, { EMPTY_BILL_CUSTOMER, type BillCustomerState } from "@/components/BillCustomer";
import { Modal, PageHeader } from "@/components/ui";
import { useToast } from "@/components/Toast";
import { useShop } from "@/components/SessionContext";

// ---------------------------------------------------------------- items
interface Row {
  key: number;
  categoryId: string;
  description: string;
  price: string;
  quantity: string;
  discOpen: boolean; // the small discount panel under the row
  discType: DiscountType;
  discValue: string;
}

let rowKey = 1;
const newRow = (): Row => ({ key: rowKey++, categoryId: "", description: "", price: "", quantity: "1", discOpen: false, discType: "PERCENT", discValue: "" });

const grossOf = (r: Row) => round2((Number(r.price) || 0) * (Number(r.quantity) || 0));
const discOf = (r: Row) => lineDiscountAmount(grossOf(r), r.discType, Number(r.discValue) || 0);

/** Same grid for the header and every row on tablet/desktop: # | Category | Description | Qty | Price | Disc | Total | ✕ */
const COLS = "md:grid-cols-[1.5rem_11rem_minmax(0,1fr)_3.75rem_5.75rem_5.25rem_6.25rem_1.75rem]";

// ---------------------------------------------------------------- payments
interface PayRow {
  key: number;
  mode: PaymentMode;
  amount: string;
  note: string;
}
let payKey = 1;
// The first payment row is the "advance received". It starts at 0 (= unpaid until money is entered).
const newPay = (patch: Partial<PayRow> = {}): PayRow => ({ key: payKey++, mode: "Cash", amount: "", note: "", ...patch });

// ---------------------------------------------------------------- prescription
const RX_BLANK = { odSph: "", odCyl: "", odAxis: "", osSph: "", osCyl: "", osAxis: "", add: "", pd: "", remarks: "" };
type RxForm = typeof RX_BLANK;

const selectAll = (e: React.FocusEvent<HTMLInputElement>) => e.target.select();
const LABEL = "block text-xs font-semibold text-gray-600";
const MOBILE_ONLY = "text-[10px] font-bold uppercase tracking-wide text-gray-500 md:hidden";

export default function NewBillPage() {
  return (
    <Suspense>
      <NewBill />
    </Suspense>
  );
}

function NewBill() {
  const router = useRouter();
  const toast = useToast();
  const params = useSearchParams();
  const shop = useShop();

  const [categories, setCategories] = useState<Category[]>([]);
  const [cust, setCust] = useState<BillCustomerState>(EMPTY_BILL_CUSTOMER);
  const [rows, setRows] = useState<Row[]>(() => [newRow()]);
  const [discountPercent, setDiscountPercent] = useState("");
  const [discountAmount, setDiscountAmount] = useState("");
  const [discountSource, setDiscountSource] = useState<"percent" | "amount">("percent"); // which box was typed in last
  const [pays, setPays] = useState<PayRow[]>(() => [newPay({ amount: "0" })]);
  const [dueDate, setDueDate] = useState("");
  const [showRx, setShowRx] = useState(false);
  const [rx, setRx] = useState<RxForm>(RX_BLANK);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<Bill | null>(null); // bill just saved -> "share on WhatsApp?" prompt

  useEffect(() => {
    api<Category[]>("/api/categories").then(setCategories).catch((e) => toast.error(e.message));
  }, [toast]);

  // Arriving from a customer page (?customerId=) links that customer straight away
  const preselect = params.get("customerId");
  useEffect(() => {
    if (!preselect) return;
    api<Customer>(`/api/customers/${preselect}`)
      .then((c) => setCust({ mobile: c.mobile, name: c.name, gender: c.gender ?? "", linked: c }))
      .catch(() => {});
  }, [preselect]);

  // ---- totals: line discounts -> items subtotal -> bill discount -> grand total
  const gross = useMemo(() => round2(rows.reduce((s, r) => s + grossOf(r), 0)), [rows]);
  const itemDiscounts = useMemo(() => round2(rows.reduce((s, r) => s + discOf(r), 0)), [rows]);
  const subtotal = round2(gross - itemDiscounts); // after the line discounts; the bill discount applies to this

  const typedPercent = Number(discountPercent) || 0;
  const typedAmount = Number(discountAmount) || 0;
  const discountError =
    discountSource === "percent"
      ? typedPercent < 0 || typedPercent > 100
        ? "Bill discount % must be between 0 and 100"
        : ""
      : typedAmount < 0
        ? "Bill discount can't be negative"
        : typedAmount > subtotal && subtotal > 0
          ? "Bill discount can't be more than the subtotal"
          : "";
  // Whichever box was typed in drives the other; both follow the items live.
  const discAmount =
    discountSource === "percent"
      ? amountFromPercent(subtotal, Math.min(100, Math.max(0, typedPercent)))
      : Math.min(subtotal, Math.max(0, round2(typedAmount)));
  const discPercent = discountSource === "percent" ? Math.min(100, Math.max(0, typedPercent)) : percentFromAmount(subtotal, discAmount);
  const shownPercent = discountSource === "percent" ? discountPercent : discPercent > 0 ? String(discPercent) : "";
  const shownAmount = discountSource === "amount" ? discountAmount : discAmount > 0 ? String(discAmount) : "";
  const total = round2(subtotal - discAmount);
  const savings = round2(itemDiscounts + discAmount);
  const savingsPct = gross > 0 ? round2((savings / gross) * 100) : 0;

  // ---- payments: the first row is the advance; extra rows allow a split payment
  const payEntries = pays
    .map((p) => ({ mode: p.mode, amount: Number(p.amount), note: p.note.trim() }))
    .filter((p) => p.amount > 0);
  const pay = summarizePayments(total, payEntries);
  const overpaid = round2(pay.amountPaid - total);
  const updatePay = (key: number, patch: Partial<PayRow>) => setPays((ps) => ps.map((p) => (p.key === key ? { ...p, ...patch } : p)));
  const othersPaid = (key: number) => pays.filter((p) => p.key !== key).reduce((s, p) => s + (Number(p.amount) > 0 ? Number(p.amount) : 0), 0);

  // ---- stock: how many of each stock-tracked category this bill would use
  const wanted = useMemo(() => {
    const m = new Map<number, number>();
    for (const r of rows) if (r.categoryId) m.set(Number(r.categoryId), (m.get(Number(r.categoryId)) ?? 0) + (Number(r.quantity) || 0));
    return m;
  }, [rows]);

  const update = (key: number, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const remove = (key: number) => setRows((rs) => (rs.length === 1 ? [newRow()] : rs.filter((r) => r.key !== key)));

  const rxFilled = showRx && Object.values(rx).some((v) => v.trim());
  const hasName = !!cust.linked || !!cust.name.trim();

  function rowError(r: Row, i: number): string | null {
    const g = grossOf(r);
    const v = Number(r.discValue) || 0;
    if (r.discValue !== "" && v < 0) return `Item ${i + 1}: discount can't be negative`;
    if (r.discType === "PERCENT" && v > 100) return `Item ${i + 1}: discount % must be between 0 and 100`;
    if (r.discType === "AMOUNT" && v > g && g > 0) return `Item ${i + 1}: discount can't be more than the item amount`;
    return null;
  }

  function validate(): string | null {
    const used = rows.filter((r) => r.categoryId || r.description.trim() || r.price);
    if (used.length === 0) return "Add at least one item";
    for (const [i, r] of used.entries()) {
      if (!r.categoryId && !r.description.trim()) return `Item ${i + 1}: choose a category or enter a description`;
      if (r.price === "" || Number(r.price) < 0 || Number.isNaN(Number(r.price))) return `Item ${i + 1}: enter a price`;
      const q = Number(r.quantity);
      if (!Number.isInteger(q) || q < 1) return `Item ${i + 1}: quantity must be at least 1`;
      const e = rowError(r, i);
      if (e) return e;
    }
    if (discountError) return discountError;
    for (const [i, p] of pays.entries()) {
      if (p.amount !== "" && !(Number(p.amount) >= 0)) return `Payment ${i + 1}: enter a valid amount`;
    }
    if (overpaid > 0) return `Payments are ${formatMoney(overpaid)} more than the bill total`;
    // name + mobile typed => the customer is saved automatically, so the mobile must be usable
    if (!cust.linked && cust.name.trim() && cust.mobile.trim() && !/^\+?\d{7,15}$/.test(cust.mobile.replace(/[\s\-()]/g, ""))) {
      return "Enter a valid mobile number (or leave it empty)";
    }
    if (rxFilled && !hasName) return "Enter the customer's name to save the prescription";
    return null;
  }

  /** Save the bill. `shareNow` = open WhatsApp straight away instead of asking first. */
  async function save(shareNow: boolean) {
    const err = validate();
    if (err) return toast.error(err);

    // Open the tab now (inside the click) so WhatsApp isn't blocked as a popup after the async save.
    const waWindow = shareNow ? window.open("", "_blank") : null;
    setSaving(true);
    try {
      const created = await api<Bill & { customerCreated?: boolean }>("/api/bills", {
        method: "POST",
        json: {
          customerId: cust.linked?.id ?? null,
          customerName: cust.name,
          customerMobile: cust.mobile,
          customerGender: cust.gender || undefined,
          discountAmount: discAmount,
          discountPercent: discPercent,
          payments: payEntries.map((p) => ({ mode: p.mode, amount: p.amount, note: p.note })),
          dueDate: pay.amountDue > 0 && dueDate ? dueDate : undefined,
          prescription: rxFilled ? rx : undefined,
          items: rows
            .filter((r) => r.categoryId || r.description.trim() || r.price)
            .map((r) => ({
              categoryId: r.categoryId ? Number(r.categoryId) : null,
              description: r.description,
              price: Number(r.price),
              quantity: Number(r.quantity),
              itemDiscountType: r.discType,
              itemDiscountValue: r.discValue === "" ? 0 : Number(r.discValue),
            })),
        },
      });
      toast.success(created.customerCreated ? `Bill ${created.billNo} saved · customer added` : `Bill ${created.billNo} saved`);
      const full = await api<Bill>(`/api/bills/${created.id}`);
      if (shareNow && waWindow) {
        waWindow.location.href = whatsappShareUrl(full, shop);
        router.push(`/billing/${full.id}`);
        return;
      }
      waWindow?.close();
      setSaved(full); // ask whether to share on WhatsApp, then open the bill
      setSaving(false);
    } catch (e) {
      waWindow?.close();
      toast.error((e as Error).message);
      setSaving(false);
    }
  }

  const goToBill = () => saved && router.push(`/billing/${saved.id}`);

  // keep the last item row focused-friendly: scroll the new row into view on phones
  const lastRowRef = useRef<HTMLDivElement>(null);

  return (
    <div className="pb-28 md:pb-0">
      <PageHeader title="New Bill" />

      {/* ---------------- Customer: Mobile | Name | Gender ---------------- */}
      <section className="card mb-3 p-3">
        <BillCustomer value={cust} onChange={setCust} />
      </section>

      {/* ---------------- Items table ---------------- */}
      <section className="card mb-3 p-3">
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-sm font-bold text-gray-800">Items</h2>
          <button
            type="button"
            className="btn-secondary min-h-[36px] px-3 text-sm"
            onClick={() => {
              setRows((r) => [...r, newRow()]);
              setTimeout(() => lastRowRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }), 50);
            }}
          >
            + Add Item
          </button>
        </div>

        <div role="table" aria-label="Bill items">
          <div role="row" className={`hidden gap-x-2 border-b-2 border-gray-300 pb-1.5 text-[11px] font-bold uppercase tracking-wide text-gray-700 md:grid ${COLS}`}>
            <span role="columnheader">#</span>
            <span role="columnheader">Category</span>
            <span role="columnheader">Description</span>
            <span role="columnheader" className="text-center">Qty</span>
            <span role="columnheader" className="text-right">Price</span>
            <span role="columnheader" className="text-center">Disc</span>
            <span role="columnheader" className="text-right">Total</span>
            <span role="columnheader" />
          </div>

          {rows.map((r, i) => {
            const cat = categories.find((c) => String(c.id) === r.categoryId);
            const state = cat ? stockState(cat) : "off";
            const need = cat ? wanted.get(cat.id) ?? 0 : 0;
            const g = grossOf(r);
            const d = discOf(r);
            const dPct = g > 0 ? round2((d / g) * 100) : 0;
            const err = rowError(r, i);
            return (
              <div
                key={r.key}
                role="row"
                ref={i === rows.length - 1 ? lastRowRef : undefined}
                className={`grid grid-cols-4 items-end gap-x-1.5 gap-y-1 border-b border-gray-200 py-2 md:items-center md:gap-x-2 ${COLS} ${i % 2 ? "bg-gray-50/60" : ""}`}
              >
                <span role="cell" className="hidden text-center text-xs font-semibold text-gray-500 md:block">{i + 1}</span>

                <div role="cell" className="order-1 col-span-3 md:order-none md:col-span-1">
                  <span className={MOBILE_ONLY}>Item {i + 1} · Category</span>
                  <select className="input-sm" value={r.categoryId} onChange={(e) => update(r.key, { categoryId: e.target.value })} aria-label="Category">
                    <option value="">Category…</option>
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {categoryOptionLabel(c)}
                      </option>
                    ))}
                  </select>
                </div>

                <div role="cell" className="order-3 col-span-4 md:order-none md:col-span-1">
                  <input className="input-sm" placeholder="Description" value={r.description} onChange={(e) => update(r.key, { description: e.target.value })} aria-label="Description" />
                </div>

                <div role="cell" className="order-4 md:order-none">
                  <span className={MOBILE_ONLY}>Qty</span>
                  <input
                    className="input-sm text-center"
                    type="number"
                    inputMode="numeric"
                    min="1"
                    step="1"
                    value={r.quantity}
                    onFocus={selectAll}
                    onChange={(e) => update(r.key, { quantity: e.target.value })}
                    aria-label="Quantity"
                  />
                </div>

                <div role="cell" className="order-5 md:order-none">
                  <span className={MOBILE_ONLY}>Price</span>
                  <input
                    className="input-sm text-right"
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="any"
                    placeholder="0"
                    value={r.price}
                    onChange={(e) => update(r.key, { price: e.target.value })}
                    aria-label="Price"
                  />
                </div>

                <div role="cell" className="order-6 md:order-none">
                  <span className={MOBILE_ONLY}>Disc</span>
                  <button
                    type="button"
                    aria-expanded={r.discOpen}
                    aria-label={`Item ${i + 1} discount`}
                    title="Discount on this item"
                    onClick={() => update(r.key, { discOpen: !r.discOpen })}
                    className={`h-10 w-full rounded-md border text-sm font-semibold ${
                      d > 0 ? "border-green-300 bg-green-50 text-green-700" : "border-gray-300 bg-white text-gray-500 hover:bg-gray-50"
                    }`}
                  >
                    {d > 0 ? `−${formatMoney(d).replace(/\.00$/, "")}` : "%"}
                  </button>
                </div>

                <div role="cell" className="order-7 text-right md:order-none">
                  <span className={MOBILE_ONLY}>Total</span>
                  {d > 0 && <p className="text-[10px] leading-none text-gray-400 line-through">{formatMoney(g)}</p>}
                  <p className="text-sm font-bold tabular-nums text-gray-900">{formatMoney(g - d)}</p>
                </div>

                <div role="cell" className="order-2 self-start text-right md:order-none md:self-center">
                  <button type="button" className="h-10 w-9 rounded-md text-gray-400 hover:bg-red-50 hover:text-red-600 md:h-8 md:w-7" onClick={() => remove(r.key)} aria-label={`Remove item ${i + 1}`}>
                    ✕
                  </button>
                </div>

                {/* optional discount on this one item */}
                {r.discOpen && (
                  <div role="cell" className="order-8 col-span-4 flex flex-wrap items-center gap-2 rounded-md bg-indigo-50/60 px-2 py-1.5 md:order-none md:col-span-full">
                    <span className="text-xs font-semibold text-gray-700">Item discount</span>
                    <div className="inline-flex overflow-hidden rounded-md border border-gray-300" role="radiogroup" aria-label={`Item ${i + 1} discount type`}>
                      {(["PERCENT", "AMOUNT"] as const).map((t) => (
                        <button
                          key={t}
                          type="button"
                          role="radio"
                          aria-checked={r.discType === t}
                          onClick={() => update(r.key, { discType: t })}
                          className={`h-9 w-10 text-sm font-semibold ${r.discType === t ? "bg-indigo-600 text-white" : "bg-white text-gray-600 hover:bg-gray-50"}`}
                        >
                          {t === "PERCENT" ? "%" : "₹"}
                        </button>
                      ))}
                    </div>
                    <input
                      className="input-sm w-24"
                      type="number"
                      inputMode="decimal"
                      min="0"
                      step="any"
                      placeholder={r.discType === "PERCENT" ? "% off" : "₹ off"}
                      aria-label={`Item ${i + 1} discount value`}
                      value={r.discValue}
                      onFocus={selectAll}
                      onChange={(e) => update(r.key, { discValue: e.target.value })}
                    />
                    <span className={`text-xs ${err ? "font-medium text-red-600" : "text-gray-600"}`}>
                      {err ? err.replace(/^Item \d+: /, "") : d > 0 ? `= ${formatMoney(d)} off (${dPct}%) → ${formatMoney(g - d)}` : "Enter a % or ₹ amount"}
                    </span>
                  </div>
                )}

                {cat && state === "out" && (
                  <p role="cell" className="order-9 col-span-4 rounded bg-red-50 px-2 py-1 text-xs font-medium text-red-700 md:order-none md:col-span-full">
                    ⚠️ {cat.name} is out of stock — you can still save this bill.
                  </p>
                )}
                {cat && state !== "out" && state !== "off" && need > cat.currentStock && (
                  <p role="cell" className="order-9 col-span-4 rounded bg-amber-50 px-2 py-1 text-xs font-medium text-amber-800 md:order-none md:col-span-full">
                    ⚠️ This bill uses {need} {cat.name}, but only {cat.currentStock} in stock — you can still save it.
                  </p>
                )}
              </div>
            );
          })}
        </div>

        {/* ---------------- Totals (right-aligned) ---------------- */}
        <div className="ml-auto mt-3 w-full max-w-sm space-y-1 text-sm">
          <div className="flex items-center justify-between">
            <span className="text-gray-600">Subtotal</span>
            <span className="font-medium tabular-nums">{formatMoney(gross)}</span>
          </div>
          {itemDiscounts > 0 && (
            <div className="flex items-center justify-between">
              <span className="text-gray-600">Item Discounts</span>
              <span className="font-medium tabular-nums text-green-700">− {formatMoney(itemDiscounts)}</span>
            </div>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-gray-600">Bill Discount</span>
            <span className="flex items-center gap-1">
              <input
                className="input-sm w-[4.25rem] text-right"
                type="number"
                inputMode="decimal"
                min="0"
                max="100"
                step="any"
                placeholder="%"
                aria-label="Bill discount %"
                value={shownPercent}
                onFocus={selectAll}
                onChange={(e) => {
                  setDiscountSource("percent");
                  setDiscountPercent(e.target.value);
                }}
              />
              <span className="text-xs text-gray-500">%</span>
              <input
                className="input-sm w-24 text-right"
                type="number"
                inputMode="decimal"
                min="0"
                step="any"
                placeholder="₹"
                aria-label="Bill discount amount"
                value={shownAmount}
                onFocus={selectAll}
                onChange={(e) => {
                  setDiscountSource("amount");
                  setDiscountAmount(e.target.value);
                }}
              />
              <span className="w-24 text-right font-medium tabular-nums text-green-700">{discAmount > 0 ? `− ${formatMoney(discAmount)}` : "—"}</span>
            </span>
          </div>
          {discountError && <p role="alert" className="text-right text-xs text-red-600">{discountError}</p>}
          <div className="flex items-center justify-between border-t-2 border-gray-300 pt-1.5">
            <span className="text-base font-bold text-gray-900">Grand Total</span>
            <span className="text-2xl font-bold tabular-nums text-indigo-700">{formatMoney(total)}</span>
          </div>
          {savings > 0 && (
            <p className="text-right text-xs font-semibold text-green-700">
              Savings: {formatMoney(savings)} ({savingsPct}%)
              {itemDiscounts > 0 && discAmount > 0 ? ` = ${formatMoney(itemDiscounts)} items + ${formatMoney(discAmount)} bill` : ""}
            </p>
          )}
        </div>
      </section>

      {/* ---------------- Payment ---------------- */}
      <section className="card mb-3 p-3">
        <div className="grid gap-x-4 gap-y-2 sm:grid-cols-2">
          <div>
            <label className={LABEL} htmlFor="advance">Advance Received</label>
            <div className="flex gap-1.5">
              <input
                id="advance"
                className="input-sm"
                type="number"
                inputMode="decimal"
                min="0"
                step="any"
                placeholder="₹ 0"
                aria-label="Advance amount"
                value={pays[0].amount}
                onFocus={selectAll}
                onChange={(e) => updatePay(pays[0].key, { amount: e.target.value })}
              />
              <button
                type="button"
                className="btn-secondary min-h-0 h-10 shrink-0 px-3 text-sm"
                title="Customer pays the full amount"
                onClick={() => updatePay(pays[0].key, { amount: String(Math.max(0, round2(total - othersPaid(pays[0].key)))) })}
              >
                Full
              </button>
            </div>
          </div>
          <div>
            <span className={LABEL}>Balance Due</span>
            <div className="flex h-10 items-center justify-between gap-2">
              <span className={`text-lg font-bold tabular-nums ${pay.amountDue > 0 ? "text-red-600" : "text-gray-900"}`}>{formatMoney(pay.amountDue)}</span>
              <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${PAYMENT_STATUS_STYLES[pay.paymentStatus]}`}>{PAYMENT_STATUS_LABELS[pay.paymentStatus]}</span>
            </div>
          </div>

          <div className="sm:col-span-2">
            <span className={LABEL}>Payment Mode</span>
            <div className="grid grid-cols-4 gap-1.5 sm:max-w-sm" role="radiogroup" aria-label="Payment 1 mode">
              {PAYMENT_MODES.map((m) => (
                <button
                  key={m}
                  type="button"
                  role="radio"
                  aria-checked={pays[0].mode === m}
                  onClick={() => updatePay(pays[0].key, { mode: m })}
                  className={`h-10 rounded-md border text-sm font-medium transition ${
                    pays[0].mode === m ? "border-indigo-600 bg-indigo-600 text-white" : "border-gray-300 bg-white text-gray-700 hover:bg-gray-50"
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>
          </div>

          <div className="sm:col-span-2 sm:max-w-sm">
            <input className="input-sm" placeholder="Payment note (optional, e.g. UPI ref)" aria-label="Payment 1 note" value={pays[0].note} maxLength={200} onChange={(e) => updatePay(pays[0].key, { note: e.target.value })} />
          </div>
        </div>

        {/* extra rows only when the customer pays in more than one way */}
        {pays.slice(1).map((p, k) => (
          <div key={p.key} className="mt-2 grid grid-cols-[5.5rem_minmax(0,1fr)_minmax(0,1.2fr)_2rem] items-center gap-1.5">
            <select className="input-sm" value={p.mode} aria-label={`Payment ${k + 2} mode`} onChange={(e) => updatePay(p.key, { mode: e.target.value as PaymentMode })}>
              {PAYMENT_MODES.map((m) => (
                <option key={m}>{m}</option>
              ))}
            </select>
            <input className="input-sm" type="number" inputMode="decimal" min="0" step="any" placeholder="₹ amount" aria-label={`Payment ${k + 2} amount`} value={p.amount} onFocus={selectAll} onChange={(e) => updatePay(p.key, { amount: e.target.value })} />
            <input className="input-sm" placeholder="Note" aria-label={`Payment ${k + 2} note`} value={p.note} maxLength={200} onChange={(e) => updatePay(p.key, { note: e.target.value })} />
            <button type="button" className="h-9 w-8 rounded-md text-gray-400 hover:bg-red-50 hover:text-red-600" onClick={() => setPays((ps) => ps.filter((x) => x.key !== p.key))} aria-label={`Remove payment ${k + 2}`}>
              ✕
            </button>
          </div>
        ))}
        <button
          type="button"
          className="mt-2 text-xs font-semibold text-indigo-600 hover:underline"
          onClick={() => setPays((ps) => [...ps, newPay({ amount: pay.amountDue > 0 ? String(pay.amountDue) : "" })])}
        >
          + Split payment (another mode)
        </button>

        {overpaid > 0 && (
          <p role="alert" className="mt-2 rounded-md bg-red-50 px-3 py-1.5 text-sm text-red-700">
            Payments are {formatMoney(overpaid)} more than the bill total.
          </p>
        )}
        {pay.amountDue > 0 && (
          <div className="mt-2 sm:max-w-xs">
            <label className={LABEL} htmlFor="due-date">Due Date <span className="font-normal text-gray-500">(optional)</span></label>
            <input id="due-date" type="date" className="input-sm" value={dueDate} min={todayStr()} onChange={(e) => setDueDate(e.target.value)} />
          </div>
        )}
      </section>

      {/* ---------------- Prescription (collapsible) ---------------- */}
      <section className="card mb-3 p-3">
        <button type="button" className="flex min-h-[40px] w-full items-center justify-between gap-2 text-left" aria-expanded={showRx} onClick={() => setShowRx((v) => !v)}>
          <span className="text-sm font-bold text-gray-800">👁️ Add Prescription <span className="text-xs font-normal text-gray-500">(optional)</span></span>
          <span className="text-xs text-gray-500">{showRx ? "▲ Hide" : "▼ Show"}</span>
        </button>
        {showRx && (
          <div className="mt-2 space-y-2">
            <div className="grid grid-cols-[2.25rem_repeat(3,minmax(0,1fr))] items-center gap-1.5">
              <span />
              {["SPH", "CYL", "AXIS"].map((h) => (
                <span key={h} className="text-center text-[11px] font-bold text-gray-600">{h}</span>
              ))}
              {([["OD", "od"], ["OS", "os"]] as const).map(([label, eye]) => (
                <div key={eye} className="contents">
                  <span className="text-sm font-bold text-gray-700" title={eye === "od" ? "Right eye" : "Left eye"}>{label}</span>
                  {(["Sph", "Cyl", "Axis"] as const).map((k) => {
                    const key = `${eye}${k}` as keyof RxForm;
                    return (
                      <input
                        key={k}
                        id={`rx-${key}`}
                        className="input-sm text-center"
                        aria-label={`${label} ${k}`}
                        value={rx[key]}
                        maxLength={30}
                        placeholder={k === "Axis" ? "0-180" : "±0.00"}
                        onChange={(e) => setRx((x) => ({ ...x, [key]: e.target.value }))}
                      />
                    );
                  })}
                </div>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-1.5 sm:max-w-sm">
              <div>
                <label className={LABEL} htmlFor="rx-add">ADD</label>
                <input id="rx-add" className="input-sm" value={rx.add} maxLength={30} placeholder="+0.00" onChange={(e) => setRx((x) => ({ ...x, add: e.target.value }))} />
              </div>
              <div>
                <label className={LABEL} htmlFor="rx-pd">PD</label>
                <input id="rx-pd" className="input-sm" value={rx.pd} maxLength={30} placeholder="mm" onChange={(e) => setRx((x) => ({ ...x, pd: e.target.value }))} />
              </div>
            </div>
            <div>
              <label className={LABEL} htmlFor="rx-remarks">Remarks</label>
              <textarea id="rx-remarks" className="input-sm h-auto py-1.5" rows={2} maxLength={1000} value={rx.remarks} onChange={(e) => setRx((x) => ({ ...x, remarks: e.target.value }))} />
            </div>
            {rxFilled && !hasName && <p className="text-xs text-amber-700">Enter the customer&apos;s name above so the prescription can be saved.</p>}
            {rxFilled && hasName && <p className="text-xs text-green-700">✓ Saved as a prescription for {cust.linked?.name || cust.name.trim()}, linked to this bill.</p>}
          </div>
        )}
      </section>

      {/* ---------------- Save buttons: sticky above the tab bar on phones ---------------- */}
      <div className="fixed inset-x-0 bottom-[calc(3.5rem+env(safe-area-inset-bottom))] z-30 border-t border-gray-200 bg-white/95 p-2 backdrop-blur md:static md:z-auto md:border-0 md:bg-transparent md:p-0">
        <div className="mx-auto grid max-w-6xl grid-cols-2 gap-2 md:ml-auto md:max-w-md">
          <button className="btn-primary min-h-[46px]" disabled={saving || overpaid > 0} onClick={() => save(false)}>
            {saving ? "Saving…" : "Save Bill"}
          </button>
          <button className="btn min-h-[46px] bg-green-600 text-white hover:bg-green-700 disabled:opacity-50" disabled={saving || overpaid > 0} onClick={() => save(true)}>
            Save &amp; Share WhatsApp
          </button>
        </div>
      </div>

      {/* After "Save Bill": offer to share on WhatsApp (the bill page also keeps a manual button) */}
      {saved && (
        <Modal title="Bill saved!" onClose={goToBill}>
          <p className="mb-1 text-sm text-gray-700">
            Bill <b>{saved.billNo}</b> · {formatMoney(saved.total)}
            {saved.amountDue > 0 && <span className="font-semibold text-red-600"> · Balance due {formatMoney(saved.amountDue)}</span>}
          </p>
          <p className="mb-4 text-sm text-gray-600">Share with customer?</p>
          <div className="grid gap-2 sm:grid-cols-2">
            <a
              href={whatsappShareUrl(saved, shop)}
              target="_blank"
              rel="noopener noreferrer"
              className="btn bg-green-600 text-white hover:bg-green-700"
              onClick={() => setTimeout(goToBill, 150)}
            >
              Share on WhatsApp
            </a>
            <button type="button" className="btn bg-gray-200 text-gray-800 hover:bg-gray-300" onClick={goToBill}>
              Skip
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
