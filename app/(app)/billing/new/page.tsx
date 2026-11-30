"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { api } from "@/lib/api";
import { formatMoney, todayStr } from "@/lib/format";
import { openBillPdf } from "@/lib/pdf";
import { whatsappShareUrl } from "@/lib/whatsapp";
import { PAYMENT_MODES, type Bill, type Category, type Customer, type PaymentMode } from "@/lib/types";
import { PAYMENT_STATUS_LABELS, PAYMENT_STATUS_STYLES, round2, summarizePayments } from "@/lib/payments";
import { amountFromPercent, percentFromAmount } from "@/lib/discount";
import { categoryOptionLabel, stockState } from "@/lib/stock";
import CustomerPicker from "@/components/CustomerPicker";
import { Modal, PageHeader } from "@/components/ui";
import { useToast } from "@/components/Toast";
import { useShop } from "@/components/SessionContext";

interface Row {
  key: number;
  categoryId: string;
  description: string;
  price: string;
  quantity: string;
}

let rowKey = 1;
const newRow = (): Row => ({ key: rowKey++, categoryId: "", description: "", price: "", quantity: "1" });
const rowTotal = (r: Row) => (Number(r.price) || 0) * (Number(r.quantity) || 0);

interface PayRow {
  key: number;
  mode: PaymentMode;
  amount: string;
  note: string;
}
let payKey = 1;
// The first payment row is the "advance received". Its amount starts at 0 (= unpaid until money is entered).
const newPay = (patch: Partial<PayRow> = {}): PayRow => ({ key: payKey++, mode: "Cash", amount: "", note: "", ...patch });

const RX_BLANK = { odSph: "", odCyl: "", odAxis: "", osSph: "", osCyl: "", osAxis: "", add: "", pd: "", remarks: "" };
type RxForm = typeof RX_BLANK;

