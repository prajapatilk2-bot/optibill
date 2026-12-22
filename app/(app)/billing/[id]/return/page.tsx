"use client";

import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import useSWR from "swr";
import { api } from "@/lib/api";
import { formatMoney, formatDate } from "@/lib/format";
import { useUser } from "@/components/SessionContext";
import { hasPermission } from "@/lib/permissions";
import { PageHeader, Spinner } from "@/components/ui";
import { useToast } from "@/components/Toast";
import type { StockItem } from "@/lib/types";
import { REFUND_MODES, paise, planReturn, rupees, unitsValuePaise, type Disposition, type RefundMode, type ReturnType } from "@/lib/billReturn";

interface Line {
  id: number;
  description: string;
  quantity: number;
  returnedQty: number;
  remainingQty: number;
  remainingValue: number;
  returnable: boolean;
  whyNot: string | null;
}
interface Data {
  bill: { id: number; billNo: string; date: string; customerName: string | null; customerMobile: string | null; total: number; amountPaid: number; amountDue: number; returnCredit: number; refundedAmount: number };
  lines: Line[];
  returns: { id: number }[];
}
interface Pick {
  qty: string;
  disposition: Disposition;
}
interface NewRow {
  key: number;
  stockItemId: string;
  description: string;
  price: string;
  quantity: string;
}
type Choice = "FULL" | "PARTIAL" | "NONE";

const TYPE_LABEL: Record<ReturnType, string> = {
  REFUND: "Refund only: money back, no item comes back",
  RETURN: "Return + refund: the item comes back",
  EXCHANGE: "Exchange: the item comes back, another one goes out",
};
let rowKey = 1;

