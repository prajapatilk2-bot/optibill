"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { api } from "@/lib/api";
import { formatMoney, todayStr } from "@/lib/format";
import { openBillPdf } from "@/lib/pdf";
import { PAYMENT_MODES, type Bill, type Category, type Customer, type PaymentMode } from "@/lib/types";
import { PAYMENT_STATUS_LABELS, PAYMENT_STATUS_STYLES, round2, summarizePayments } from "@/lib/payments";
import CustomerPicker from "@/components/CustomerPicker";
import { PageHeader } from "@/components/ui";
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
  auto: boolean; // true = amount follows the bill total until the user types one
}
let payKey = 1;
const newPay = (patch: Partial<PayRow> = {}): PayRow => ({ key: payKey++, mode: "Cash", amount: "", note: "", auto: false, ...patch });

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
  const [manual, setManual] = useState({ name: "", mobile: "" });
  const [rows, setRows] = useState<Row[]>(() => [newRow()]);
  // One Cash row that follows the total = the usual "paid in full" sale. Remove it for an unpaid bill.
  const [pays, setPays] = useState<PayRow[]>(() => [newPay({ auto: true })]);
  const [dueDate, setDueDate] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api<Category[]>("/api/categories").then(setCategories).catch((e) => toast.error(e.message));
  }, [toast]);

  // Pre-select a customer when arriving from a customer page (?customerId=)
  const preselect = params.get("customerId");
  useEffect(() => {
    if (!preselect) return;
    api<Customer>(`/api/customers/${preselect}`).then(setCustomer).catch(() => {});
  }, [preselect]);

  const total = useMemo(() => round2(rows.reduce((s, r) => s + rowTotal(r), 0)), [rows]);

  // Payments: the "auto" row takes whatever the other rows haven't covered.
  const fixedPaid = pays.filter((p) => !p.auto).reduce((s, p) => s + (Number(p.amount) > 0 ? Number(p.amount) : 0), 0);
  const autoAmount = Math.max(0, round2(total - fixedPaid));
  const amountOf = (p: PayRow) => (p.auto ? (autoAmount > 0 ? String(autoAmount) : "") : p.amount);
  const payEntries = pays
    .map((p) => ({ mode: p.mode, amount: Number(amountOf(p)), note: p.note.trim() }))
    .filter((p) => p.amount > 0);
  const pay = summarizePayments(total, payEntries);
  const overpaid = round2(pay.amountPaid - total);
  const updatePay = (key: number, patch: Partial<PayRow>) => setPays((ps) => ps.map((p) => (p.key === key ? { ...p, ...patch } : p)));

  const update = (key: number, patch: Partial<Row>) =>
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const remove = (key: number) => setRows((rs) => (rs.length === 1 ? [newRow()] : rs.filter((r) => r.key !== key)));

  function validate(): string | null {
    const used = rows.filter((r) => r.categoryId || r.description.trim() || r.price);
    if (used.length === 0) return "Add at least one item";
    for (const [i, r] of used.entries()) {
      if (!r.categoryId && !r.description.trim()) return `Item ${i + 1}: choose a category or enter a description`;
      if (r.price === "" || Number(r.price) < 0 || Number.isNaN(Number(r.price))) return `Item ${i + 1}: enter a price`;
      const q = Number(r.quantity);
      if (!Number.isInteger(q) || q < 1) return `Item ${i + 1}: quantity must be at least 1`;
    }
    for (const [i, p] of pays.entries()) {
      const a = amountOf(p);
      if (a !== "" && !(Number(a) > 0)) return `Payment ${i + 1}: enter an amount greater than 0`;
    }
    if (overpaid > 0) return `Payments are ${formatMoney(overpaid)} more than the bill total`;
    return null;
  }

  async function save(print: boolean) {
    const err = validate();
    if (err) return toast.error(err);

    // Open the tab now (inside the click) so the PDF isn't blocked as a popup after the async save.
    const pdfWindow = print ? window.open("", "_blank") : null;
    setSaving(true);
    try {
      const bill = await api<Bill>("/api/bills", {
        method: "POST",
        json: {
          customerId: customer?.id ?? null,
          customerName: manual.name,
          customerMobile: manual.mobile,
          payments: payEntries.map((p) => ({ mode: p.mode, amount: p.amount, note: p.note })),
          dueDate: pay.amountDue > 0 && dueDate ? dueDate : undefined,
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
      toast.success(`Bill ${bill.billNo} saved`);
      if (print) {
        const full = await api<Bill>(`/api/bills/${bill.id}`);
        await openBillPdf(full, shop, pdfWindow);
      }
      router.push(`/billing/${bill.id}`);
    } catch (e) {
      pdfWindow?.close();
      toast.error((e as Error).message);
      setSaving(false);
    }
  }

  return (
    <>
      <PageHeader title="New Bill" />

      {/* Section A — Customer */}
      <section className="card mb-4 p-4">
        <h2 className="mb-3 font-semibold text-gray-800">Customer <span className="text-xs font-normal text-gray-500">(optional)</span></h2>
        <CustomerPicker selected={customer} onSelect={setCustomer} manual={manual} onManualChange={setManual} />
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
          {rows.map((r, i) => (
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
                      {c.name}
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
            </div>
          ))}
        </div>

        <div className="mt-3 flex items-center justify-between border-t border-gray-200 pt-3 text-sm">
          <span className="text-gray-600">Items total</span>
          <span className="font-semibold">{formatMoney(total)}</span>
        </div>
      </section>

      {/* Section C — Summary & Payment */}
      <section className="card mb-4 p-4">
        <div className="mb-4 text-center">
          <p className="text-sm text-gray-500">Bill Total</p>
          <p className="text-4xl font-bold text-indigo-700">{formatMoney(total)}</p>
        </div>

        {/* Payments */}
        <div className="mb-2 flex items-center justify-between">
          <h3 className="font-semibold text-gray-800">Payment</h3>
          <button
            type="button"
            className="btn-secondary"
            onClick={() => setPays((ps) => [...ps, newPay({ amount: pay.amountDue > 0 ? String(pay.amountDue) : "" })])}
          >
            + Add Payment
          </button>
        </div>

        {pays.length === 0 ? (
          <p className="mb-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">No payment added — this bill will be saved as <b>Unpaid</b>.</p>
        ) : (
          <div className="mb-3 space-y-3">
            {pays.map((p, i) => (
              <div key={p.key} className="rounded-lg border border-gray-200 bg-gray-50 p-3">
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wide text-gray-500">Payment {i + 1}</span>
                  <button type="button" className="btn-icon -my-2 -mr-2" onClick={() => setPays((ps) => ps.filter((x) => x.key !== p.key))} aria-label={`Remove payment ${i + 1}`}>
                    🗑️
                  </button>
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
                  <input
                    className="input"
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="any"
                    placeholder="Amount"
                    aria-label={`Payment ${i + 1} amount`}
                    value={amountOf(p)}
                    onChange={(e) => updatePay(p.key, { amount: e.target.value, auto: false })}
                  />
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
        )}

        <div className="mb-3 grid grid-cols-3 gap-2 text-center">
          <div className="rounded-lg bg-gray-50 px-2 py-2">
            <p className="text-xs text-gray-500">Total</p>
            <p className="text-sm font-bold text-gray-900 sm:text-base">{formatMoney(total)}</p>
          </div>
          <div className="rounded-lg bg-green-50 px-2 py-2">
            <p className="text-xs text-green-700">Paid</p>
            <p className="text-sm font-bold text-green-700 sm:text-base">{formatMoney(pay.amountPaid)}</p>
          </div>
          <div className={`rounded-lg px-2 py-2 ${pay.amountDue > 0 ? "bg-red-50" : "bg-gray-50"}`}>
            <p className={`text-xs ${pay.amountDue > 0 ? "text-red-700" : "text-gray-500"}`}>Due</p>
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
            <label className="label" htmlFor="due-date">Due date <span className="font-normal text-gray-500">(optional — when the rest will be paid)</span></label>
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
    </>
  );
}
