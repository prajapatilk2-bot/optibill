"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { api } from "@/lib/api";
import { formatMoney, todayStr } from "@/lib/format";
import { checkValue } from "@/lib/rx";
import { PAYMENT_MODES, type Bill, type Category, type Customer, type PaymentMode, type Prescription, type StockItem } from "@/lib/types";
import { readPayments } from "@/lib/payments";
import { toDateStr } from "@/lib/dates";
import { PAYMENT_STATUS_LABELS, PAYMENT_STATUS_STYLES, round2, summarizePayments } from "@/lib/payments";
import { amountFromPercent, percentFromAmount } from "@/lib/discount";
import { categoryOptionLabel, stockFor, stockState, subCategoryOptionLabel } from "@/lib/stock";
import { gstBreakdown, halfRate } from "@/lib/gst";
import BillCustomer, { EMPTY_BILL_CUSTOMER, type BillCustomerState } from "@/components/BillCustomer";
import CollectPayment from "@/components/CollectPayment";
import ProductPicker, { resetProductCache } from "@/components/ProductPicker";
import CategoryCascade, { cascadeText, type CascadeValue } from "@/components/CategoryCascade";
import { orderWithOffers } from "@/lib/offerItems";
import ActiveOffersPanel, { type PanelOffer } from "@/components/ActiveOffersPanel";
import MembershipPanel, { type MemberSelection } from "@/components/MembershipPanel";
import { benefitDiscounts, discountRules, giftBenefits, mobileKey, type DiscountBenefit } from "@/lib/benefits";
import CustomerRxPanel from "@/components/CustomerRxPanel";
import { DEFAULT_VALID_DAYS, MAX_VALID_DAYS } from "@/lib/quotationDates";
import { PageHeader } from "@/components/ui";
import { useToast } from "@/components/Toast";
import { useShop } from "@/components/SessionContext";
import AdvancePaymentRequest from "@/components/AdvancePaymentRequest";
import { useWhatsappStatus } from "@/lib/useWhatsappStatus";

// ---------------------------------------------------------------- items
interface Row {
  key: number;
  categoryId: string;
  subCategoryId: string; // optional, internal only
  variantId: string; // optional third level, internal only
  autoDesc: string; // the description this row filled in from the category / subcategory / variant ("" = none); typing over it stops the auto-fill
  stockItemId: string; // the stock product picked for this line ("" = typed by hand)
  description: string; // what the customer sees on their bill
  price: string;
  quantity: string;
  discPercent: string; // the two inline discount boxes: whichever was typed last drives the other
  discAmount: string;
  discSource: "percent" | "amount";
  gstRate: string; // GST % included in the price ("" = No GST); only used while GST is switched on
  parentKey: number | null; // set on an offer / free item: the key of the main row it belongs to
  deduct: boolean; // offer items only: take it out of stock (stockItemId is then the product)
  hidePrice: boolean; // display only: the printed bill leaves this line's price out
  listPrice: string; // display only: what a free line is worth ("" = not given)
}

let rowKey = 1;
const newRow = (gstRate = ""): Row => ({ key: rowKey++, categoryId: "", subCategoryId: "", variantId: "", autoDesc: "", stockItemId: "", description: "", price: "", quantity: "1", discPercent: "", discAmount: "", discSource: "percent", gstRate, parentKey: null, deduct: false, hidePrice: false, listPrice: "" });
/** An offer / free item under a main row: price 0 by default (editable: it may be a discounted item) */
const newOffer = (parentKey: number): Row => ({ ...newRow(), parentKey, price: "0" });
/** The row's GST rate: an offer item uses its main row's */
const gstOfRow = (r: Row, all: Row[]) => (r.parentKey != null ? all.find((x) => x.key === r.parentKey)?.gstRate ?? "" : r.gstRate);
/** Rows that end up on the bill: blank rows are dropped, and so are offer items without a description / with a blank main row */
const isUsedRow = (r: Row, all: Row[]): boolean =>
  r.parentKey == null
    ? !!(r.categoryId || r.description.trim() || r.price)
    : !!(r.description.trim() || (r.price !== "" && r.price !== "0")) && all.some((p) => p.key === r.parentKey && isUsedRow(p, all));
/** Item numbers count the main rows only (offer items hang under their main row) */
const mainNumbers = (all: Row[]) => {
  const m = new Map<number, number>();
  let n = 0;
  for (const r of all) m.set(r.key, r.parentKey == null ? ++n : n);
  return m;
};

const grossOf = (r: Row) => round2((Number(r.price) || 0) * (Number(r.quantity) || 0));
const discOf = (r: Row) => {
  const g = grossOf(r);
  return r.discSource === "percent"
    ? amountFromPercent(g, Math.min(100, Math.max(0, Number(r.discPercent) || 0)))
    : Math.min(g, Math.max(0, round2(Number(r.discAmount) || 0)));
};
/** What each inline box shows: the typed value in the driving box, the calculated one in the other */
const shownPct = (r: Row) => (r.discSource === "percent" ? r.discPercent : discOf(r) > 0 ? String(percentFromAmount(grossOf(r), discOf(r))) : "");
const shownAmt = (r: Row) => (r.discSource === "amount" ? r.discAmount : discOf(r) > 0 ? String(discOf(r)) : "");

/** Same grid for the header and every row on wide screens: # | Category | Product | Description | Qty | Price | Disc | Total | ✕ */
const COLS = "xl:grid-cols-[1.25rem_9.5rem_11rem_minmax(0,1fr)_3.5rem_5.25rem_10rem_6rem_1.5rem]";
/** …with a GST column between Disc and Total when GST is on */
const COLS_GST = "xl:grid-cols-[1.25rem_9.5rem_11rem_minmax(0,1fr)_3.5rem_5.25rem_10rem_6.75rem_6rem_1.5rem]";

// ---------------------------------------------------------------- payments
interface PayRow {
  key: number;
  mode: PaymentMode;
  amount: string;
  note: string;
  paidAt?: string; // when editing a bill: the time the payment was originally received (kept as is)
  source?: "tracking_link" | "manual"; // paid online from the tracking link / by hand (kept as is when editing)
  ref?: string;
  claimedAt?: string;
  channel?: "cod";
}
let payKey = 1;
// The first payment row is the "advance received". It starts at 0 (= unpaid until money is entered).
const newPay = (patch: Partial<PayRow> = {}): PayRow => ({ key: payKey++, mode: "Cash", amount: "", note: "", ...patch });

// ---------------------------------------------------------------- prescription
// R-ADD / L-ADD are the right / left eye ADD (prescription columns odAdd / osAdd); the older single ADD is only read for old prescriptions
const RX_BLANK = { odSph: "", odCyl: "", odAxis: "", osSph: "", osCyl: "", osAxis: "", odAdd: "", osAdd: "", pd: "", remarks: "" };
type RxForm = typeof RX_BLANK;

const selectAll = (e: React.FocusEvent<HTMLInputElement>) => e.target.select();
const LABEL = "block text-xs font-semibold text-gray-600";
const OFFER_LABEL = "block text-[10px] font-bold uppercase tracking-wide text-gray-500";
const MOBILE_ONLY = "text-[10px] font-bold uppercase tracking-wide text-gray-500 xl:hidden";