export default function ReturnPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const toast = useToast();
  const user = useUser();
  const { data, error, mutate } = useSWR<Data>(`/api/bills/${id}/returns`);
  const { data: stock } = useSWR<StockItem[]>(hasPermission(user, "manage_returns") && hasPermission(user, "view_stock") ? "/api/stock" : null);

  const [type, setType] = useState<ReturnType>("RETURN");
  const [picks, setPicks] = useState<Record<number, Pick>>({});
  const [newRows, setNewRows] = useState<NewRow[]>([]);
  const [choice, setChoice] = useState<Choice>("FULL");
  const [partial, setPartial] = useState("");
  const [mode, setMode] = useState<RefundMode>("Cash");
  const [extraAmt, setExtraAmt] = useState("");
  const [extraMode, setExtraMode] = useState<RefundMode>("Cash");
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  // one value per screen: pressing Save twice (or retrying after a dropped connection) can never record the same refund twice
  const attemptKey = useRef(typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`);

  const calc = useMemo(() => {
    if (!data) return null;
    const lines = data.lines;
    const chosen = lines.flatMap((l) => {
      const p = picks[l.id];
      const q = p ? Number(p.qty) : 0;
      return p && Number.isInteger(q) && q >= 1 && q <= l.remainingQty ? [{ line: l, qty: q, disposition: p.disposition, valueP: unitsValuePaise(q, l.remainingQty, paise(l.remainingValue)) }] : [];
    });
    const returnedValue = rupees(type === "REFUND" ? 0 : chosen.reduce((a, c) => a + c.valueP, 0));
    const newItems = type === "EXCHANGE" ? newRows.map((r) => ({ ...r, price_raw: r.price, price: Number(r.price), quantity: Number(r.quantity) })) : [];
    const newValue = rupees(newItems.reduce((a, r) => a + (Number.isFinite(r.price) && Number.isInteger(r.quantity) && r.quantity > 0 ? paise(rupees(paise(r.price)) * r.quantity) : 0), 0));
    const bill = { total: data.bill.total, returnCredit: data.bill.returnCredit, amountPaid: data.bill.amountPaid, refundedAmount: data.bill.refundedAmount };
    const base = { type, bill, returnedValue, newItemsValue: newValue, refunds: [], extras: [] as { mode: RefundMode; amount: number }[] };
    // what the bill allows, before any money is chosen
    const zero = planReturn({ ...base, refundOnly: 0 });
    const maxRefund = zero.maxRefund;
    // money paid back
    let refundAmt = 0;
    const exchangeBack = type === "EXCHANGE" && newValue < returnedValue;
    if (type === "REFUND" || type === "RETURN" || exchangeBack) refundAmt = choice === "FULL" ? maxRefund : choice === "PARTIAL" ? Number(partial) || 0 : 0;
    // extra money collected on an exchange
    const exchangeExtra = type === "EXCHANGE" && newValue > returnedValue;
    const defaultExtra = Math.max(0, Math.min(zero.maxExtra, newValue - returnedValue));
    const extraNum = exchangeExtra ? (extraAmt.trim() === "" ? defaultExtra : Number(extraAmt) || 0) : 0;
    const refunds = refundAmt > 0 ? [{ mode, amount: rupees(paise(refundAmt)) }] : [];
    const extras = extraNum > 0 ? [{ mode: extraMode, amount: rupees(paise(extraNum)) }] : [];
    const plan = planReturn({ ...base, refundOnly: type === "REFUND" ? refundAmt : 0, refunds, extras });
    return { chosen, newItems, returnedValue, newValue, maxRefund, zero, plan, refunds, extras, refundAmt, exchangeBack, exchangeExtra, defaultExtra };
  }, [data, type, picks, newRows, choice, partial, mode, extraAmt, extraMode]);

  if (!hasPermission(user, "manage_returns")) return <p className="p-6 text-sm text-gray-600">You do not have permission to handle returns and refunds.</p>;
  if (error) return <p className="p-6 text-sm text-red-600">{(error as Error).message}</p>;
  if (!data || !calc) return <Spinner />;
  const { bill, lines } = data;
  const nothingLeft = lines.every((l) => !l.returnable) && bill.amountPaid - bill.refundedAmount <= 0;

  const setPick = (lineId: number, patch: Partial<Pick> | null) =>
    setPicks((p) => {
      const n = { ...p };
      if (patch === null) delete n[lineId];
      else n[lineId] = { ...({ qty: "1", disposition: "INVENTORY" } as Pick), ...n[lineId], ...patch };
      return n;
    });

  const issues: string[] = [];
  if (type !== "REFUND" && calc.chosen.length === 0) issues.push("Tick the item(s) that came back");
  if (type === "EXCHANGE") {
    for (const [i, r] of calc.newItems.entries()) {
      if (!r.description.trim()) issues.push(`New item ${i + 1}: enter a name`);
      if (!r.price_raw.trim() || !Number.isFinite(r.price) || r.price <= 0) issues.push(`New item ${i + 1}: enter the price (more than 0)`);
      if (!Number.isInteger(r.quantity) || r.quantity < 1) issues.push(`New item ${i + 1}: enter the quantity`);
    }
    if (calc.newItems.length === 0) issues.push("Add the item given instead");
  }
  if (choice === "PARTIAL" && (type !== "EXCHANGE" || calc.exchangeBack) && !(Number(partial) > 0)) issues.push("Enter the refund amount");
  if (!calc.plan.ok) issues.push(...calc.plan.errors);

  async function save() {
    if (!calc || issues.length > 0) return;
    const p = calc.plan;
    const summary = [
      type === "REFUND" ? `Refund ${formatMoney(p.refundTotal)}` : type === "RETURN" ? `Return worth ${formatMoney(p.credit)}` : `Exchange: ${formatMoney(p.credit)} back, ${formatMoney(p.newItems)} given`,
      p.refundTotal > 0 && type !== "REFUND" ? `${formatMoney(p.refundTotal)} paid back by ${calc.refunds[0].mode}` : "",
      p.extraTotal > 0 ? `${formatMoney(p.extraTotal)} collected by ${calc.extras[0].mode}` : "",
      p.dueAfter > 0 ? `${formatMoney(p.dueAfter)} still due` : "",
    ].filter(Boolean).join("\n");
    if (!window.confirm(`Save this? It cannot be undone.\n\n${summary}`)) return;
    setSaving(true);
    try {
      const body = {
        type,
        reason: reason.trim() || null,
        clientKey: attemptKey.current,
        refundOnly: type === "REFUND" ? calc.refundAmt : undefined,
        items: type === "REFUND" ? [] : calc.chosen.map((c) => ({ billItemId: c.line.id, quantity: c.qty, disposition: c.disposition })),
        newItems: calc.newItems.map((r) => ({ stockItemId: r.stockItemId ? Number(r.stockItemId) : null, description: r.description.trim(), price: r.price, quantity: r.quantity })),
        refunds: calc.refunds,
        extras: calc.extras,
      };
      const r = await api<{ returnNo: string; duplicate?: boolean }>(`/api/bills/${id}/returns`, { method: "POST", json: body });
      toast.success(r.duplicate ? `${r.returnNo} was already saved` : `Saved ${r.returnNo}`);
      await mutate();
      router.push(`/billing/${id}`);
      router.refresh();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  const moneySelect = (value: RefundMode, onChange: (m: RefundMode) => void, idp: string) => (
    <select id={idp} className="input" value={value} onChange={(e) => onChange(e.target.value as RefundMode)}>
      {REFUND_MODES.map((m) => <option key={m} value={m}>{m}</option>)}
    </select>
  );
  const refundBlock = (title: string) => (
    <div className="space-y-2 rounded-lg border border-gray-200 p-3">
      <p className="font-medium text-gray-900">{title}</p>
      <p className="text-xs text-gray-500">Most that can be paid back: <b>{formatMoney(calc.maxRefund)}</b> (what the customer has paid and not had back yet{type !== "REFUND" ? ", after this change" : ""})</p>
      <div className="grid gap-2 sm:grid-cols-3">
        <div>
          <label className="label" htmlFor="rf-choice">Refund</label>
          <select id="rf-choice" className="input" value={choice} onChange={(e) => setChoice(e.target.value as Choice)}>
            <option value="FULL">Full refund ({formatMoney(calc.maxRefund)})</option>
            <option value="PARTIAL">Part of it: I will enter the amount</option>
            {type !== "REFUND" && <option value="NONE">No money back</option>}
          </select>
        </div>
        {choice === "PARTIAL" && (
          <div>
            <label className="label" htmlFor="rf-amt">Amount (₹)</label>
            <input id="rf-amt" className="input" type="number" min="0" step="any" value={partial} onChange={(e) => setPartial(e.target.value)} />
          </div>
        )}
        {choice !== "NONE" && (
          <div>
            <label className="label" htmlFor="rf-mode">Paid back by</label>
            {moneySelect(mode, setMode, "rf-mode")}
          </div>
        )}
      </div>
    </div>
  );

  return (
    <>
      <PageHeader title={`Return / Refund · Bill ${bill.billNo}`}>
        <Link href={`/billing/${bill.id}`} className="btn-secondary">← Back to bill</Link>
      </PageHeader>

      <div className="card mb-4 grid grid-cols-2 gap-3 p-4 text-sm sm:grid-cols-5">
        <div><p className="text-xs text-gray-500">Customer</p><p className="font-medium">{bill.customerName || "Walk-in"}</p><p className="text-xs text-gray-500">{formatDate(bill.date)}</p></div>
        <div><p className="text-xs text-gray-500">Bill total</p><p className="font-semibold">{formatMoney(bill.total)}</p></div>
        <div><p className="text-xs text-gray-500">Paid</p><p className="font-semibold">{formatMoney(bill.amountPaid)}</p></div>
        <div><p className="text-xs text-gray-500">Already paid back</p><p className="font-semibold">{formatMoney(bill.refundedAmount)}</p></div>
        <div><p className="text-xs text-gray-500">Still due</p><p className={`font-semibold ${bill.amountDue > 0 ? "text-red-600" : ""}`}>{formatMoney(bill.amountDue)}</p></div>
      </div>

      {nothingLeft ? (
        <p className="card p-4 text-sm text-gray-600">Everything on this bill has already been returned and refunded.</p>
      ) : (
        <div className="space-y-4">
          <div className="card space-y-3 p-4">
            <div>
              <label className="label" htmlFor="rt-type">What happened?</label>
              <select id="rt-type" className="input" value={type} onChange={(e) => { setType(e.target.value as ReturnType); setChoice("FULL"); setPartial(""); setExtraAmt(""); }}>
                {(Object.keys(TYPE_LABEL) as ReturnType[]).map((t) => <option key={t} value={t}>{TYPE_LABEL[t]}</option>)}
              </select>
              {type === "REFUND" && <p className="mt-1 text-xs text-gray-500">Cancelling an order? Choose “Return + refund” and tick the items, so the stock comes back and the unpaid balance is cancelled too.</p>}
            </div>

            {type !== "REFUND" && (
              <div>
                <p className="label">Which item(s) came back?</p>
                <ul className="divide-y divide-gray-100 rounded-lg border border-gray-200">
                  {lines.map((l) => {
                    const p = picks[l.id];
                    return (
                      <li key={l.id} className={`p-3 text-sm ${l.returnable ? "" : "bg-gray-50 text-gray-400"}`}>
                        <label className="flex items-start gap-2">
                          <input type="checkbox" className="mt-1 h-4 w-4" disabled={!l.returnable} checked={!!p} onChange={(e) => setPick(l.id, e.target.checked ? { qty: String(l.remainingQty) } : null)} />
                          <span className="min-w-0 flex-1">
                            <span className="font-medium">{l.description}</span>
                            <span className="block text-xs text-gray-500">
                              Bought {l.quantity}{l.returnedQty > 0 ? ` · already returned ${l.returnedQty}` : ""} · worth {formatMoney(l.remainingValue)} for the {l.remainingQty} left{l.whyNot && !l.returnable ? ` · ${l.whyNot}` : ""}
                            </span>
                          </span>
                        </label>
                        {p && (
                          <div className="mt-2 grid gap-2 pl-6 sm:grid-cols-3">
                            <div>
                              <label className="label" htmlFor={`q-${l.id}`}>How many came back</label>
                              <input id={`q-${l.id}`} className="input" type="number" min="1" max={l.remainingQty} step="1" value={p.qty} onChange={(e) => setPick(l.id, { qty: e.target.value })} />
                            </div>
                            <div className="sm:col-span-2">
                              <label className="label" htmlFor={`d-${l.id}`}>The returned item goes to</label>
                              <select id={`d-${l.id}`} className="input" value={p.disposition} onChange={(e) => setPick(l.id, { disposition: e.target.value as Disposition })}>
                                <option value="INVENTORY">Inventory (back in stock, can be sold again)</option>
                                <option value="SCRAP">Scrap (damaged / cannot be sold, stock is not increased)</option>
                              </select>
                            </div>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}

            {type === "EXCHANGE" && (
              <div>
                <p className="label">What is given instead?</p>
                <div className="space-y-2">
                  {newRows.map((r) => (
                    <div key={r.key} className="grid gap-2 rounded-lg border border-gray-200 p-3 sm:grid-cols-12">
                      <div className="sm:col-span-5">
                        <label className="label" htmlFor={`n-p-${r.key}`}>Product</label>
                        <select
                          id={`n-p-${r.key}`}
                          className="input"
                          value={r.stockItemId}
                          onChange={(e) => {
                            const s = stock?.find((x) => String(x.id) === e.target.value);
                            setNewRows((rs) => rs.map((x) => (x.key === r.key ? { ...x, stockItemId: e.target.value, description: s ? s.productName : x.description, price: s?.sellingPrice != null ? String(s.sellingPrice) : x.price } : x)));
                          }}
                        >
                          <option value="">Other item (not in stock list)</option>
                          {(stock ?? []).map((s) => <option key={s.id} value={s.id}>{s.productName}{s.category?.name ? ` (${s.category.name})` : ""} · {s.currentStock} in stock</option>)}
                        </select>
                      </div>
                      <div className="sm:col-span-3">
                        <label className="label" htmlFor={`n-d-${r.key}`}>Name on the bill</label>
                        <input id={`n-d-${r.key}`} className="input" value={r.description} onChange={(e) => setNewRows((rs) => rs.map((x) => (x.key === r.key ? { ...x, description: e.target.value } : x)))} />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="label" htmlFor={`n-q-${r.key}`}>Qty</label>
                        <input id={`n-q-${r.key}`} className="input" type="number" min="1" step="1" value={r.quantity} onChange={(e) => setNewRows((rs) => rs.map((x) => (x.key === r.key ? { ...x, quantity: e.target.value } : x)))} />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="label" htmlFor={`n-r-${r.key}`}>Price each (₹)</label>
                        <input id={`n-r-${r.key}`} className="input" type="number" min="0" step="any" value={r.price} onChange={(e) => setNewRows((rs) => rs.map((x) => (x.key === r.key ? { ...x, price: e.target.value } : x)))} />
                      </div>
                      <div className="sm:col-span-12 text-right">
                        <button type="button" className="text-xs text-red-600 hover:underline" onClick={() => setNewRows((rs) => rs.filter((x) => x.key !== r.key))}>Remove</button>
                      </div>
                    </div>
                  ))}
                  <button type="button" className="btn-secondary text-sm" onClick={() => setNewRows((rs) => [...rs, { key: rowKey++, stockItemId: "", description: "", price: "", quantity: "1" }])}>+ Add item given</button>
                </div>
              </div>
            )}
          </div>

          {/* Money */}
          <div className="card space-y-3 p-4">
            <h2 className="font-semibold text-gray-900">Money</h2>
            {type !== "REFUND" && (
              <div className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
                <div className="rounded-lg bg-gray-50 p-2"><p className="text-xs text-gray-500">Value of items that came back</p><p className="font-semibold">{formatMoney(calc.returnedValue)}</p></div>
                {type === "EXCHANGE" && <div className="rounded-lg bg-gray-50 p-2"><p className="text-xs text-gray-500">Value of items given instead</p><p className="font-semibold">{formatMoney(calc.newValue)}</p></div>}
                {type === "EXCHANGE" && <div className="rounded-lg bg-gray-50 p-2"><p className="text-xs text-gray-500">{calc.newValue >= calc.returnedValue ? "Customer pays more" : "Customer gets back"}</p><p className="font-semibold">{formatMoney(Math.abs(calc.newValue - calc.returnedValue))}</p></div>}
              </div>
            )}

            {(type === "REFUND" || type === "RETURN" || calc.exchangeBack) && refundBlock(type === "EXCHANGE" ? "Price went down: pay the difference back" : "Refund to the customer")}

            {calc.exchangeExtra && (
              <div className="space-y-2 rounded-lg border border-gray-200 p-3">
                <p className="font-medium text-gray-900">Price went up: customer pays the difference</p>
                <div className="grid gap-2 sm:grid-cols-3">
                  <div>
                    <label className="label" htmlFor="ex-amt">Collected now (₹)</label>
                    <input id="ex-amt" className="input" type="number" min="0" step="any" placeholder={String(calc.defaultExtra)} value={extraAmt} onChange={(e) => setExtraAmt(e.target.value)} />
                  </div>
                  <div>
                    <label className="label" htmlFor="ex-mode">Paid by</label>
                    {moneySelect(extraMode, setExtraMode, "ex-mode")}
                  </div>
                </div>
                <p className="text-xs text-gray-500">Anything not paid now stays as a balance due on the bill.</p>
              </div>
            )}

            {calc.plan.valueCapped && <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">Part of this bill was already refunded earlier, so these items are credited only for what is left on the bill (₹{formatMoney(calc.plan.credit).replace(/^₹/, "")}).</p>}
            {type !== "REFUND" && calc.plan.dueAfter > 0 && <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">The customer will still owe <b>{formatMoney(calc.plan.dueAfter)}</b> on this bill.</p>}
          </div>

          <div className="card space-y-3 p-4">
            <div>
              <label className="label" htmlFor="rt-reason">Reason (optional)</label>
              <input id="rt-reason" className="input" maxLength={200} placeholder="e.g. frame size did not fit" value={reason} onChange={(e) => setReason(e.target.value)} />
            </div>
            {issues.length > 0 && (
              <ul className="list-disc space-y-0.5 pl-5 text-sm text-red-700">{[...new Set(issues)].map((m) => <li key={m}>{m}</li>)}</ul>
            )}
            <div className="flex flex-wrap items-center gap-3">
              <button type="button" className="btn-primary" disabled={saving || issues.length > 0} onClick={() => void save()}>
                {saving ? "Saving…" : type === "REFUND" ? "Save refund" : type === "RETURN" ? "Save return" : "Save exchange"}
              </button>
              <span className="text-xs text-gray-500">This cannot be undone. The bill stays as it was; the return is recorded next to it.</span>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
