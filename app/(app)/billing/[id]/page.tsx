"use client";

import Link from "next/link";
import { Suspense, useEffect, useState } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { api } from "@/lib/api";
import { eyeSummary, formatDate, formatDateTime, formatMoney, formatTime, todayStr } from "@/lib/format";
import { openBillPdf } from "@/lib/pdf";
import { trackingUrl } from "@/lib/trackingUrl";
import { STATUS_LABELS, STATUS_STYLES, isOrderStatus, orderStatusOptions, type OrderStatus } from "@/lib/orderStatus";
import { DELIVERY_STATUS_LABELS, PAYMENT_METHOD_LABELS, tierLabel } from "@/lib/delivery";
import { upiReference } from "@/lib/balance";
import { canEditRecords, isSuperAdmin } from "@/lib/roles";
import { hasPermission } from "@/lib/permissions";
import { billProfit } from "@/lib/profit-math";
import { quotationState } from "@/lib/quotationDates";
import { QuotationStatusBadge, QuotationTag, WalkinTag } from "@/components/QuotationBadge";
import { PAYMENT_MODES, type Bill, type PaymentMode } from "@/lib/types";
import { paidLabel, readPayments, round2 } from "@/lib/payments";
import { billAmounts } from "@/lib/discount";
import { isOfferItem, offerLabel, orderWithOffers } from "@/lib/offerItems";
import { itemPriceView } from "@/lib/itemPrice";
import { categoryPath } from "@/lib/categoryPath";
import { billHasGst, gstBreakdown, halfRate } from "@/lib/gst";
import CollectPayment from "@/components/CollectPayment";
import UpiCustomerPanel from "@/components/UpiCustomerPanel";
import { rupees } from "@/lib/whatsapp";
import { ConfirmDialog, EmptyState, Modal, PageHeader, PaymentStatusBadge, Spinner } from "@/components/ui";
import { useToast } from "@/components/Toast";
import SendWhatsAppModal from "@/components/SendWhatsAppModal";
import RequestPaymentButton from "@/components/RequestPaymentButton";
import { useShop, useUser } from "@/components/SessionContext";

export default function BillViewPage() {
  return (
    <Suspense>
      <BillView />
    </Suspense>
  );
}