// ---------------------------------------------------------------- editing: bill -> form state
/** The bill's saved items as form rows. Discounts are loaded as exact rupee amounts (no rounding drift). */
function rowsFromBill(bill: Bill, gstOn: boolean): Row[] {
  const keyOf = new Map<number, number>(); // saved item id -> row key (offer items point at their main line)
  const rows = orderWithOffers(bill.items ?? []).map((it): Row => {
    const gross = round2(it.price * it.quantity);
    const key = rowKey++;
    keyOf.set(it.id, key);
    return {
      key,
      parentKey: it.parentItemId != null ? keyOf.get(it.parentItemId) ?? null : null,
      deduct: it.parentItemId != null && it.stockItemId != null,
      hidePrice: it.hidePrice === true,
      listPrice: it.listPrice != null && it.listPrice > 0 ? String(it.listPrice) : "",
      categoryId: it.categoryId != null ? String(it.categoryId) : "",
      subCategoryId: it.subCategoryId != null ? String(it.subCategoryId) : "",
      variantId: it.variantId != null ? String(it.variantId) : "",
      autoDesc: "",
      stockItemId: it.stockItemId != null ? String(it.stockItemId) : "",
      description: it.description,
      price: String(it.price),
      quantity: String(it.quantity),
      discPercent: "",
      discAmount: it.itemDiscount > 0 ? String(Math.min(gross, it.itemDiscount)) : "",
      discSource: "amount",
      gstRate: gstOn && it.gstRate != null ? String(it.gstRate) : "",
    };
  });
  return rows.length > 0 ? rows : [newRow()];
}

function paysFromBill(bill: Bill): PayRow[] {
  const list = readPayments(bill.payments);
  if (list.length === 0) return [newPay({ amount: "0" })];
  return list.map((p) => newPay({ mode: p.mode, amount: String(p.amount), note: p.note ?? "", paidAt: p.paidAt, source: p.source, ref: p.ref, claimedAt: p.claimedAt, channel: p.channel }));
}

const RX_FIELDS = ["odSph", "odCyl", "odAxis", "osSph", "osCyl", "osAxis", "odAdd", "osAdd", "pd", "remarks"] as const;

/**
 * The bill form, shared by "New Bill" (/billing/new) and "Edit Bill" (/billing/[id]/edit).
 * Pass `bill` to edit it: every field starts filled in and "Save Changes" replaces the bill with PUT /api/bills/[id].
 */