const selectAll = (e: React.FocusEvent<HTMLInputElement>) => e.target.select();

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
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [manual, setManual] = useState({ name: "", mobile: "", gender: "" });
  const [rows, setRows] = useState<Row[]>(() => [newRow()]);
  const [discountPercent, setDiscountPercent] = useState("");
  const [discountAmount, setDiscountAmount] = useState("");
  const [discountSource, setDiscountSource] = useState<"percent" | "amount">("percent"); // which box the user typed in last
  const [pays, setPays] = useState<PayRow[]>(() => [newPay({ amount: "0" })]);
  const [dueDate, setDueDate] = useState("");
  const [showRx, setShowRx] = useState(false);
  const [rx, setRx] = useState<RxForm>(RX_BLANK);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<Bill | null>(null); // bill just saved -> "share on WhatsApp?" prompt

  useEffect(() => {
    api<Category[]>("/api/categories").then(setCategories).catch((e) => toast.error(e.message));
  }, [toast]);

  // Pre-select a customer when arriving from a customer page (?customerId=)
  const preselect = params.get("customerId");
  useEffect(() => {
    if (!preselect) return;
    api<Customer>(`/api/customers/${preselect}`).then(setCustomer).catch(() => {});
  }, [preselect]);

  // ---- subtotal, discount (two linked boxes), total
  const subtotal = useMemo(() => round2(rows.reduce((s, r) => s + rowTotal(r), 0)), [rows]);
  const typedPercent = Number(discountPercent) || 0;
  const typedAmount = Number(discountAmount) || 0;
  const discountError =
    discountSource === "percent"
      ? typedPercent < 0 || typedPercent > 100
        ? "Discount % must be between 0 and 100"
        : ""
      : typedAmount < 0
        ? "Discount can't be negative"
        : typedAmount > subtotal && subtotal > 0
          ? "Discount can't be more than the subtotal"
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

  // ---- payments: the first row is the advance; extra rows allow split payments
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
  const hasName = !!customer || !!manual.name.trim();

  function validate(): string | null {
    const used = rows.filter((r) => r.categoryId || r.description.trim() || r.price);
    if (used.length === 0) return "Add at least one item";
    for (const [i, r] of used.entries()) {
      if (!r.categoryId && !r.description.trim()) return `Item ${i + 1}: choose a category or enter a description`;
      if (r.price === "" || Number(r.price) < 0 || Number.isNaN(Number(r.price))) return `Item ${i + 1}: enter a price`;
      const q = Number(r.quantity);
      if (!Number.isInteger(q) || q < 1) return `Item ${i + 1}: quantity must be at least 1`;
    }
    if (discountError) return discountError;
    for (const [i, p] of pays.entries()) {
      if (p.amount !== "" && !(Number(p.amount) >= 0)) return `Payment ${i + 1}: enter a valid amount`;
    }
    if (overpaid > 0) return `Payments are ${formatMoney(overpaid)} more than the bill total`;
    // name + mobile typed => the customer is saved automatically, so the mobile must be usable
    if (!customer && manual.name.trim() && manual.mobile.trim() && !/^\+?\d{7,15}$/.test(manual.mobile.replace(/[\s\-()]/g, ""))) {
      return "Enter a valid mobile number (or leave it empty)";
    }
    if (rxFilled && !hasName) return "Enter the customer's name to save the prescription";
    return null;
  }

  async function save(print: boolean) {
    const err = validate();
    if (err) return toast.error(err);

    // Open the tab now (inside the click) so the PDF isn't blocked as a popup after the async save.
    const pdfWindow = print ? window.open("", "_blank") : null;
    setSaving(true);
    try {
      const created = await api<Bill & { customerCreated?: boolean }>("/api/bills", {
        method: "POST",
        json: {
          customerId: customer?.id ?? null,
          customerName: manual.name,
          customerMobile: manual.mobile,
          customerGender: manual.gender || undefined,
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
            })),
        },
      });
      toast.success(created.customerCreated ? `Bill ${created.billNo} saved · customer added` : `Bill ${created.billNo} saved`);
      const full = await api<Bill>(`/api/bills/${created.id}`);
      if (print) await openBillPdf(full, shop, pdfWindow);
      setSaved(full); // ask whether to share on WhatsApp, then open the bill
      setSaving(false);
    } catch (e) {
      pdfWindow?.close();
      toast.error((e as Error).message);
      setSaving(false);
    }
  }

  const goToBill = () => saved && router.push(`/billing/${saved.id}`);

  return (
    <>
      <PageHeader title="New Bill" />

      {/* Section A — Customer */}
      <section className="card mb-4 p-4">
        <h2 className="mb-3 font-semibold text-gray-800">Customer <span className="text-xs font-normal text-gray-500">(optional)</span></h2>
        <CustomerPicker selected={customer} onSelect={setCustomer} manual={manual} onManualChange={(m) => setManual({ name: m.name, mobile: m.mobile, gender: m.gender ?? "" })} showGender />
      </section>

      {/* Section B — Items */}
      <section className="card mb-4 p-4">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="font-semibold text-gray-800">Bill Items</h2>
          <button type="button" className="btn-secondary" onClick={() => setRows((r) => [...r, newRow()])}>
            + Add Item
          </button>
        </div>

        <div className="space-y-3">
          {rows.map((r, i) => {
            const cat = categories.find((c) => String(c.id) === r.categoryId);
            const state = cat ? stockState(cat) : "off";
            const need = cat ? wanted.get(cat.id) ?? 0 : 0;
            return (
              <div key={r.key} className="rounded-lg border border-gray-200 bg-gray-50 p-3">
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wide text-gray-500">Item {i + 1}</span>
                  <button type="button" className="btn-icon -my-2 -mr-2" onClick={() => remove(r.key)} aria-label={`Remove item ${i + 1}`}>
                    🗑️
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-12">
                  <select
                    className="input col-span-2 sm:col-span-3"
                    value={r.categoryId}
                    onChange={(e) => update(r.key, { categoryId: e.target.value })}
                    aria-label="Category"
                  >
                    <option value="">Category…</option>
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {categoryOptionLabel(c)}
                      </option>
                    ))}
                  </select>
                  <input
                    className="input col-span-2 sm:col-span-4"
                    placeholder="Description"
                    value={r.description}
                    onChange={(e) => update(r.key, { description: e.target.value })}
                    aria-label="Description"
                  />
                  <input
                    className="input sm:col-span-2"
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="any"
                    placeholder="Price"
                    value={r.price}
                    onChange={(e) => update(r.key, { price: e.target.value })}
                    aria-label="Price"
                  />
                  <input
                    className="input sm:col-span-1"
                    type="number"
                    inputMode="numeric"
                    min="1"
                    step="1"
                    placeholder="Qty"
                    value={r.quantity}
                    onChange={(e) => update(r.key, { quantity: e.target.value })}
                    aria-label="Quantity"
                  />
                  <div className="col-span-2 flex items-center justify-end text-sm font-semibold text-gray-800 sm:col-span-2">
                    <span className="mr-2 text-xs font-normal text-gray-500 sm:hidden">Item total</span>
                    {formatMoney(rowTotal(r))}
                  </div>
                </div>
                {cat && state === "out" && (
                  <p className="mt-2 rounded bg-red-50 px-2 py-1 text-xs font-medium text-red-700">⚠️ {cat.name} is out of stock — you can still save this bill.</p>
                )}
                {cat && state !== "out" && state !== "off" && need > cat.currentStock && (
                  <p className="mt-2 rounded bg-amber-50 px-2 py-1 text-xs font-medium text-amber-800">
                    ⚠️ This bill uses {need} {cat.name}, but only {cat.currentStock} in stock — you can still save it.
                  </p>
                )}
                {cat && state === "low" && need <= cat.currentStock && (
                  <p className="mt-2 rounded bg-amber-50 px-2 py-1 text-xs font-medium text-amber-800">Low stock: only {cat.currentStock} {cat.name} left.</p>
                )}
              </div>
            );
          })}
        </div>

        <div className="mt-3 flex items-center justify-between border-t border-gray-200 pt-3 text-sm">
          <span className="text-gray-600">Items subtotal</span>
          <span className="font-semibold">{formatMoney(subtotal)}</span>
        </div>

        {/* Discount: type either box, the other follows */}
        <div className="mt-3 border-t border-gray-200 pt-3">
          <p className="label">Discount</p>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="mb-1 block text-xs text-gray-500" htmlFor="disc-pct">Discount %</label>
              <input
                id="disc-pct"
                className="input"
                type="number"
                inputMode="decimal"
                min="0"
                max="100"
                step="any"
                placeholder="0"
                value={shownPercent}
                onFocus={selectAll}
                onChange={(e) => {
                  setDiscountSource("percent");
                  setDiscountPercent(e.target.value);
                }}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-gray-500" htmlFor="disc-amt">Discount Amount (₹)</label>
              <input
                id="disc-amt"
                className="input"
                type="number"
                inputMode="decimal"
                min="0"
                step="any"
                placeholder="0"
                value={shownAmount}
                onFocus={selectAll}
                onChange={(e) => {
                  setDiscountSource("amount");
                  setDiscountAmount(e.target.value);
                }}
              />
            </div>
          </div>
          {discountError && <p role="alert" className="mt-2 text-sm text-red-600">{discountError}</p>}
          {discAmount > 0 && !discountError && (
            <p className="mt-2 text-sm font-medium text-green-700">
              Discount −{formatMoney(discAmount)} ({discPercent}%) · Subtotal {formatMoney(subtotal)} → Total {formatMoney(total)}
            </p>
          )}
        </div>
      </section>

      {/* Optional prescription */}
      <section className="card mb-4 p-4">
        <button
          type="button"
          className="flex min-h-[44px] w-full items-center justify-between gap-2 text-left"
          aria-expanded={showRx}
          onClick={() => setShowRx((v) => !v)}
        >
          <span className="font-semibold text-gray-800">👁️ Add Prescription <span className="text-xs font-normal text-gray-500">(optional)</span></span>
          <span className="text-gray-500">{showRx ? "▲ Hide" : "▼ Show"}</span>
        </button>
        {showRx && (
          <div className="mt-3 space-y-3">
            {([
              ["Right Eye (OD)", "od"],
              ["Left Eye (OS)", "os"],
            ] as const).map(([label, eye]) => (
              <fieldset key={eye} className="rounded-lg border border-gray-200 bg-gray-50 p-3">
                <legend className="px-1 text-sm font-semibold text-gray-700">{label}</legend>
                <div className="grid grid-cols-3 gap-2">
                  {(["Sph", "Cyl", "Axis"] as const).map((k) => {
                    const key = `${eye}${k}` as keyof RxForm;
                    return (
                      <div key={k}>
                        <label className="mb-1 block text-xs uppercase text-gray-500" htmlFor={`rx-${key}`}>{k}</label>
                        <input
                          id={`rx-${key}`}
                          className="input"
                          value={rx[key]}
                          maxLength={30}
                          placeholder={k === "Axis" ? "0-180" : "±0.00"}
                          onChange={(e) => setRx((x) => ({ ...x, [key]: e.target.value }))}
                        />
                      </div>
                    );
                  })}
                </div>
              </fieldset>
            ))}
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1 block text-xs uppercase text-gray-500" htmlFor="rx-add">ADD</label>
                <input id="rx-add" className="input" value={rx.add} maxLength={30} placeholder="+0.00" onChange={(e) => setRx((x) => ({ ...x, add: e.target.value }))} />
              </div>
              <div>
                <label className="mb-1 block text-xs uppercase text-gray-500" htmlFor="rx-pd">PD</label>
                <input id="rx-pd" className="input" value={rx.pd} maxLength={30} placeholder="mm" onChange={(e) => setRx((x) => ({ ...x, pd: e.target.value }))} />
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs uppercase text-gray-500" htmlFor="rx-remarks">Remarks</label>
              <textarea id="rx-remarks" className="input" rows={2} maxLength={1000} value={rx.remarks} onChange={(e) => setRx((x) => ({ ...x, remarks: e.target.value }))} />
            </div>
            {rxFilled && !hasName && <p className="text-sm text-amber-700">Enter the customer&apos;s name above so the prescription can be saved.</p>}
            {rxFilled && hasName && (
              <p className="text-xs text-green-700">✓ Saved as a prescription for {customer?.name || manual.name.trim()}{!customer && !manual.mobile.trim() ? " (name only)" : ""}, linked to this bill.</p>
            )}
          </div>
        )}
      </section>

      {/* Section C — Summary, advance & payment */}
      <section className="card mb-4 p-4">
        <div className="mb-4 text-center">
          <p className="text-sm text-gray-500">Bill Total</p>
          <p className="text-4xl font-bold text-indigo-700">{formatMoney(total)}</p>
          {discAmount > 0 && <p className="mt-1 text-sm font-medium text-green-700">You save {formatMoney(discAmount)} ({discPercent}%)</p>}
        </div>

        <div className="mb-2 flex items-center justify-between">
          <h3 className="font-semibold text-gray-800">Advance Received</h3>
          <button type="button" className="btn-secondary" onClick={() => setPays((ps) => [...ps, newPay({ amount: pay.amountDue > 0 ? String(pay.amountDue) : "" })])}>
            + Split / Add Payment
          </button>
        </div>

        <div className="mb-3 space-y-3">
          {pays.map((p, i) => (
            <div key={p.key} className="rounded-lg border border-gray-200 bg-gray-50 p-3">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wide text-gray-500">{i === 0 ? "Advance / payment" : `Payment ${i + 1}`}</span>
                {i > 0 && (
                  <button type="button" className="btn-icon -my-2 -mr-2" onClick={() => setPays((ps) => ps.filter((x) => x.key !== p.key))} aria-label={`Remove payment ${i + 1}`}>
                    🗑️
                  </button>
                )}
              </div>
              <div className="mb-2 grid grid-cols-4 gap-1.5" role="radiogroup" aria-label={`Payment ${i + 1} mode`}>
                {PAYMENT_MODES.map((m) => (
                  <button
                    key={m}
                    type="button"
                    role="radio"
                    aria-checked={p.mode === m}
                    onClick={() => updatePay(p.key, { mode: m })}
                    className={`min-h-[44px] rounded-lg border text-sm font-medium transition ${
                      p.mode === m ? "border-indigo-600 bg-indigo-600 text-white" : "border-gray-300 bg-white text-gray-700 hover:bg-gray-50"
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div className="flex gap-1.5">
                  <input
                    className="input min-w-0"
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="any"
                    placeholder="Amount (₹)"
                    aria-label={i === 0 ? "Advance amount" : `Payment ${i + 1} amount`}
                    value={p.amount}
                    onFocus={selectAll}
                    onChange={(e) => updatePay(p.key, { amount: e.target.value })}
                  />
                  {i === 0 && (
                    <button
                      type="button"
                      className="btn-secondary shrink-0 px-2 text-xs"
                      title="Customer pays the full amount"
                      onClick={() => updatePay(p.key, { amount: String(Math.max(0, round2(total - othersPaid(p.key)))) })}
                    >
                      Full
                    </button>
                  )}
                </div>
                <input
                  className="input"
                  placeholder="Note (e.g. UPI ref)"
                  aria-label={`Payment ${i + 1} note`}
                  value={p.note}
                  maxLength={200}
                  onChange={(e) => updatePay(p.key, { note: e.target.value })}
                />
              </div>
            </div>
          ))}
        </div>

        <div className="mb-3 grid grid-cols-3 gap-2 text-center">
          <div className="rounded-lg bg-gray-50 px-2 py-2">
            <p className="text-xs text-gray-500">Total</p>
            <p className="text-sm font-bold text-gray-900 sm:text-base">{formatMoney(total)}</p>
          </div>
          <div className="rounded-lg bg-green-50 px-2 py-2">
            <p className="text-xs text-green-700">Advance</p>
            <p className="text-sm font-bold text-green-700 sm:text-base">{formatMoney(pay.amountPaid)}</p>
          </div>
          <div className={`rounded-lg px-2 py-2 ${pay.amountDue > 0 ? "bg-red-50" : "bg-gray-50"}`}>
            <p className={`text-xs ${pay.amountDue > 0 ? "text-red-700" : "text-gray-500"}`}>Balance Due</p>
            <p className={`text-sm font-bold sm:text-base ${pay.amountDue > 0 ? "text-red-700" : "text-gray-900"}`}>{formatMoney(pay.amountDue)}</p>
          </div>
        </div>

        <div className="mb-3 flex items-center justify-between">
          <span className="text-sm text-gray-600">Payment status</span>
          <span className={`rounded-full px-3 py-1 text-xs font-semibold ${PAYMENT_STATUS_STYLES[pay.paymentStatus]}`}>
            {PAYMENT_STATUS_LABELS[pay.paymentStatus]}
          </span>
        </div>
        {overpaid > 0 && (
          <p role="alert" className="mb-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
            Payments are {formatMoney(overpaid)} more than the bill total.
          </p>
        )}

        {pay.amountDue > 0 && (
          <div className="mb-5">
            <label className="label" htmlFor="due-date">Due date <span className="font-normal text-gray-500">(optional — when the balance will be paid)</span></label>
            <input id="due-date" type="date" className="input" value={dueDate} min={todayStr()} onChange={(e) => setDueDate(e.target.value)} />
          </div>
        )}

        <div className="grid gap-2 sm:grid-cols-2">
          <button className="btn-primary min-h-[48px]" disabled={saving || overpaid > 0} onClick={() => save(false)}>
            {saving ? "Saving…" : "Save Bill"}
          </button>
          <button className="btn-secondary min-h-[48px]" disabled={saving || overpaid > 0} onClick={() => save(true)}>
            🖨️ Save &amp; Print
          </button>
        </div>
      </section>

      {/* After saving: offer to share on WhatsApp (the bill page also keeps a manual button) */}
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
    </>
  );
}