function BillView() {
  const { id } = useParams<{ id: string }>();
  const toast = useToast();
  const shop = useShop();
  const user = useUser();
  const router = useRouter();
  const justCreated = useSearchParams().get("new") === "1"; // arrived straight from saving a new bill
  const canEdit = hasPermission(user, "edit_bills");
  const canDeleteBill = hasPermission(user, "delete_bills");
  const [deleting, setDeleting] = useState(false);
  const [converting, setConverting] = useState(false); // "Convert to Bill" confirmation
  const [bill, setBill] = useState<Bill | null>(null);
  const [missing, setMissing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [zoneSel, setZoneSel] = useState("");
  const [sendingWa, setSendingWa] = useState(false); // "📱 Send WhatsApp" dialog
  const [paying, setPaying] = useState(false); // "record additional payment" dialog
  const [payForm, setPayForm] = useState<{ mode: PaymentMode; amount: string; note: string; paidAt: string }>({ mode: "Cash", amount: "", note: "", paidAt: "" });

  useEffect(() => {
    api<Bill>(`/api/bills/${id}`).then(setBill).catch(() => setMissing(true));
  }, [id]);

  async function pdf() {
    if (!bill) return;
    const w = window.open("", "_blank");
    try {
      await openBillPdf(bill, shop, w);
    } catch {
      w?.close();
      toast.error("Could not generate the PDF");
    }
  }

  async function convert() {
    if (!bill) return;
    setBusy(true);
    try {
      const nb = await api<{ id: number; billNo: string }>(`/api/bills/${bill.id}/convert-to-bill`, { method: "POST" });
      toast.success(`Converted to bill ${nb.billNo}`);
      router.push(`/billing/${nb.id}`);
    } catch (e) {
      toast.error((e as Error).message);
      setBusy(false);
      setConverting(false);
    }
  }

  async function deleteBill() {
    if (!bill) return;
    setBusy(true);
    try {
      await api(`/api/bills/${bill.id}`, { method: "DELETE" });
      toast.success(`${bill.type === "QUOTATION" ? "Quotation" : "Bill"} ${bill.billNo} deleted`);
      router.push("/billing");
    } catch (e) {
      toast.error((e as Error).message);
      setBusy(false);
      setDeleting(false);
    }
  }

  async function setStatus(orderStatus: OrderStatus) {
    if (!bill || busy || bill.orderStatus === orderStatus) return;
    setBusy(true);
    try {
      setBill(await api<Bill>(`/api/bills/${bill.id}`, { method: "PATCH", json: { orderStatus } }));
      toast.success(`Status: ${STATUS_LABELS[orderStatus]}`);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  // Tiered (fixed zones) shop: the zone picked for a delivery request (default: the zone of the distance the customer gave)
  const tiers = shop.deliveryChargeType === "tiered" ? shop.deliveryChargeTiers ?? [] : [];
  const askedZone = bill?.deliveryCharge != null ? tiers.findIndex((t) => t.charge === bill.deliveryCharge) : -1;
  const zoneValue = zoneSel !== "" ? zoneSel : askedZone >= 0 ? String(askedZone) : "";
  const zoneLocked = bill?.deliveryCharge != null && bill.deliveryPaymentMethod === "UPI"; // already paid by UPI: can't change
  const needsZone = tiers.length > 0 && bill?.deliveryStatus === "REQUESTED";

  async function answerDelivery(action: "confirm" | "cancel") {
    if (!bill) return;
    if (action === "confirm" && needsZone && zoneValue === "" && bill.deliveryCharge == null) return toast.error("Choose the delivery zone first");
    setBusy(true);
    try {
      setBill(await api<Bill>(`/api/bills/${bill.id}/delivery`, { method: "PUT", json: { action, ...(action === "confirm" && needsZone && zoneValue !== "" ? { zone: Number(zoneValue) } : {}) } }));
      toast.success(action === "confirm" ? "Delivery confirmed" : "Delivery request cancelled");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function answerBalance(action: "confirm" | "reject") {
    if (!bill) return;
    setBusy(true);
    try {
      setBill(await api<Bill>(`/api/bills/${bill.id}/balance`, { method: "PUT", json: { action } }));
      toast.success(action === "confirm" ? "Balance marked paid: payment added to the bill" : "Marked as not received");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function openPayDialog(mode: PaymentMode = "Cash") {
    if (!bill) return;
    setPayForm({ mode, amount: String(round2(bill.amountDue)), note: "", paidAt: todayStr() });
    setPaying(true);
  }

  async function recordPayment(e: React.FormEvent) {
    e.preventDefault();
    if (!bill) return;
    const amount = Number(payForm.amount);
    if (!(amount > 0)) return toast.error("Enter an amount greater than 0");
    if (amount > bill.amountDue + 0.004) return toast.error(`Amount is more than the due amount (${formatMoney(bill.amountDue)})`);
    setBusy(true);
    try {
      const updated = await api<Bill>(`/api/bills/${bill.id}/payments`, {
        method: "POST",
        json: { mode: payForm.mode, amount, notes: payForm.note, paidAt: payForm.paidAt || undefined },
      });
      setBill(updated);
      setPaying(false);
      toast.success(updated.amountDue > 0 ? "Payment recorded" : "Payment recorded — bill is fully paid");
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function copyLink() {
    if (!bill) return;
    try {
      await navigator.clipboard.writeText(trackingUrl(bill.trackingToken));
      toast.success("Link copied");
    } catch {
      toast.error("Could not copy — long-press the link instead");
    }
  }

  if (missing)
    return (
      <div className="card">
        <EmptyState icon="❓" title="Bill not found" action={<Link href="/billing" className="btn-primary">Back to bills</Link>} />
      </div>
    );
  if (!bill) return <Spinner />;
  const quotation = bill.type === "QUOTATION";
  const qState = quotation ? quotationState(bill) : null;
  const payments = readPayments(bill.payments);
  const otherPaid = round2(bill.amountPaid - (bill.cashAmount ?? 0) - (bill.upiAmount ?? 0) - (bill.cardAmount ?? 0));
  // Profit (Super Admin only: the server sends cost prices to nobody else)
  const profit = !quotation && isSuperAdmin(user.role) && bill.items?.some((it) => it.costPrice !== undefined) ? billProfit(bill.items.map((it) => ({ ...it, costPrice: it.costPrice ?? 0 })), bill.total) : null;
  const amounts = billAmounts(bill);
  const hasGst = !quotation && billHasGst(bill.items); // a quotation is an estimate: no tax breakdown
  const gst = gstBreakdown(bill.items ?? [], bill.total); // GST is inclusive: already inside the prices
  const brand = shop;
  // balance + delivery asked as ONE UPI payment (answered with the delivery's buttons)
  const combinedUpi = bill.deliveryPaymentMethod === "UPI" && bill.balancePaidWithDelivery === true && bill.balancePaymentStatus === "PENDING";

  return (
    <>
      <PageHeader title={`${quotation ? "Quotation" : "Bill"} ${bill.billNo}`}>
        <Link href="/billing" className="btn-secondary">← Back</Link>
        <button className="btn-primary" onClick={pdf}>🖨 Print A4</button>
        {!quotation && (
          <a href={`/bills/${bill.id}/thermal?token=${encodeURIComponent(bill.trackingToken)}`} target="_blank" rel="noopener noreferrer" className="btn-secondary">
            🧾 Thermal Receipt
          </a>
        )}
        {!quotation && shop.printerWidth === "58mm" && (
          <a href={`/bills/${bill.id}/thermal?token=${encodeURIComponent(bill.trackingToken)}&w=58`} target="_blank" rel="noopener noreferrer" className="btn-secondary">
            🧾 58mm Receipt
          </a>
        )}
        {!quotation && canEditRecords(user.role) && (
          <Link href={`/billing/${bill.id}/return`} className="btn border border-orange-600 bg-white text-orange-700 hover:bg-orange-50">
            ↩️ Refund / Return / Exchange
          </Link>
        )}
        {canEdit && qState?.status !== "CONVERTED" && !(bill.returns?.length) && (
          <Link href={`/billing/${bill.id}/edit`} className="btn border border-blue-600 bg-white text-blue-700 hover:bg-blue-50">
            ✏️ Edit {quotation ? "Quotation" : "Bill"}
          </Link>
        )}
        {canDeleteBill && !(bill.returns?.length) && (
          <button type="button" className="btn border border-red-600 bg-white text-red-600 hover:bg-red-50" onClick={() => setDeleting(true)}>
            🗑️ Delete {quotation ? "Quotation" : "Bill"}
          </button>
        )}
        <RequestPaymentButton bill={bill} />
        <button type="button" className="btn bg-green-700 text-white hover:bg-green-800 active:bg-green-900" onClick={() => setSendingWa(true)}>
          📱 {quotation ? "Send WhatsApp" : "Resend WhatsApp"}
        </button>
      </PageHeader>
      {justCreated && !quotation && bill.amountDue > 0 && bill.customerMobile && (
        <div className="no-print mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-green-200 bg-green-50 px-4 py-3" role="status">
          <p className="text-sm font-medium text-green-900">✓ Bill saved. {formatMoney(bill.amountDue)} is still due: send the customer a payment request.</p>
          <RequestPaymentButton bill={bill} />
        </div>
      )}

      {/* Quotation: status, validity and the way to turn it into a bill */}
      {quotation && qState && (
        <section className="card no-print mb-4 p-4" aria-label="Quotation status">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <QuotationTag />
              <QuotationStatusBadge bill={bill} />
              {qState.status === "EXPIRED" ? (
                <span className="text-sm font-semibold text-red-600">Expired {qState.expiredDaysAgo} day{qState.expiredDaysAgo === 1 ? "" : "s"} ago</span>
              ) : qState.validUntil ? (
                <span className="text-sm text-gray-700">Valid until <b>{formatDate(qState.validUntil)}</b></span>
              ) : null}
            </div>
            {qState.canConvert && (
              <button type="button" className="btn-primary" disabled={busy} onClick={() => setConverting(true)}>➡️ Convert to Bill</button>
            )}
            {qState.status === "CONVERTED" && bill.convertedToBillId && (
              <Link href={`/billing/${bill.convertedToBillId}`} className="btn-secondary">View the bill →</Link>
            )}
          </div>
          <p className="mt-2 text-xs text-gray-500">This is an estimate: no payment is taken and no stock is used until it is converted to a bill.</p>
        </section>
      )}

      {/* A bill made from a quotation says so */}
      {!quotation && bill.convertedFrom && (
        <section className="card no-print mb-4 flex flex-wrap items-center justify-between gap-2 p-4 text-sm" aria-label="Converted from quotation">
          <span>Converted from Quotation <Link href={`/billing/${bill.convertedFrom.id}`} className="font-semibold text-indigo-700 hover:underline">#{bill.convertedFrom.billNo}</Link></span>
        </section>
      )}

      {!quotation && (
        <>
      <section className="card no-print mb-4 p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h2 className="font-semibold text-gray-800">Order status</h2>
            <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${isOrderStatus(bill.orderStatus) ? STATUS_STYLES[bill.orderStatus] : ""}`}>
              {isOrderStatus(bill.orderStatus) ? STATUS_LABELS[bill.orderStatus] : bill.orderStatus}
            </span>
          </div>
          <p className="text-xs text-gray-500">Updated {formatDateTime(bill.statusUpdatedAt)}</p>
        </div>
        {bill.isWalkin ? (
          <p className="text-sm text-gray-500">Walk-in sale — automatically marked as <span className="font-medium text-green-700">Delivered</span>.</p>
        ) : (
        <div className={`grid grid-cols-2 gap-2 ${orderStatusOptions(bill.deliveryRequested, bill.orderStatus).length === 5 ? "sm:grid-cols-5" : "sm:grid-cols-4"}`} role="radiogroup" aria-label="Order status">
          {orderStatusOptions(bill.deliveryRequested, bill.orderStatus).map((st) => (
            <button
              key={st}
              type="button"
              role="radio"
              aria-checked={bill.orderStatus === st}
              disabled={busy}
              onClick={() => setStatus(st)}
              className={`min-h-[44px] rounded-lg border px-2 text-sm font-medium transition disabled:opacity-60 ${
                bill.orderStatus === st ? "border-indigo-600 bg-indigo-600 text-white" : "border-gray-300 bg-white text-gray-700 hover:bg-gray-50"
              }`}
            >
              {STATUS_LABELS[st]}
            </button>
          ))}
        </div>
        )}
        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
          <div className="min-w-0 flex-1 text-xs text-gray-500">
            <p className="font-medium text-gray-700">Track &amp; Download Bill</p>
            <a href={trackingUrl(bill.trackingToken)} target="_blank" rel="noopener noreferrer" className="break-all text-indigo-600 hover:underline">
              {trackingUrl(bill.trackingToken)}
            </a>
          </div>
          <button type="button" className="btn-secondary shrink-0" onClick={copyLink}>
            📋 Copy Link
          </button>
        </div>
      </section>

      {/* Prescription entered together with this bill */}
      {bill.prescriptions && bill.prescriptions.length > 0 && (
        <section className="card no-print mb-4 p-4">
          <h2 className="mb-2 font-semibold text-gray-800">👁️ Linked Prescription</h2>
          {bill.prescriptions.map((rx) => (
            <div key={rx.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <div className="min-w-0 text-gray-700">
                <p className="text-xs text-gray-500">{formatDate(rx.date)}</p>
                <p><b>OD</b> {eyeSummary(rx.odSph, rx.odCyl, rx.odAxis)}</p>
                <p><b>OS</b> {eyeSummary(rx.osSph, rx.osCyl, rx.osAxis)}</p>
              </div>
              <Link href={`/prescriptions/${rx.id}`} className="btn-secondary">View Prescription</Link>
            </div>
          ))}
        </section>
      )}

      {/* The customer's balance payment (announced on their tracking page): the shop checks, then marks it paid */}
      {bill.amountDue > 0 && bill.balancePaymentStatus === "PENDING" && !(combinedUpi && bill.deliveryStatus === "REQUESTED") && (
        <section className="card no-print mb-4 p-4" aria-label="Balance payment">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold text-gray-800">💳 Balance payment</h2>
            <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-800">Waiting for you</span>
          </div>
          {bill.balancePaymentMethod === "UPI" ? (
            <div className="rounded-lg border border-yellow-300 bg-yellow-50 px-3 py-2 text-sm text-yellow-900" role="alert">
              <p className="font-semibold">⚠️ Customer claims UPI payment for balance {formatMoney(bill.balancePaymentAmount ?? bill.amountDue)}.</p>
              <p>Verify in your UPI app.</p>
              <p>Reference: <b className="select-all">{upiReference(bill.billNo, { balance: true, delivery: bill.balancePaidWithDelivery === true })}</b></p>
            </div>
          ) : (
            <p className="rounded-lg bg-blue-50 px-3 py-2 text-sm text-blue-900">
              {bill.balancePaymentMethod === "COD" ? "The customer will pay the balance in cash on delivery" : "The customer will pay the balance at the shop on pickup"}: {formatMoney(bill.balancePaymentAmount ?? bill.amountDue)}.
            </p>
          )}
          <div className="mt-3 flex flex-wrap gap-2">
            <button className="btn-primary" disabled={busy} onClick={() => answerBalance("confirm")}>✅ Mark Balance Paid</button>
            {bill.balancePaymentMethod === "UPI" && (
              <button className="btn-secondary" disabled={busy} onClick={() => answerBalance("reject")}>❌ Not Received</button>
            )}
          </div>
        </section>
      )}
      {bill.amountDue > 0 && bill.balancePaymentStatus === "REJECTED" && (
        <p className="no-print mb-4 rounded-lg bg-gray-100 px-3 py-2 text-sm text-gray-700">The customer&apos;s UPI payment claim for the balance was marked not received.</p>
      )}

      {/* The customer's home-delivery request (made on their tracking page) */}
      {bill.deliveryRequested && (
        <section className="card no-print mb-4 p-4" aria-label="Home delivery request">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold text-gray-800">🛵 Home delivery requested</h2>
            <span
              className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                bill.deliveryStatus === "REQUESTED" ? "bg-amber-100 text-amber-800" : bill.deliveryStatus === "OUT" ? "bg-purple-100 text-purple-800" : "bg-green-100 text-green-800"
              }`}
            >
              {bill.deliveryStatus ? DELIVERY_STATUS_LABELS[bill.deliveryStatus] : "Requested"}
            </span>
          </div>
          <p className="whitespace-pre-line text-sm text-gray-700">{bill.deliveryAddress}</p>
          <p className="mt-2 text-sm text-gray-600">
            {bill.deliveryDistanceKm != null && <>~{bill.deliveryDistanceKm} km · </>}
            Delivery charge {bill.deliveryCharge != null ? <b>{formatMoney(bill.deliveryCharge)}</b> : <b className="text-amber-700">not set — choose the zone</b>} ·{" "}
            <b>{bill.deliveryPaymentMethod ? PAYMENT_METHOD_LABELS[bill.deliveryPaymentMethod] : "—"}</b>
            {bill.deliveryRequestedAt && <> · requested {formatDateTime(bill.deliveryRequestedAt)}</>}
          </p>
          {bill.deliveryPaymentMethod === "UPI" && bill.deliveryStatus === "REQUESTED" && (
            <div className="mt-2 rounded-lg border border-yellow-300 bg-yellow-50 px-3 py-2 text-sm text-yellow-900" role="alert">
              {combinedUpi ? (
                <>
                  <p className="font-semibold">
                    ⚠️ Customer claims UPI payment of {formatMoney((bill.deliveryCharge ?? 0) + (bill.balancePaymentAmount ?? 0))} ({formatMoney(bill.balancePaymentAmount ?? 0)} balance + {formatMoney(bill.deliveryCharge ?? 0)} delivery).
                  </p>
                  <p>Verify in your UPI app before confirming.</p>
                  <p>Reference: <b className="select-all">{upiReference(bill.billNo, { balance: true, delivery: true })}</b></p>
                  <p className="mt-1 text-xs">Confirming marks the balance as paid AND confirms the delivery. Cancelling rejects both.</p>
                </>
              ) : (
                <>
                  <p className="font-semibold">⚠️ Customer claims UPI payment.</p>
                  <p>Verify in your UPI app before confirming.</p>
                  <p>Expected reference: <b className="select-all">{upiReference(bill.billNo, { balance: false, delivery: true })}</b> ({formatMoney(bill.deliveryCharge ?? 0)})</p>
                </>
              )}
            </div>
          )}
          {bill.deliveryPaymentMethod === "COD" && bill.balancePaidWithDelivery && bill.balancePaymentStatus === "PENDING" && (
            <p className="mt-2 rounded-lg bg-blue-50 px-3 py-2 text-sm text-blue-900">
              {bill.deliveryCharge != null
                ? <>Collect {formatMoney(bill.deliveryCharge + (bill.balancePaymentAmount ?? 0))} in cash on delivery ({formatMoney(bill.balancePaymentAmount ?? 0)} balance + {formatMoney(bill.deliveryCharge)} delivery). Mark the balance paid below once you have it.</>
                : <>Collect {formatMoney(bill.balancePaymentAmount ?? 0)} balance plus the delivery charge (choose the zone above) in cash on delivery. Mark the balance paid below once you have it.</>}
            </p>
          )}
          {needsZone && (
            <div className="mt-3 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2">
              <label className="label" htmlFor="d-zone">Delivery zone{bill.deliveryDistanceKm != null ? ` (customer said ~${bill.deliveryDistanceKm} km)` : " (the customer gave no distance)"}</label>
              <select id="d-zone" className="input max-w-xs" value={zoneValue} disabled={busy || zoneLocked} onChange={(e) => setZoneSel(e.target.value)}>
                <option value="">Select zone…</option>
                {tiers.map((t, i) => (
                  <option key={i} value={i}>{tierLabel(tiers, i)} — {formatMoney(t.charge)}</option>
                ))}
              </select>
              {zoneLocked && <p className="mt-1 text-xs text-gray-500">The customer has already paid this charge by UPI.</p>}
            </div>
          )}
          {(bill.deliveryStatus === "REQUESTED" || bill.deliveryStatus === "CONFIRMED") && (
            <div className="mt-3 flex flex-wrap gap-2">
              {bill.deliveryStatus === "REQUESTED" && (
                <button className="btn-primary" disabled={busy || (needsZone && bill.deliveryCharge == null && zoneValue === "")} onClick={() => answerDelivery("confirm")}>
                  {bill.deliveryPaymentMethod === "UPI" ? "✅ Payment Verified - Confirm Delivery" : "Confirm delivery"}
                </button>
              )}
              <button className="btn-secondary" disabled={busy} onClick={() => answerDelivery("cancel")}>
                {bill.deliveryPaymentMethod === "UPI" && bill.deliveryStatus === "REQUESTED" ? "❌ Not Received - Cancel" : "Cancel request"}
              </button>
            </div>
          )}
          {bill.deliveryStatus === "CONFIRMED" && <p className="mt-2 text-xs text-gray-500">When the order leaves the shop, set the order status to “Out for Delivery” below: the customer is told on WhatsApp.</p>}
        </section>
      )}

        </>
      )}

      <div className="card print-area p-4 sm:p-6">
        <div className="mb-4 hidden text-center print:block">
          {brand.logo && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={brand.logo} alt="" className="mx-auto mb-1 max-h-16 object-contain" />
          )}
          <h2 className="text-2xl font-bold">{brand.shopName}</h2>
          {brand.address && <p className="text-sm text-gray-600">{brand.address}</p>}
          {brand.phone && <p className="text-sm text-gray-600">Phone: {brand.phone}</p>}
          {brand.gstNumber && <p className="text-sm text-gray-600">GSTIN: {brand.gstNumber}</p>}
        </div>

        <div className="mb-4 grid gap-3 text-sm sm:grid-cols-2">
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-gray-500">{quotation ? "Quotation No" : "Bill No"}</p>
            <p className="font-semibold">{bill.billNo}{bill.isWalkin && <span className="ml-2 align-middle"><WalkinTag /></span>}</p>
            <p className="mt-2 text-xs font-medium uppercase tracking-wide text-gray-500">Date</p>
            <p>{formatDate(bill.date)} · {formatTime(bill.date)}</p>
          </div>
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-gray-500">Customer</p>
            {bill.customerName || bill.customerMobile ? (
              <>
                <p className="font-semibold">
                  {bill.customerId && !bill.customerDeleted ? (
                    <Link href={`/customers/${bill.customerId}`} className="text-indigo-700 hover:underline">{bill.customerName}</Link>
                  ) : (
                    bill.customerName || "—"
                  )}
                </p>
                <p>{bill.customerMobile}</p>
              </>
            ) : (
              <p className="text-gray-500">Walk-in</p>
            )}
          </div>
        </div>

        {/* Mobile: item cards */}
        <ul className="divide-y divide-gray-100 rounded-lg border border-gray-200 sm:hidden">
          {orderWithOffers(bill.items ?? []).map((it) => isOfferItem(it) ? (
            <li key={it.id} className="bg-amber-50/60 py-2 pl-7 pr-3 text-sm">
              <div className="flex justify-between gap-2">
                <span className="text-gray-800">→ <b>{offerLabel(it)}:</b> {it.description}{it.quantity > 1 ? ` × ${it.quantity}` : ""}</span>
                <span className="font-semibold">{it.total === 0 ? "Complimentary" : formatMoney(it.total)}</span>
              </div>
            </li>
          ) : (
            <li key={it.id} className="p-3 text-sm">
              <div className="flex justify-between gap-2">
                <span className="font-medium">{it.description || it.categoryName || "—"}</span>
                <span className="text-right">
                  {it.itemDiscount > 0 && <span className="mr-1.5 text-xs text-gray-400 line-through">{formatMoney(it.price * it.quantity)}</span>}
                  <span className="font-semibold">{itemPriceView(it, formatMoney).amount}</span>
                </span>
              </div>
              {/* the category path of the line: only the levels that were chosen (Category › Subcategory › Variant) */}
              {categoryPath(it) && <p className="text-xs text-indigo-600 print:text-gray-600" data-testid="item-path">{categoryPath(it)}</p>}
              <p className="text-xs text-gray-500">
                {it.quantity}{itemPriceView(it, formatMoney).rate ? <> × {itemPriceView(it, formatMoney).struckRate ? <s>{itemPriceView(it, formatMoney).rate}</s> : itemPriceView(it, formatMoney).rate}</> : ""}
                {it.itemDiscount > 0 && <span className="ml-2 font-medium text-green-700">− {formatMoney(it.itemDiscount)} off</span>}
                {it.gstRate ? <span className="ml-2 text-gray-500">GST {it.gstRate}% incl.</span> : null}
              </p>
            </li>
          ))}
        </ul>

        {/* Tablet+ / print: table */}
        <table className="hidden w-full border border-gray-200 sm:table">
          <thead className="bg-gray-50">
            <tr>
              <th className="th">Description</th>
              <th className="th text-center">Qty</th>
              <th className="th text-right">Price</th>
              <th className="th text-right">Disc</th>
              {hasGst && <th className="th text-right">GST</th>}
              <th className="th text-right">Total</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {orderWithOffers(bill.items ?? []).map((it) => isOfferItem(it) ? (
              <tr key={it.id} className="bg-amber-50/60 print:bg-transparent">
                <td className="td pl-6">→ <b>{offerLabel(it)}:</b> {it.description || "—"}</td>
                <td className="td text-center">{it.quantity}</td>
                <td className="td text-right">{formatMoney(it.price)}</td>
                <td className="td text-right"><span className="text-gray-300">—</span></td>
                {hasGst && <td className="td text-right"><span className="text-gray-300">—</span></td>}
                <td className="td text-right font-medium">{it.total === 0 ? "Complimentary" : formatMoney(it.total)}</td>
              </tr>
            ) : (
              <tr key={it.id}>
                <td className="td">
                  {it.description || "—"}
                  {categoryPath(it) && <span className="block text-xs text-indigo-600 print:text-gray-600" data-testid="item-path">{categoryPath(it)}</span>}
                </td>
                <td className="td text-center">{it.quantity}</td>
                <td className="td text-right">{(() => { const v = itemPriceView(it, formatMoney); return v.rate ? (v.struckRate ? <s className="text-gray-400">{v.rate}</s> : v.rate) : <span className="text-gray-300">—</span>; })()}</td>
                <td className="td text-right text-green-700">{it.itemDiscount > 0 ? `− ${formatMoney(it.itemDiscount)}` : <span className="text-gray-300">—</span>}</td>
                {hasGst && <td className="td text-right">{it.gstRate ? `${it.gstRate}%` : <span className="text-gray-300">—</span>}</td>}
                <td className="td text-right font-medium">
                  {it.itemDiscount > 0 && <span className="block text-xs font-normal text-gray-400 line-through">{formatMoney(it.price * it.quantity)}</span>}
                  {itemPriceView(it, formatMoney).amount}
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        {/* Totals + payment summary (also part of the printed page) */}
        <div className="mt-4 flex flex-col items-end gap-1">
          {amounts.savings > 0 && (
            <>
              <p className="text-sm text-gray-600">
                Subtotal <span className="ml-2 font-medium text-gray-900">{formatMoney(amounts.gross)}</span>
              </p>
              {amounts.itemDiscounts > 0 && (
                <p className="text-sm text-gray-600">
                  Item Discounts <span className="ml-2 font-medium text-gray-900">− {formatMoney(amounts.itemDiscounts)}</span>
                </p>
              )}
              {amounts.billDiscount > 0 && (
                <p className="text-sm text-gray-600">
                  Bill Discount ({bill.discountPercent}%) <span className="ml-2 font-medium text-gray-900">− {formatMoney(amounts.billDiscount)}</span>
                </p>
              )}
            </>
          )}
          <p className="text-2xl font-bold text-indigo-700">
            <span className="mr-2 text-sm font-medium text-gray-500">{hasGst ? "Total (incl. GST)" : amounts.savings > 0 ? "Total" : "Grand Total"}</span>
            {formatMoney(bill.total)}
          </p>
          {amounts.savings > 0 && (
            <p className="text-right text-sm font-semibold text-green-700">
              Total Savings:{" "}
              {amounts.itemDiscounts > 0 && amounts.billDiscount > 0
                ? `${formatMoney(amounts.itemDiscounts)} (item discounts) + ${formatMoney(amounts.billDiscount)} (bill discount) = ${formatMoney(amounts.savings)}`
                : formatMoney(amounts.savings)}{" "}
              ({amounts.savingsPercent}%)
            </p>
          )}
        </div>

        {/* GST breakdown: the tax is already inside the prices above (GST-inclusive), nothing is added on top */}
        {hasGst && gst.hasGst && (
          <section className="mt-4 rounded-lg border border-gray-200 p-3" aria-label="GST breakdown">
            <h2 className="mb-2 text-sm font-semibold text-gray-800">Tax Breakdown</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-gray-200 text-xs uppercase tracking-wide text-gray-500">
                    <th className="py-1.5 pr-2 text-left font-semibold">GST Rate</th>
                    <th className="px-2 py-1.5 text-right font-semibold">Taxable Value</th>
                    <th className="px-2 py-1.5 text-right font-semibold">CGST</th>
                    <th className="px-2 py-1.5 text-right font-semibold">SGST</th>
                    <th className="py-1.5 pl-2 text-right font-semibold">Total GST</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {gst.rows.map((g) => (
                    <tr key={g.rate}>
                      <td className="py-1.5 pr-2">{g.rate}%</td>
                      <td className="px-2 py-1.5 text-right tabular-nums">{formatMoney(g.taxable)}</td>
                      <td className="px-2 py-1.5 text-right tabular-nums">
                        <span className="block text-[10px] text-gray-400">{halfRate(g.rate)}%</span>
                        {formatMoney(g.cgst)}
                      </td>
                      <td className="px-2 py-1.5 text-right tabular-nums">
                        <span className="block text-[10px] text-gray-400">{halfRate(g.rate)}%</span>
                        {formatMoney(g.sgst)}
                      </td>
                      <td className="py-1.5 pl-2 text-right tabular-nums">{formatMoney(g.gst)}</td>
                    </tr>
                  ))}
                  <tr className="font-semibold">
                    <td className="py-1.5 pr-2">Total</td>
                    <td className="px-2 py-1.5 text-right tabular-nums">{formatMoney(gst.taxable)}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums">{formatMoney(gst.cgst)}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums">{formatMoney(gst.sgst)}</td>
                    <td className="py-1.5 pl-2 text-right tabular-nums">{formatMoney(gst.totalGst)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <p className="mt-2 text-xs text-gray-500">
              Amount includes GST of <b>{formatMoney(gst.totalGst)}</b>
              {gst.nonGst > 0 ? ` · ${formatMoney(gst.nonGst)} is for items without GST` : ""}. {brand.gstNumber ? `GSTIN: ${brand.gstNumber}` : ""}
            </p>
          </section>
        )}

        {!quotation && (
        <section className="mt-5 rounded-lg border border-gray-200 p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold text-gray-800">Payment</h2>
            <PaymentStatusBadge status={bill.paymentStatus} />
          </div>
          <dl className="grid grid-cols-3 gap-2 text-center sm:text-left">
            <div>
              <dt className="text-xs text-gray-500">Bill Total</dt>
              <dd className="font-semibold text-gray-900">{formatMoney(bill.total)}</dd>
            </div>
            <div>
              <dt className="text-xs text-gray-500">{paidLabel(bill.amountDue)}</dt>
              <dd className="font-semibold text-green-700">{formatMoney(bill.amountPaid)}</dd>
            </div>
            <div>
              <dt className="text-xs text-gray-500">Balance Due</dt>
              <dd className={`font-semibold ${bill.amountDue > 0 ? "text-red-600" : "text-gray-900"}`}>{bill.amountDue > 0 ? <b>{formatMoney(bill.amountDue)}</b> : formatMoney(bill.amountDue)}</dd>
            </div>
          </dl>
          {/* Payment details: what came in per mode */}
          <div className="mt-4 rounded-lg bg-gray-50 p-3" aria-label="Payment details">
            <p className="mb-1 text-xs font-bold uppercase tracking-wide text-gray-600">Payment details</p>
            <dl className="max-w-xs space-y-0.5 text-sm">
              {([["Cash", bill.cashAmount], ["UPI", bill.upiAmount], ["Card", bill.cardAmount]] as const).map(([label, v]) => (
                <div key={label} className="flex justify-between"><dt className="text-gray-600">{label}:</dt><dd className="tabular-nums">{formatMoney(v ?? 0)}</dd></div>
              ))}
              {otherPaid > 0 && <div className="flex justify-between"><dt className="text-gray-600">Other:</dt><dd className="tabular-nums">{formatMoney(otherPaid)}</dd></div>}
              <div className="flex justify-between border-t border-gray-300 pt-1 font-semibold"><dt>Paid:</dt><dd className="tabular-nums text-green-700">{formatMoney(bill.amountPaid)}</dd></div>
              <div className="flex justify-between font-semibold"><dt>Due:</dt><dd className={`tabular-nums ${bill.amountDue > 0 ? "text-red-600" : ""}`}>{formatMoney(bill.amountDue)}</dd></div>
            </dl>
          </div>

          {/* Outstanding balance: the way to record money received in the shop (cash / UPI), highlighted so it can't be missed */}
          {bill.amountDue > 0 && (
            <div className="no-print mt-3 rounded-xl border-2 border-amber-400 bg-amber-50 p-4" role="region" aria-label="Outstanding balance">
              <p className="text-sm font-semibold text-amber-900">⚠️ Outstanding balance</p>
              <p className="text-3xl font-extrabold tabular-nums text-orange-600">{formatMoney(bill.amountDue)}</p>
              <p className="mt-1 text-sm text-amber-900">For payments made in-store, use this form.</p>
              <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                <button type="button" className="btn-primary w-full sm:w-auto" onClick={() => openPayDialog()}>
                  💰 Record Payment
                </button>
                {/* the customer's UPI payment shows in the shop's own UPI app: the shop checks it there, then confirms here */}
                <button type="button" className="btn w-full bg-green-700 text-white hover:bg-green-800 sm:w-auto" onClick={() => openPayDialog("UPI")}>
                  ✅ Confirm {formatMoney(bill.amountDue)} received (UPI)
                </button>
              </div>
            </div>
          )}

          {bill.amountDue > 0 && bill.dueDate && (
            <p className="mt-2 text-sm text-gray-700">
              Due date: <b>{formatDate(bill.dueDate)}</b>
            </p>
          )}

          {payments.length > 0 ? (
            <table className="mt-3 w-full text-sm" aria-label="Payment history">
              <thead>
                <tr className="border-b border-gray-200 text-left text-xs uppercase tracking-wide text-gray-500">
                  <th className="py-1.5 pr-2 font-semibold">Mode</th>
                  <th className="py-1.5 pr-2 text-right font-semibold">Amount</th>
                  <th className="py-1.5 font-semibold">Note</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {payments.map((p, i) => (
                  <tr key={i}>
                    <td className="py-1.5 pr-2 align-top">
                      {p.source === "tracking_link" ? "Online UPI via link" : p.mode}
                      {p.source === "tracking_link" && (
                        <span className="mt-0.5 block w-fit whitespace-nowrap rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700" title="The customer paid from their tracking link and the shop confirmed it">🌐 Paid via tracking link</span>
                      )}
                    </td>
                    <td className="py-1.5 pr-2 text-right align-top font-medium">{formatMoney(p.amount)}</td>
                    <td className="py-1.5 align-top text-gray-600">
                      {p.note || <span className="text-gray-300">—</span>}
                      {p.ref && !p.note?.includes(p.ref) && <span className="block text-xs font-medium text-indigo-700">Ref: {p.ref}</span>}
                      {p.source === "tracking_link" ? (
                        <>
                          {p.claimedAt && <span className="block text-xs text-gray-400">Claimed {formatDateTime(p.claimedAt)}</span>}
                          {p.paidAt && <span className="block text-xs text-gray-400">Confirmed {formatDateTime(p.paidAt)}</span>}
                        </>
                      ) : (
                        p.paidAt && <span className="block text-xs text-gray-400">{formatDateTime(p.paidAt)}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="mt-3 text-sm text-gray-500">No payment received yet.</p>
          )}

          {/* "Scan to Pay": the QR(s) drawn from the shop's UPI ID(s), when "Show UPI on bills" is on */}
          <div className="mt-4">
            <CollectPayment shop={shop} amountDue={bill.amountDue} billNo={bill.billNo} />
          </div>

        </section>
        )}

        {profit && (
          <section className="no-print mt-5 rounded-lg border border-indigo-100 bg-indigo-50/50 p-4" aria-label="Profit">
            <h2 className="mb-2 font-semibold text-gray-800">Profit <span className="text-xs font-normal text-gray-500">(only you can see this)</span></h2>
            <dl className="grid grid-cols-3 gap-2 text-center sm:text-left">
              <div><dt className="text-xs text-gray-500">Revenue (excl. GST)</dt><dd className="font-semibold tabular-nums">{formatMoney(profit.revenue)}</dd></div>
              <div><dt className="text-xs text-gray-500">Cost</dt><dd className="font-semibold tabular-nums">{formatMoney(profit.cost)}</dd></div>
              <div><dt className="text-xs text-gray-500">Profit</dt><dd className={`font-bold tabular-nums ${profit.profit < 0 ? "text-red-600" : "text-green-700"}`}>{formatMoney(profit.profit)} ({profit.margin}%)</dd></div>
            </dl>
            {profit.unknownCost > 0 && <p className="mt-2 text-xs text-amber-700">{profit.unknownCost} item{profit.unknownCost === 1 ? " has" : "s have"} no cost price, so the profit is overstated. Set cost prices in Stock.</p>}
          </section>
        )}

        {(bill.returns?.length ?? 0) > 0 && (
          <section className="no-print mt-4 rounded-lg border border-orange-200 bg-orange-50 p-4 text-sm">
            <h3 className="font-semibold text-orange-900">↩️ Returns, refunds &amp; exchanges on this bill</h3>
            <p className="mt-0.5 text-xs text-orange-800">The bill above is as it was originally billed. Net value now: <b>{formatMoney(bill.total - (bill.returnCredit ?? 0))}</b> · Paid back to the customer: <b>{formatMoney(bill.refundedAmount ?? 0)}</b> · Still due: <b>{formatMoney(bill.amountDue)}</b></p>
            <ul className="mt-2 space-y-2">
              {bill.returns!.map((r) => (
                <li key={r.id} className="rounded-md bg-white p-2">
                  <p className="font-medium">{r.returnNo} · {r.type === "REFUND" ? "Refund" : r.type === "RETURN" ? "Return + refund" : "Exchange"} · {formatDate(r.date)}{r.createdByName ? ` · by ${r.createdByName}` : ""}</p>
                  {r.items.length > 0 && (
                    <p className="text-xs text-gray-700">
                      {r.items.map((i) => `${i.direction === "IN" ? "Returned" : "Given"}: ${i.description} ×${i.quantity}${i.direction === "IN" ? ` → ${i.disposition === "SCRAP" ? "scrap" : "inventory"}` : ""}`).join(" · ")}
                    </p>
                  )}
                  <p className="text-xs text-gray-700">
                    {r.refundAmount > 0 && <>Paid back {formatMoney(r.refundAmount)} ({[["Cash", r.refundCash], ["UPI", r.refundUpi], ["Card", r.refundCard], ["Other", r.refundOther]].filter(([, v]) => (v as number) > 0).map(([m, v]) => `${m} ${formatMoney(v as number)}`).join(", ")}). </>}
                    {r.extraAmount > 0 && <>Collected {formatMoney(r.extraAmount)} extra. </>}
                    {r.reason && <>Reason: {r.reason}</>}
                  </p>
                </li>
              ))}
            </ul>
          </section>
        )}

        {(bill.membershipSold || (bill.membershipUses?.length ?? 0) > 0) && (
          <p className="no-print mt-3 text-xs text-purple-700">
            {bill.membershipSold && <>🎟 Membership sold on this bill: <b>{bill.membershipSold.planName}</b> (valid till {formatDate(bill.membershipSold.endsAt)}). </>}
            {bill.membershipUses?.map((u, i) => <span key={i}>🎟 Membership benefits used: <b>{u.membership.planName}</b> — {formatMoney(u.discountAmount)} discount (customer OTP verified). </span>)}
          </p>
        )}

        {bill.createdBy && isSuperAdmin(user.role) && (
          <p className="no-print mt-4 text-xs text-gray-400">
            Bill created by <span className="font-medium text-gray-600">{bill.createdBy.name}</span> <span className="text-gray-400">(@{bill.createdBy.username})</span>
          </p>
        )}

        <p className="mt-6 hidden text-center text-sm text-gray-500 print:block">Thank you for your visit</p>
      </div>

      {deleting && (
        <ConfirmDialog
          title={quotation ? "Delete quotation?" : "Delete bill?"}
          message={`Delete ${quotation ? "Quotation" : "Bill"} #${bill.billNo}? It goes to the Recycle Bin and can be restored for 30 days.`}
          busy={busy}
          onConfirm={deleteBill}
          onCancel={() => setDeleting(false)}
        />
      )}

      {converting && (
        <ConfirmDialog
          title="Convert to bill?"
          message={`A new bill with the same customer, items and prices will be created and the stock will be deducted. Quotation #${bill.billNo} is then marked as converted.`}
          confirmLabel="Convert to Bill"
          busy={busy}
          onConfirm={convert}
          onCancel={() => setConverting(false)}
        />
      )}

      {sendingWa && <SendWhatsAppModal bill={bill} shop={shop} onClose={() => setSendingWa(false)} />}

      {paying && (
        <Modal title="Record Payment" onClose={() => setPaying(false)}>
          <form onSubmit={recordPayment} className="space-y-3">
            <p className="text-sm text-gray-600">
              Amount due: <b className="text-red-600">{formatMoney(bill.amountDue)}</b>
            </p>
            <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">For payments made in-store, use this form. It is added to the bill like any other payment.</p>
            <div>
              <p className="label">Payment mode</p>
              <div className="grid grid-cols-4 gap-1.5" role="radiogroup" aria-label="Payment mode">
                {PAYMENT_MODES.map((m) => (
                  <button
                    key={m}
                    type="button"
                    role="radio"
                    aria-checked={payForm.mode === m}
                    onClick={() => setPayForm({ ...payForm, mode: m })}
                    className={`min-h-[44px] rounded-lg border text-sm font-medium ${
                      payForm.mode === m ? "border-indigo-600 bg-indigo-600 text-white" : "border-gray-300 bg-white text-gray-700 hover:bg-gray-50"
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>
            {payForm.mode === "UPI" && (
              <UpiCustomerPanel
                bill={bill}
                shop={shop}
                amount={Number(payForm.amount) || 0}
                onPaid={async (paid) => {
                  setPaying(false);
                  try {
                    setBill(await api<Bill>(`/api/bills/${bill.id}`));
                  } catch {}
                  toast.success(`✅ ${rupees(paid)} confirmed by you.`);
                }}
              />
            )}
            <div>
              <label className="label" htmlFor="pay-amount">Amount</label>
              <input
                id="pay-amount"
                className="input"
                type="number"
                inputMode="decimal"
                min="0"
                step="any"
                value={payForm.amount}
                onChange={(e) => setPayForm({ ...payForm, amount: e.target.value })}
                autoFocus
              />
            </div>
            <div>
              <label className="label" htmlFor="pay-date">Date</label>
              <input id="pay-date" type="date" className="input" value={payForm.paidAt} max={todayStr()} min={todayStr(new Date(bill.date))} onChange={(e) => setPayForm({ ...payForm, paidAt: e.target.value })} />
            </div>
            <div>
              <label className="label" htmlFor="pay-note">Note <span className="font-normal text-gray-500">(optional)</span></label>
              <input id="pay-note" className="input" value={payForm.note} maxLength={200} onChange={(e) => setPayForm({ ...payForm, note: e.target.value })} placeholder="e.g. UPI ref: 123456" />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" className="btn-secondary" onClick={() => setPaying(false)}>Cancel</button>
              <button type="submit" className="btn-primary" disabled={busy}>{busy ? "Saving…" : "Save payment"}</button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}