export default function BillForm({ bill, mode = "BILL" }: { bill?: Bill; mode?: "BILL" | "QUOTATION" }) {
  const editing = !!bill;
  // A quotation (estimate): no payment, no prescription, no stock; it is valid for a number of days instead
  const quotation = (bill?.type ?? mode) === "QUOTATION";
  const [validDays, setValidDays] = useState(String(bill?.quotationValidDays ?? DEFAULT_VALID_DAYS));
  const router = useRouter();
  const toast = useToast();
  const params = useSearchParams();
  const shop = useShop();
  const [categories, setCategories] = useState<Category[]>([]);
  const [stock, setStock] = useState<StockItem[]>([]);
  // (a deleted customer's name reads "Deleted Customer": start blank instead)
  const [cust, setCust] = useState<BillCustomerState>(() =>
    bill && !bill.customerDeleted ? { mobile: bill.customerMobile ?? "", name: bill.customerName ?? "", gender: "", linked: null } : EMPTY_BILL_CUSTOMER
  );
  const gstOn = shop.gstEnabled;
  const defaultGst = shop.defaultGstRate != null ? String(shop.defaultGstRate) : "";
  const [rows, setRows] = useState<Row[]>(() => (bill ? rowsFromBill(bill, gstOn) : [newRow(defaultGst)]));
  const [discountPercent, setDiscountPercent] = useState("");
  const [discountAmount, setDiscountAmount] = useState(bill && bill.discountAmount > 0 ? String(bill.discountAmount) : "");
  const [discountSource, setDiscountSource] = useState<"percent" | "amount">(bill ? "amount" : "percent"); // which box was typed in last
  const [appliedOffer, setAppliedOffer] = useState<number | undefined>(); // id of the last offer applied from the panel
  const [memSel, setMemSel] = useState<MemberSelection | null>(null); // membership sold / used on this (new) bill
  const gifted = useRef(new Set<string>()); // gift products already added (an offer / membership never adds its gift twice)
  const [pays, setPays] = useState<PayRow[]>(() => (bill ? paysFromBill(bill) : [newPay({ amount: "0" })]));
  // New bill: how much came in as Cash / UPI / Card (editing keeps the full payments list below)
  const [cashIn, setCashIn] = useState("");
  const [upiIn, setUpiIn] = useState("");
  const [cardIn, setCardIn] = useState("");
  const upiAmount = Number(upiIn) || 0;
  useEffect(() => resetProductCache(), []); // product lists (and their stock counts) are fetched fresh for each new form
  // "Request Payment" (advance asked for on WhatsApp before the bill is saved): one random key per billing screen, tied to the bill when it is saved
  const [pendingKey] = useState(() => Array.from({ length: 8 }, () => "abcdefghijklmnopqrstuvwxyz0123456789"[Math.floor(Math.random() * 36)]).join(""));
  const advanceAsked = useRef(false);
  const waStatus = useWhatsappStatus().status;
  const [walkin, setWalkin] = useState(false); // new bill only: walk-in / items ready now -> no automatic WhatsApp
  const [dueDate, setDueDate] = useState(bill?.dueDate ? toDateStr(new Date(bill.dueDate)) : "");
  const savedRx = bill?.prescriptions?.[0];
  const [showRx, setShowRx] = useState(!!savedRx);
  const [pickedRx, setPickedRx] = useState<Prescription | null>(null); // an existing prescription chosen for this bill
  useEffect(() => setPickedRx(null), [cust.linked?.id]); // a different customer: forget the picked prescription
  const [rx, setRx] = useState<RxForm>(() => {
    if (!savedRx) return RX_BLANK;
    const f = { ...RX_BLANK };
    for (const k of RX_FIELDS) f[k] = savedRx[k] ?? "";
    // a prescription saved before R-ADD / L-ADD existed has one ADD, which then shows in both fields
    if (!savedRx.odAdd) f.odAdd = savedRx.add ?? "";
    if (!savedRx.osAdd) f.osAdd = savedRx.add ?? "";
    return f;
  });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api<Category[]>("/api/categories").then(setCategories).catch((e) => toast.error(e.message));
    if (!quotation) api<StockItem[]>("/api/stock").then(setStock).catch(() => {}); // stock hints are a convenience (a quotation uses no stock)
  }, [toast]);

  // Arriving from a customer page (?customerId=) links that customer straight away
  const preselect = editing ? null : params.get("customerId");
  useEffect(() => {
    if (!preselect) return;
    api<Customer>(`/api/customers/${preselect}`)
      .then((c) => setCust({ mobile: c.mobile, name: c.name, gender: c.gender ?? "", linked: c }))
      .catch(() => {});
  }, [preselect]);

  // Editing: link the bill's saved customer again (the form then behaves exactly like a freshly picked customer)
  const linkedId = bill && !bill.customerDeleted ? bill.customerId : null;
  useEffect(() => {
    if (!linkedId) return;
    api<Customer>(`/api/customers/${linkedId}`)
      .then((c) => setCust((cur) => (cur.linked ? cur : { mobile: c.mobile, name: c.name, gender: c.gender ?? "", linked: c })))
      .catch(() => {}); // can't be loaded (e.g. not visible): the typed name / mobile stay as they are
  }, [linkedId]);

  // ---- totals: line discounts -> items subtotal -> bill discount -> grand total
  const gross = useMemo(() => round2(rows.reduce((s, r) => s + grossOf(r), 0)), [rows]);
  const manualDiscounts = useMemo(() => round2(rows.reduce((s, r) => s + discOf(r), 0)), [rows]);
  // Membership benefits (only once the customer's OTP is verified): the SAME maths the server uses, so the totals always agree.
  // Each line takes the single best rule on what is left after the discount typed on the line itself.
  const rowForBenefit = (r: Row) => {
    const st = r.stockItemId ? stock.find((x) => String(x.id) === r.stockItemId) : undefined; // a picked product decides its own category
    return {
      categoryId: st ? st.categoryId : r.categoryId ? Number(r.categoryId) : null,
      subCategoryId: st ? st.subCategoryId : r.subCategoryId ? Number(r.subCategoryId) : null,
      stockItemId: r.stockItemId ? Number(r.stockItemId) : null,
    };
  };
  const memberExtra = useMemo(() => {
    const m = new Map<number, number>();
    if (!memSel?.verified) return m;
    const rules = discountRules(memSel.benefits);
    if (rules.length === 0) return m;
    const extra = benefitDiscounts(rows.map((r) => ({ ...rowForBenefit(r), base: r.parentKey != null ? 0 : Math.max(0, round2(grossOf(r) - discOf(r))) })), rules);
    rows.forEach((r, i) => { if (extra[i] > 0) m.set(r.key, extra[i]); });
    return m;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, memSel, stock]);
  const memberDiscount = round2([...memberExtra.values()].reduce((s, v) => s + v, 0));
  const memberFee = memSel?.kind === "sell" ? memSel.price : 0; // the membership fee is its own line, never discounted
  const itemDiscounts = round2(manualDiscounts + memberDiscount);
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
  const total = round2(subtotal + memberFee - discAmount);
  // GST is inclusive: taken out of the prices, so the total does not change
  const gst = useMemo(
    () => gstBreakdown([...rows.map((r) => ({ total: grossOf(r) - discOf(r) - (memberExtra.get(r.key) ?? 0), gstRate: gstOn && gstOfRow(r, rows) ? Number(gstOfRow(r, rows)) : null })), ...(memberFee > 0 ? [{ total: memberFee, gstRate: null }] : [])], total),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rows, total, gstOn, memberExtra, memberFee]
  );
  const savings = round2(itemDiscounts + discAmount);
  const savingsPct = gross > 0 ? round2((savings / gross) * 100) : 0;

  // ---- payments: the first row is the advance; extra rows allow a split payment
  const payEntries = (
    editing
      ? pays.map((p) => ({ mode: p.mode, amount: Number(p.amount), note: p.note.trim(), paidAt: p.paidAt, source: p.source, ref: p.ref, claimedAt: p.claimedAt, channel: p.channel }))
      : ([["Cash", cashIn], ["UPI", upiIn], ["Card", cardIn]] as const).map(([mode, a]) => ({ mode: mode as PaymentMode, amount: Number(a), note: "", paidAt: undefined as string | undefined, source: undefined as "tracking_link" | "manual" | undefined, ref: undefined as string | undefined, claimedAt: undefined as string | undefined, channel: undefined as "cod" | undefined }))
  ).filter((p) => p.amount > 0);
  const pay = summarizePayments(total, payEntries);
  const overpaid = round2(pay.amountPaid - total);
  const updatePay = (key: number, patch: Partial<PayRow>) => setPays((ps) => ps.map((p) => (p.key === key ? { ...p, ...patch } : p)));
  const othersPaid = (key: number) => pays.filter((p) => p.key !== key).reduce((s, p) => s + (Number(p.amount) > 0 ? Number(p.amount) : 0), 0);

  // ---- stock: how many of each tracked stock line this bill would use: the product picked on the row, else the most specific line
  // (variant, then sub-category, then category)
  const lineOfRow = (r: Row) =>
    r.parentKey != null && !r.deduct ? null : // an offer item takes no stock unless asked to
    (r.stockItemId ? stock.find((s) => String(s.id) === r.stockItemId) : undefined) ??
    stockFor(stock, r.categoryId ? Number(r.categoryId) : null, r.subCategoryId ? Number(r.subCategoryId) : null, r.variantId ? Number(r.variantId) : null);
  const wanted = useMemo(() => {
    const m = new Map<number, number>();
    for (const r of rows) {
      const line = lineOfRow(r);
      if (line) m.set(line.id, (m.get(line.id) ?? 0) + (Number(r.quantity) || 0));
    }
    return m;
  }, [rows, stock]);

  // Editing: this bill's items already took their stock when it was saved, so only the extra counts
  const alreadyUsed = useMemo(() => {
    const m = new Map<number, number>();
    for (const it of bill?.items ?? []) {
      const line = (it.stockItemId != null ? stock.find((s) => s.id === it.stockItemId) : undefined) ?? stockFor(stock, it.categoryId, it.subCategoryId, it.variantId);
      if (line) m.set(line.id, (m.get(line.id) ?? 0) + it.quantity);
    }
    return m;
  }, [bill, stock]);

  /** The category / subcategory / variant of a row changed: the picked product no longer fits, and the description follows the choice
   *  (as "Lens Progressive Index 1.60") while it is empty or still what the row filled in itself; anything the user typed is kept. */
  function onCascade(r: Row, v: CascadeValue) {
    const text = cascadeText(categories, v);
    const follow = !r.stockItemId && (!r.description.trim() || r.description === r.autoDesc);
    update(r.key, { ...v, stockItemId: "", autoDesc: text, ...(follow ? { description: text } : {}) });
  }

  const update = (key: number, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const remove = (key: number) =>
    setRows((rs) => {
      const left = rs.filter((r) => r.key !== key && r.parentKey !== key); // removing a main item removes its offer items too
      return left.length === 0 ? [newRow(defaultGst)] : left;
    });
  /** "＋ Add offer / free item": a new linked line right under the main row (after its other offers) */
  const addOffer = (parentKey: number) =>
    setRows((rs) => {
      let at = rs.findIndex((r) => r.key === parentKey);
      while (at + 1 < rs.length && rs[at + 1].parentKey === parentKey) at++;
      return [...rs.slice(0, at + 1), newOffer(parentKey), ...rs.slice(at + 1)];
    });
  const numberOf = useMemo(() => mainNumbers(rows), [rows]);

  /** A gift product (free or at a special price) as a normal bill line: it takes stock and can be edited or removed like any other. */
  type Gift = { stockItemId: number; name: string; quantity: number; price: number; charge?: boolean; showPrice?: boolean };
  const giftRow = (g: Gift): Row => {
    const st = stock.find((x) => x.id === g.stockItemId);
    const charge = g.charge ?? g.price > 0; // an offer says so itself; a membership gift is charged when it has a price
    const price = charge ? g.price : 0;
    const worth = st?.sellingPrice != null && st.sellingPrice > 0 ? st.sellingPrice : 0; // what a free gift is worth, printed next to "Free"
    return {
      ...newRow(defaultGst),
      categoryId: st ? String(st.categoryId) : "",
      subCategoryId: st?.subCategoryId != null ? String(st.subCategoryId) : "",
      variantId: st?.variantId != null ? String(st.variantId) : "",
      stockItemId: String(g.stockItemId),
      description: price === 0 ? `Free: ${g.name}` : g.name,
      price: String(price),
      quantity: String(g.quantity),
      hidePrice: g.showPrice === false,
      listPrice: price === 0 && worth > 0 && g.showPrice !== false ? String(worth) : "",
    };
  };
  const addGifts = (tag: string, gifts: Gift[]) => {
    if (gifts.length === 0 || gifted.current.has(tag)) return;
    gifted.current.add(tag);
    setRows((rs) => [...rs.filter((r) => isUsedRow(r, rs)), ...gifts.map(giftRow)]); // blank rows make room for the gifts
  };

  // the customer's OTP was verified: the gift products of the membership are added once
  useEffect(() => {
    if (!memSel?.verified) return;
    addGifts(`m:${memSel.verified.challengeId}`, giftBenefits(memSel.benefits).map((g) => ({ stockItemId: g.stockItemId, name: g.name, quantity: g.quantity, price: g.price })));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [memSel?.verified?.challengeId]);

  /** Staff clicked an active offer / coupon: its discount goes on the whole bill, or on the linked products only; its gift is added. */
  function applyOffer(o: PanelOffer) {
    setAppliedOffer(o.id);
    if (o.discountValue > 0) {
      if (o.scopeType === "ALL") {
        if (o.discountType === "PERCENT") {
          setDiscountSource("percent");
          setDiscountPercent(String(o.discountValue));
          setDiscountAmount("");
        } else {
          setDiscountSource("amount");
          setDiscountAmount(String(o.discountValue));
          setDiscountPercent("");
        }
      } else {
        const rule: DiscountBenefit = { kind: "DISCOUNT", scope: o.scopeType, targetId: o.scopeId, targetName: o.scopeName, discountType: o.discountType, discountValue: o.discountValue };
        const amounts = benefitDiscounts(rows.map((r) => ({ ...rowForBenefit(r), base: r.parentKey != null ? 0 : grossOf(r) })), [rule]);
        if (amounts.every((a) => a <= 0)) toast.warning(`No item on this bill is ${o.scopeName ?? "linked to this offer"}, so no discount was added`);
        else setRows((rs) => rs.map((r, i) => (amounts[i] > 0 ? { ...r, discSource: "amount", discAmount: String(amounts[i]), discPercent: "" } : r)));
      }
    }
    if (o.giftStockItemId) addGifts(`o:${o.id}`, [{ stockItemId: o.giftStockItemId, name: o.giftName ?? "Gift", quantity: o.giftQuantity, price: o.giftPrice, charge: o.giftChargeInBill, showPrice: o.giftShowPrice }]);
  }

  const rxFilled = showRx && !pickedRx && Object.values(rx).some((v) => v.trim());
  const hasName = !!cust.linked || !!cust.name.trim();

  function rowError(r: Row, i: number): string | null {
    const g = grossOf(r);
    const pct = Number(r.discPercent) || 0;
    const amt = Number(r.discAmount) || 0;
    if (r.discSource === "percent" && (pct < 0 || pct > 100)) return `Item ${i + 1}: discount % must be between 0 and 100`;
    if (r.discSource === "amount" && (amt < 0 || (amt > g && g > 0))) return `Item ${i + 1}: discount can't be more than the item amount`;
    return null;
  }

  function validate(): string | null {
    if (quotation) {
      const d = Number(validDays);
      if (!Number.isInteger(d) || d < 1 || d > MAX_VALID_DAYS) return `Valid for must be a whole number of days, 1 to ${MAX_VALID_DAYS}`;
    }
    const used = rows.filter((r) => isUsedRow(r, rows));
    if (used.filter((r) => r.parentKey == null).length === 0) return "Add at least one item";
    const nums = mainNumbers(used);
    for (const r of used) {
      const isOffer = r.parentKey != null;
      const label = isOffer ? `Offer item under item ${nums.get(r.key)}` : `Item ${nums.get(r.key)}`;
      // the description is what the customer sees on their bill
      if (!r.description.trim()) return `${label}: enter a description (it is printed on the customer's bill)`;
      if (r.price === "" || Number(r.price) < 0 || Number.isNaN(Number(r.price))) return `${label}: enter a price`;
      const q = Number(r.quantity);
      if (!Number.isInteger(q) || q < 1) return `${label}: quantity must be at least 1`;
      if (isOffer && r.deduct && !r.stockItemId) return `${label}: choose the stock product to deduct, or untick "Deduct from stock"`;
      const e = rowError(r, (nums.get(r.key) ?? 1) - 1);
      if (e) return e;
    }
    if (discountError) return discountError;
    if (memSel) {
      if (mobileKey(cust.mobile).length < 10) return "A membership needs the customer's 10-digit mobile number";
      if (memSel.kind === "use" && !memSel.verified) return "Verify the customer's OTP to use their membership (or choose “Don't use”)";
    }
    for (const [i, p] of pays.entries()) {
      if (editing && p.amount !== "" && !(Number(p.amount) >= 0)) return `Payment ${i + 1}: enter a valid amount`;
    }
    for (const [label, v] of [["Cash", cashIn], ["UPI", upiIn], ["Card", cardIn]]) {
      if (!editing && v !== "" && !(Number(v) >= 0)) return `${label}: enter a valid amount`;
    }
    if (overpaid > 0) return `Payments are ${formatMoney(overpaid)} more than the bill total`;
    // name + mobile typed => the customer is saved automatically, so the mobile must be usable
    if (!cust.linked && cust.name.trim() && cust.mobile.trim() && !/^\+?\d{7,15}$/.test(cust.mobile.replace(/[\s\-()]/g, ""))) {
      return "Enter a valid mobile number (or leave it empty)";
    }
    if (cust.different && !cust.name.trim()) return "Enter the other person's name (or choose “Same person”)";
    if (rxFilled && !hasName) return "Enter the customer's name to save the prescription";
    return null;
  }

  /** Save the bill. The customer's WhatsApp message (if auto-send is on) is sent by the server in the background. */
  async function save() {
    const err = validate();
    if (err) return toast.error(err);
    const usedRows = rows.filter((r) => isUsedRow(r, rows));
    setSaving(true);
    try {
      const created = await api<Bill & { customerCreated?: boolean; whatsapp?: "sent" | "disconnected" | "none" }>(bill ? `/api/bills/${bill.id}` : "/api/bills", {
        method: bill ? "PUT" : "POST",
        json: {
          customerId: cust.linked?.id ?? null,
          customerName: cust.name,
          customerMobile: cust.mobile,
          customerGender: cust.gender || undefined,
          discountAmount: discAmount,
          discountPercent: discPercent,
          ...(quotation ? { type: "QUOTATION", quotationValidDays: Number(validDays) } : {}),
          ...(!quotation && !editing && walkin ? { isWalkin: true } : {}),
          // membership: only WHICH one + the customer's OTP proof; the server works out the fee and the discount itself
          ...(!quotation && !editing && memSel
            ? {
                membership: {
                  ...(memSel.kind === "use" ? { useMembershipId: memSel.membershipId } : { sellPlanId: memSel.planId }),
                  applyBenefits: memSel.kind === "use" || !!memSel.verified,
                  ...(memSel.verified ? { otpChallengeId: memSel.verified.challengeId, otpToken: memSel.verified.token } : {}),
                },
              }
            : {}),
          // new bill: the Cash / UPI / Card split (the balance is what is still due); editing: the full payments list
          ...(quotation
            ? {}
            : editing
            ? { payments: payEntries.map((p) => ({ mode: p.mode, amount: p.amount, note: p.note, paidAt: p.paidAt, source: p.source, ref: p.ref, claimedAt: p.claimedAt, channel: p.channel })) }
            : { cashAmount: Number(cashIn) || 0, upiAmount: Number(upiIn) || 0, cardAmount: Number(cardIn) || 0, dueAmount: pay.amountDue }),
          dueDate: pay.amountDue > 0 && dueDate ? dueDate : undefined,
          prescription: rxFilled ? rx : undefined,
          prescriptionId: !editing && pickedRx ? pickedRx.id : undefined,
          items: usedRows.map((r) => ({
              parentIndex: r.parentKey != null ? usedRows.findIndex((p) => p.key === r.parentKey) : null, // offer item: position of its main line
              categoryId: r.categoryId ? Number(r.categoryId) : null,
              subCategoryId: r.subCategoryId ? Number(r.subCategoryId) : null,
              variantId: r.variantId ? Number(r.variantId) : null,
              stockItemId: r.parentKey != null && !r.deduct ? null : r.stockItemId ? Number(r.stockItemId) : null, // an offer item only takes stock when asked to
              description: r.description,
              price: Number(r.price),
              quantity: Number(r.quantity),
              gstRate: gstOn && gstOfRow(r, rows) !== "" ? Number(gstOfRow(r, rows)) : null,
              itemDiscountType: r.discSource === "percent" ? "PERCENT" : "AMOUNT",
              itemDiscountValue: Number(r.discSource === "percent" ? r.discPercent : r.discAmount) || 0,
              hidePrice: r.hidePrice,
              listPrice: r.listPrice !== "" ? Number(r.listPrice) : null,
            })),
        },
      });
      if (!bill && quotation) {
        toast.success(`Quotation ${created.billNo} saved`);
        router.push(`/billing/${created.id}`);
        return;
      }
      if (bill) {
        toast.success(`${quotation ? "Quotation" : "Bill"} ${created.billNo} updated`);
        router.push(`/billing/${bill.id}`);
        return;
      }
      resetProductCache(); // stock counts changed
      if (advanceAsked.current) void api("/api/pending-payment/link", { method: "POST", json: { sessionKey: pendingKey, billId: created.id } }).catch(() => {}); // ties the advance payment request to this bill (audit)
      // The bill is saved either way; the toast says what is happening with the customer's WhatsApp message.
      if (created.whatsapp === "sent") toast.success("Bill saved ✓ — Sent on WhatsApp");
      else if (created.whatsapp === "disconnected") toast.warning("Bill saved ✓ — WhatsApp not sent (disconnected)");
      else toast.success(created.customerCreated ? "Bill saved ✓ · customer added" : "Bill saved ✓");
      router.push(`/billing/${created.id}${created.amountDue > 0 ? "?new=1" : ""}`); // a new bill with a balance: the bill page offers "Request Payment on WhatsApp"
    } catch (e) {
      toast.error((e as Error).message);
      setSaving(false);
    }
  }

  // keep the last item row focused-friendly: scroll the new row into view on phones
  const lastRowRef = useRef<HTMLDivElement>(null);

  return (
    <div className="pb-28 md:pb-0">
      <PageHeader title={bill ? `Edit ${quotation ? "Quotation" : "Bill"} ${bill.billNo}` : quotation ? "Create Quotation" : "New Bill"} />

      {/* ---------------- Customer: Mobile | Name | Gender ---------------- */}
      <section className="card mb-3 p-3">
        <BillCustomer value={cust} onChange={setCust} />
      </section>

      {/* ---------------- Saved prescriptions of the customer (new bill) ---------------- */}
      {!editing && !quotation && cust.linked && (
        <CustomerRxPanel customerId={cust.linked.id} picked={pickedRx} onPick={setPickedRx} />
      )}

      {/* ---------------- Items table ---------------- */}
      <section className="card mb-3 p-3">
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-sm font-bold text-gray-800">Items</h2>
          <button
            type="button"
            className="btn-secondary min-h-[36px] px-3 text-sm"
            onClick={() => {
              setRows((r) => [...r, newRow(defaultGst)]);
              setTimeout(() => lastRowRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }), 50);
            }}
          >
            + Add Item
          </button>
        </div>

        <div role="table" aria-label="Bill items">
          <div role="row" className={`hidden gap-x-2 border-b-2 border-gray-300 pb-1.5 text-[11px] font-bold uppercase tracking-wide text-gray-700 xl:grid ${gstOn ? COLS_GST : COLS}`}>
            <span role="columnheader">#</span>
            <span role="columnheader">Category</span>
            <span role="columnheader">Product</span>
            <span role="columnheader">Description</span>
            <span role="columnheader" className="text-center">Qty</span>
            <span role="columnheader" className="text-right">Price</span>
            <span role="columnheader" className="text-center">Disc (% / ₹)</span>
            {gstOn && <span role="columnheader" className="text-center">GST</span>}
            <span role="columnheader" className="text-right">Total</span>
            <span role="columnheader" />
          </div>

          {rows.map((r, i) => {
            const n = numberOf.get(r.key) ?? 1;
            // ---- an offer / free item: a slim line under its main row
            if (r.parentKey != null) {
              const od = discOf(r);
              const offerStock = r.deduct ? stock.find((x) => String(x.id) === r.stockItemId) : undefined;
              return (
                <div key={r.key} role="row" aria-label={`Offer item for item ${n}`} className="border-b border-gray-200 bg-amber-50/70 py-2 pl-3 pr-1 sm:pl-6">
                  <div className="flex flex-wrap items-end gap-x-2 gap-y-1.5">
                    <span className="mb-2 inline-flex shrink-0 items-center gap-1 rounded-full border border-amber-300 bg-amber-100 px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide text-amber-800" title="Offer item, printed under its main item">
                      <span aria-hidden>↳</span> Offer
                    </span>
                    <div className="min-w-[10rem] flex-1">
                      <span className={OFFER_LABEL}>Offer / free item</span>
                      <input className="input-sm" placeholder="e.g. Lens Cleaner 30 ML" value={r.description} onChange={(e) => update(r.key, { description: e.target.value })} aria-label={`Offer description for item ${n}`} />
                    </div>
                    <div className="w-16">
                      <span className={OFFER_LABEL}>Qty</span>
                      <input className="input-sm text-center" type="number" inputMode="numeric" min="1" step="1" value={r.quantity} onFocus={selectAll} onChange={(e) => update(r.key, { quantity: e.target.value })} aria-label={`Offer quantity for item ${n}`} />
                    </div>
                    <div className="w-24">
                      <span className={OFFER_LABEL}>Price</span>
                      <input className="input-sm text-right" type="number" inputMode="decimal" min="0" step="any" placeholder="0" value={r.price} onFocus={selectAll} onChange={(e) => update(r.key, { price: e.target.value })} aria-label={`Offer price for item ${n}`} />
                    </div>
                    <div className="w-24 pb-1.5 text-right">
                      <span className={OFFER_LABEL}>Total</span>
                      <p className="text-sm font-bold tabular-nums text-gray-900">{grossOf(r) - od === 0 ? <span className="text-amber-700">Free</span> : formatMoney(grossOf(r) - od)}</p>
                    </div>
                    <button type="button" className="mb-0.5 h-9 w-9 rounded-md text-gray-400 hover:bg-red-50 hover:text-red-600" onClick={() => remove(r.key)} aria-label={`Remove offer item for item ${n}`}>
                      ✕
                    </button>
                  </div>
                  {!quotation && (
                    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
                      <label className="flex min-h-[32px] cursor-pointer items-center gap-1.5 text-xs text-gray-700">
                        <input type="checkbox" className="h-4 w-4 accent-indigo-600" checked={r.deduct} onChange={(e) => update(r.key, { deduct: e.target.checked, ...(e.target.checked ? {} : { stockItemId: "" }) })} />
                        Deduct from stock
                      </label>
                      {r.deduct && (
                        <select className="input-sm max-w-xs" value={r.stockItemId} onChange={(e) => update(r.key, { stockItemId: e.target.value })} aria-label={`Stock product for the offer item of item ${n}`}>
                          <option value="">Choose stock product…</option>
                          {stock.map((x) => (
                            <option key={x.id} value={x.id}>
                              {x.category?.name ? `${x.category.name} › ` : ""}{x.productName} ({x.currentStock} in stock)
                            </option>
                          ))}
                        </select>
                      )}
                      {offerStock && offerStock.currentStock < (Number(r.quantity) || 0) && <span className="text-xs font-medium text-amber-700">⚠️ only {offerStock.currentStock} in stock: you can still save</span>}
                    </div>
                  )}
                </div>
              );
            }
            const cat = categories.find((c) => String(c.id) === r.categoryId);
            const subs = cat?.subCategories ?? [];
            const line = lineOfRow(r);
            const state = stockState(line);
            const need = line ? Math.max(0, (wanted.get(line.id) ?? 0) - (alreadyUsed.get(line.id) ?? 0)) : 0;
            const g = grossOf(r);
            const d = discOf(r);
            const err = rowError(r, n - 1);
            const stockName = line ? `${cat?.name}${line.subCategoryId ? " › " + subs.find((x) => x.id === line.subCategoryId)?.name : ""}` : "";
            return (
              <div
                key={r.key}
                role="row"
                ref={i === rows.length - 1 ? lastRowRef : undefined}
                className={`grid grid-cols-4 items-end gap-x-1.5 gap-y-1 border-b border-gray-200 py-2 xl:items-center xl:gap-x-2 ${gstOn ? COLS_GST : COLS} ${i % 2 ? "bg-gray-50/60" : ""}`}
              >
                <span role="cell" className="hidden text-center text-xs font-semibold text-gray-500 xl:block">{n}</span>

                {/* Category, then (only if it has any) an optional SubCategory underneath */}
                <div role="cell" className="order-1 col-span-3 space-y-1 xl:order-none xl:col-span-1">
                  <span className={MOBILE_ONLY}>Item {n} · Category</span>
                  <CategoryCascade categories={categories} onCategoriesChange={setCategories} labelPrefix={`Item ${n} `} value={{ categoryId: r.categoryId, subCategoryId: r.subCategoryId, variantId: r.variantId }} onChange={(v) => onCascade(r, v)} />
                </div>

                {/* Product: the stock products of this category (optional). Picking one fills the description and price, which stay editable. */}
                <div role="cell" className="order-3 col-span-4 xl:order-none xl:col-span-1">
                  <span className={MOBILE_ONLY}>Product</span>
                  <ProductPicker
                    categoryId={r.categoryId}
                    subCategoryId={r.subCategoryId}
                    variantId={r.variantId}
                    value={r.stockItemId}
                    ariaLabel={`Item ${n} product`}
                    onPick={(p) =>
                      update(
                        r.key,
                        p
                          ? {
                              stockItemId: String(p.id),
                              description: p.description || p.name,
                              autoDesc: "",
                              // a product from a deeper level than the row's choice files the row under that level too
                              ...(p.categoryId != null && String(p.categoryId) === r.categoryId ? { subCategoryId: p.subCategoryId != null ? String(p.subCategoryId) : r.subCategoryId, variantId: p.variantId != null ? String(p.variantId) : r.variantId } : {}),
                              ...(p.sellingPrice != null ? { price: String(p.sellingPrice) } : {}),
                            }
                          : { stockItemId: "" }
                      )
                    }
                  />
                </div>

                <div role="cell" className="order-3 col-span-4 xl:order-none xl:col-span-1">
                  <input className="input-sm" placeholder="Description (printed on the bill)" value={r.description} onChange={(e) => update(r.key, { description: e.target.value })} aria-label="Description" />
                </div>

                <div role="cell" className="order-4 xl:order-none">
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

                <div role="cell" className="order-5 xl:order-none">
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

                {/* Discount: two small inline boxes side by side. Type either one; the other follows. */}
                <div role="cell" className="order-7 col-span-4 xl:order-none xl:col-span-1">
                  <span className={MOBILE_ONLY}>Discount (% / ₹)</span>
                  <div className="flex gap-1">
                    <div className="relative min-w-0 flex-1">
                      <input
                        className={`input-sm pr-6 text-right ${err ? "border-red-400 bg-red-50" : ""}`}
                        type="number"
                        inputMode="decimal"
                        min="0"
                        max="100"
                        step="any"
                        placeholder="0"
                        aria-label={`Item ${n} discount %`}
                        aria-invalid={!!err}
                        title={err ?? "Discount in %"}
                        value={shownPct(r)}
                        onFocus={selectAll}
                        onChange={(e) => update(r.key, { discSource: "percent", discPercent: e.target.value })}
                      />
                      <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-xs font-semibold text-gray-400">%</span>
                    </div>
                    <div className="relative min-w-0 flex-1">
                      <span className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-xs font-semibold text-gray-400">₹</span>
                      <input
                        className={`input-sm pl-5 text-right ${err ? "border-red-400 bg-red-50" : ""}`}
                        type="number"
                        inputMode="decimal"
                        min="0"
                        step="any"
                        placeholder="0"
                        aria-label={`Item ${n} discount amount`}
                        aria-invalid={!!err}
                        title={err ?? "Discount in rupees"}
                        value={shownAmt(r)}
                        onFocus={selectAll}
                        onChange={(e) => update(r.key, { discSource: "amount", discAmount: e.target.value })}
                      />
                    </div>
                  </div>
                  {err && <p className="mt-0.5 text-[11px] font-medium text-red-600 xl:hidden">{err.replace(/^Item \d+: /, "")}</p>}
                </div>

                {gstOn && (
                  <div role="cell" className="order-8 col-span-4 xl:order-none xl:col-span-1">
                    <span className={MOBILE_ONLY}>GST (included in the price)</span>
                    <select className="input-sm" value={r.gstRate} onChange={(e) => update(r.key, { gstRate: e.target.value })} aria-label={`Item ${n} GST`}>
                      <option value="">No GST</option>
                      {shop.gstSlabs.map((sl) => (
                        <option key={sl.rate} value={sl.rate}>
                          {sl.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div role="cell" className="order-6 col-span-2 text-right xl:order-none xl:col-span-1">
                  <span className={MOBILE_ONLY}>Total</span>
                  {d + (memberExtra.get(r.key) ?? 0) > 0 && <p className="text-[10px] leading-none text-gray-400 line-through">{formatMoney(g)}</p>}
                  <p className="text-sm font-bold tabular-nums text-gray-900">{formatMoney(g - d - (memberExtra.get(r.key) ?? 0))}</p>
                  {(memberExtra.get(r.key) ?? 0) > 0 && <p className="text-[10px] font-semibold text-purple-700">🎟 −{formatMoney(memberExtra.get(r.key) ?? 0)} membership</p>}
                </div>

                <div role="cell" className="order-2 self-start text-right xl:order-none xl:self-center">
                  <button type="button" className="h-10 w-9 rounded-md text-gray-400 hover:bg-red-50 hover:text-red-600 xl:h-8 xl:w-6" onClick={() => remove(r.key)} aria-label={`Remove item ${n}`}>
                    ✕
                  </button>
                </div>

                {line && state === "out" && (!editing || need > 0) && (
                  <p role="cell" className="order-9 col-span-4 rounded bg-red-50 px-2 py-1 text-xs font-medium text-red-700 xl:order-none xl:col-span-full">
                    ⚠️ {stockName} is out of stock — you can still save this bill.
                  </p>
                )}
                {line && state !== "out" && need > line.currentStock && (
                  <p role="cell" className="order-9 col-span-4 rounded bg-amber-50 px-2 py-1 text-xs font-medium text-amber-800 xl:order-none xl:col-span-full">
                    ⚠️ This bill uses {need} {stockName}, but only {line.currentStock} in stock — you can still save it.
                  </p>
                )}
              </div>
            );
          })}
        </div>

        {/* ---------------- Active store offers (shown to billing staff) ---------------- */}
        {!quotation && (
          <div className="mt-4">
            <ActiveOffersPanel appliedId={appliedOffer} onApply={applyOffer} />
          </div>
        )}

        {/* ---------------- Totals (right-aligned) ---------------- */}
        <div className="ml-auto mt-3 w-full max-w-sm space-y-1 text-sm">
          <div className="flex items-center justify-between">
            <span className="text-gray-600">Subtotal</span>
            <span className="font-medium tabular-nums">{formatMoney(gross)}</span>
          </div>
          {manualDiscounts > 0 && (
            <div className="flex items-center justify-between">
              <span className="text-gray-600">Item Discounts</span>
              <span className="font-medium tabular-nums text-green-700">− {formatMoney(manualDiscounts)}</span>
            </div>
          )}
          {memberDiscount > 0 && (
            <div className="flex items-center justify-between">
              <span className="text-gray-600">Membership benefit{memSel ? ` (${memSel.name})` : ""}</span>
              <span className="font-medium tabular-nums text-purple-700">− {formatMoney(memberDiscount)}</span>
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
                  setAppliedOffer(undefined);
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
                  setAppliedOffer(undefined);
                  setDiscountAmount(e.target.value);
                }}
              />
              <span className="w-24 text-right font-medium tabular-nums text-green-700">{discAmount > 0 ? `− ${formatMoney(discAmount)}` : "—"}</span>
            </span>
          </div>
          {discountError && <p role="alert" className="text-right text-xs text-red-600">{discountError}</p>}
          {gst.hasGst && (
            <div className="space-y-0.5 rounded-md bg-indigo-50/60 px-2 py-1.5" aria-label="GST breakdown">
              <div className="flex items-center justify-between">
                <span className="text-gray-600">Taxable Amount</span>
                <span className="font-medium tabular-nums">{formatMoney(gst.taxable)}</span>
              </div>
              {gst.rows.map((g) => (
                <div key={g.rate} className="flex items-center justify-between text-xs">
                  <span className="text-gray-600">CGST ({halfRate(g.rate)}%) + SGST ({halfRate(g.rate)}%)</span>
                  <span className="font-medium tabular-nums">{formatMoney(g.gst)}</span>
                </div>
              ))}
              <div className="flex items-center justify-between">
                <span className="text-gray-600">Total GST</span>
                <span className="font-medium tabular-nums">{formatMoney(gst.totalGst)}</span>
              </div>
              {gst.nonGst > 0 && (
                <div className="flex items-center justify-between text-xs">
                  <span className="text-gray-500">Items without GST</span>
                  <span className="tabular-nums text-gray-600">{formatMoney(gst.nonGst)}</span>
                </div>
              )}
            </div>
          )}
          {memberFee > 0 && (
            <div className="flex items-center justify-between">
              <span className="text-gray-600">Membership fee{memSel ? ` (${memSel.name})` : ""}</span>
              <span className="font-medium tabular-nums">{formatMoney(memberFee)}</span>
            </div>
          )}
          <div className="flex items-center justify-between border-t-2 border-gray-300 pt-1.5">
            <span className="text-base font-bold text-gray-900">{gst.hasGst ? "Total (incl. GST)" : "Grand Total"}</span>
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

      {/* ---------------- Membership: sell one, or let a returning member use theirs (customer's OTP needed) ---------------- */}
      {!quotation && !editing && <MembershipPanel mobile={cust.mobile} onChange={setMemSel} />}

      {/* ---------------- Payment collection (new bill): Cash / UPI / Card ---------------- */}
      {!quotation && !editing && (
        <section className="card mb-3 p-3" aria-label="Payment collection">
          <h2 className="mb-2 text-sm font-bold uppercase tracking-wide text-gray-800">Payment Collection</h2>
          <p className="mb-3 text-sm text-gray-700">Total Bill: <b className="text-base tabular-nums">{formatMoney(total)}</b></p>
          <div className="grid max-w-md gap-2">
            {([["Cash", cashIn, setCashIn], ["UPI", upiIn, setUpiIn], ["Card", cardIn, setCardIn]] as const).map(([label, value, setter]) => (
              <div key={label} className="flex items-center gap-3">
                <label className="w-14 shrink-0 text-sm font-medium text-gray-700" htmlFor={`pay-${label}`}>{label}</label>
                <div className="relative flex-1">
                  <input id={`pay-${label}`} className="input-sm pl-6 text-right" type="number" inputMode="decimal" min="0" step="any" placeholder="0" aria-label={`${label} amount`} value={value} onFocus={selectAll} onChange={(e) => setter(e.target.value)} />
                  <span className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-sm text-gray-400">₹</span>
                </div>
              </div>
            ))}
          </div>
          <div>
            <AdvancePaymentRequest
              sessionKey={pendingKey}
              phone={cust.mobile}
              name={cust.name}
              amount={upiAmount}
              whatsappConnected={waStatus === "connected"}
              onSent={() => { advanceAsked.current = true; }}
              onVerified={(a) => setUpiIn((cur) => (Number(cur) > 0 ? cur : String(a)))}
            />
          </div>
          <div className="mt-3 grid max-w-md grid-cols-2 gap-2">
            <button type="button" className="btn-secondary min-h-0 h-10 px-2 text-sm" onClick={() => { setCashIn(String(total)); setUpiIn(""); setCardIn(""); }}>
              Fully Paid - Cash
            </button>
            <button type="button" className="btn-secondary min-h-0 h-10 px-2 text-sm" onClick={() => { setUpiIn(String(total)); setCashIn(""); setCardIn(""); }}>
              Fully Paid - UPI
            </button>
          </div>
          <div className="mt-3 flex max-w-md items-center justify-between border-t border-gray-200 pt-2">
            <span className="text-sm font-semibold text-gray-700">Balance Due</span>
            <span className={`text-lg font-bold tabular-nums ${pay.amountDue > 0 ? "text-orange-600" : "text-green-700"}`}>{formatMoney(pay.amountDue)}</span>
          </div>
          {overpaid > 0 && (
            <p role="alert" className="mt-2 max-w-md rounded-md bg-red-50 px-3 py-1.5 text-sm text-red-700">Payments are {formatMoney(overpaid)} more than the bill total.</p>
          )}
          {overpaid <= 0 && pay.amountDue > 0 && total > 0 && (
            <p className="mt-2 max-w-md rounded-md bg-orange-50 px-3 py-1.5 text-sm text-orange-800">⚠️ {formatMoney(pay.amountDue)} will be recorded as credit / due.</p>
          )}
          {pay.amountDue > 0 && (
            <div className="mt-2 sm:max-w-xs">
              <label className={LABEL} htmlFor="due-date">Due Date <span className="font-normal text-gray-500">(optional)</span></label>
              <input id="due-date" type="date" className="input-sm" value={dueDate} min={todayStr()} onChange={(e) => setDueDate(e.target.value)} />
            </div>
          )}
        </section>
      )}

      {!quotation && editing && (
      <section className="card mb-3 p-3">
        <div className="grid gap-x-4 gap-y-2 sm:grid-cols-2">
          <div>
            <label className={LABEL} htmlFor="advance">{editing ? "Amount Received" : "Advance Received"}</label>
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
            <input id="due-date" type="date" className="input-sm" value={dueDate} min={editing ? undefined : todayStr()} onChange={(e) => setDueDate(e.target.value)} />
          </div>
        )}
      </section>
      )}

      {!quotation && (
      <section className="card mb-3 p-3">
        <button type="button" className="flex min-h-[40px] w-full items-center justify-between gap-2 text-left" aria-expanded={showRx} onClick={() => setShowRx((v) => !v)}>
          <span className="text-sm font-bold text-gray-800">👁️ {savedRx ? "Prescription" : "Add Prescription"} <span className="text-xs font-normal text-gray-500">(optional)</span></span>
          <span className="text-xs text-gray-500">{showRx ? "▲ Hide" : "▼ Show"}</span>
        </button>
        {showRx && pickedRx && (
          <p className="mt-2 rounded-md bg-green-50 px-3 py-2 text-sm text-green-800">
            ✓ The prescription of {pickedRx.date} (picked above) will be linked to this bill. <button type="button" className="font-semibold underline" onClick={() => setPickedRx(null)}>Use a new one instead</button>
          </p>
        )}
        {showRx && !pickedRx && (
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
            {/* R-ADD and L-ADD side by side (the ADD of each eye), then the PD */}
            <div className="grid grid-cols-2 gap-1.5 sm:max-w-sm">
              {(["odAdd", "osAdd"] as const).map((key) => (
                <div key={key}>
                  <label className={LABEL} htmlFor={`rx-${key}`}>{key === "odAdd" ? "R-ADD" : "L-ADD"} <span className="font-normal text-gray-400">(optional)</span></label>
                  <input
                    id={`rx-${key}`}
                    className="input-sm text-center"
                    inputMode="decimal"
                    autoComplete="off"
                    aria-label={key === "odAdd" ? "R-ADD (right eye)" : "L-ADD (left eye)"}
                    value={rx[key]}
                    maxLength={30}
                    placeholder="+0.00"
                    onChange={(e) => setRx((x) => ({ ...x, [key]: e.target.value }))}
                    onBlur={() => {
                      // tidy a valid value (1.5 -> +1.50); anything else is left exactly as typed
                      const r = checkValue("add", rx[key]);
                      if (!("error" in r) && r.value !== rx[key]) setRx((x) => ({ ...x, [key]: r.value }));
                    }}
                  />
                </div>
              ))}
            </div>
            <div className="sm:max-w-[11rem]">
              <label className={LABEL} htmlFor="rx-pd">PD</label>
              <input id="rx-pd" className="input-sm" value={rx.pd} maxLength={30} placeholder="mm" onChange={(e) => setRx((x) => ({ ...x, pd: e.target.value }))} />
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
      )}


      {/* ---------------- Collect payment: the shop's UPI QR(s) to show the customer ---------------- */}
      {!quotation && total > 0 && (
        <div className="mb-3">
          <CollectPayment shop={shop} amountDue={pay.amountDue} billNo={bill?.billNo} note="Show this to customer to collect payment" />
        </div>
      )}

      {/* ---------------- Quotation: how long the price holds ---------------- */}
      {quotation && (
        <section className="card mb-3 p-3" aria-label="Quotation validity">
          <label className={LABEL} htmlFor="q-days">Valid for</label>
          <div className="flex items-center gap-2">
            <input id="q-days" className="input-sm w-24 text-right" type="number" inputMode="numeric" min="1" max={MAX_VALID_DAYS} step="1" value={validDays} onFocus={selectAll} onChange={(e) => setValidDays(e.target.value)} />
            <span className="text-sm text-gray-700">days</span>
          </div>
          <p className="mt-1 text-xs text-gray-500">A quotation is an estimate: no payment is taken and no stock is used until you convert it to a bill.</p>
        </section>
      )}

      {/* ---------------- Walk-in / items ready now (new bills only) ---------------- */}
      {!quotation && !editing && (
        <section className="card mb-3 p-3" aria-label="Walk-in">
          <label className="flex cursor-pointer items-start gap-3">
            <input id="is-walkin" type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 rounded border-gray-300 accent-indigo-600" checked={walkin} onChange={(e) => setWalkin(e.target.checked)} />
            <span>
              <span className="text-sm font-semibold text-gray-800">Walk-in / Items ready now</span>
              <span className="block text-xs text-gray-500">The customer is here and takes the items today: no WhatsApp message is sent for this bill.</span>
            </span>
          </label>
        </section>
      )}

      {/* ---------------- Save buttons: sticky above the tab bar on phones ---------------- */}
      <div className="fixed inset-x-0 bottom-[calc(3.5rem+env(safe-area-inset-bottom))] z-30 border-t border-gray-200 bg-white/95 p-2 backdrop-blur md:static md:z-auto md:border-0 md:bg-transparent md:p-0">
        <div className="mx-auto grid max-w-6xl grid-cols-2 gap-2 md:ml-auto md:max-w-md">
          {bill ? (
            <>
              <Link href={`/billing/${bill.id}`} className="btn-secondary min-h-[46px]">
                Cancel
              </Link>
              <button className="btn-primary min-h-[46px]" disabled={saving || overpaid > 0} onClick={() => save()}>
                {saving ? "Saving…" : "Save Changes"}
              </button>
            </>
          ) : quotation ? (
            <>
              <Link href="/billing" className="btn-secondary min-h-[46px]">Cancel</Link>
              <button className="btn-primary min-h-[46px]" disabled={saving} onClick={() => save()}>
                {saving ? "Saving…" : "Save Quotation"}
              </button>
            </>
          ) : (
            <>
              <button className="btn-primary col-span-2 min-h-[46px]" disabled={saving || overpaid > 0} onClick={() => save()}>
                {saving ? "Saving…" : "Save Bill"}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
