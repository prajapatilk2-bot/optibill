"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import { formatMoney } from "@/lib/format";
import { Modal } from "@/components/ui";
import { useToast } from "@/components/Toast";
import { useWhatsappStatus } from "@/lib/useWhatsappStatus";
import { canRequestPayment } from "@/components/RequestPaymentButton";
import { upiQrOptions, upiSlots } from "@/lib/upi";
import type { Bill, ShopInfo } from "@/lib/types";

interface PaymentStatus {
  amountDue: number;
  paid: boolean;
  balancePaymentStatus: "PENDING" | "CONFIRMED" | "REJECTED" | null;
  balancePaymentMethod: string | null;
  balancePaymentAmount: number | null;
}

const POLL_EVERY_MS = 5_000;
const POLL_FOR_MS = 10 * 60_000;

/**
 * Inside "Record Payment", when the mode is UPI: two EXTRA ways to be paid (the amount field and "Save payment" still work as before).
 *  - "Show QR for Customer to Scan": the shop's UPI QR (or just the UPI ID) full-size for the customer standing at the counter
 *  - "Send Payment Request on WhatsApp": the customer gets the tracking link; this panel then asks the server every 5 seconds (up to 10 minutes)
 *    and reacts: the customer said they paid -> one tap to confirm it after checking the shop's UPI app; balance 0 -> closes the dialog.
 */
export default function UpiCustomerPanel({ bill, shop, busy, onConfirmClaim, onRejectClaim, onPaid }: {
  bill: Bill;
  shop: ShopInfo;
  busy: boolean;
  onConfirmClaim: () => void | Promise<void>;
  onRejectClaim: () => void | Promise<void>;
  onPaid: () => void | Promise<void>;
}) {
  const toast = useToast();
  const { status } = useWhatsappStatus();
  const [qrOpen, setQrOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [claim, setClaim] = useState<PaymentStatus | null>(null);
  const done = useRef(false);
  // "Show Payment Page": the /pay/<id> page (all the UPI buttons) opened for the customer's own phone; its own key, so the polling can follow it
  const pageKey = useRef(`bill${bill.id}x${Math.random().toString(36).slice(2, 10)}`);
  const [pageOpened, setPageOpened] = useState(false);
  const [pageBusy, setPageBusy] = useState(false);
  const [pageClaim, setPageClaim] = useState<number | null>(null); // the customer confirmed on the payment page: the amount
  const pageDismissed = useRef(false);

  const qr = upiQrOptions(shop)[0] ?? null;
  const slot = upiSlots(shop)[0] ?? null;
  const upiId = slot?.id ?? null;
  const canSend = canRequestPayment(bill, status);

  const send = useCallback(async () => {
    setSending(true);
    try {
      await api(`/api/bills/${bill.id}/send-payment-request`, { method: "POST" });
      setSent(true);
      toast.success("✓ Sent!");
    } catch (e) {
      toast.error((e as Error).message || "WhatsApp not connected. Please check Settings.");
    } finally {
      setSending(false);
    }
  }, [bill.id, toast]);

  async function showPaymentPage() {
    // the tab is opened first, inside the tap (a browser blocks one opened after a wait), and pointed at the page once it exists
    const tab = window.open("", "_blank");
    setPageBusy(true);
    try {
      const r = await api<{ url: string }>("/api/pending-payment", {
        method: "POST",
        json: { customerPhone: (bill.customerMobile ?? "").replace(/\D/g, ""), customerName: bill.customerName || undefined, amount: bill.amountDue, sessionKey: pageKey.current, sendWhatsapp: false },
      });
      pageDismissed.current = false;
      setPageClaim(null);
      setPageOpened(true);
      if (tab) tab.location.href = r.url;
      else window.location.href = r.url;
    } catch (e) {
      tab?.close();
      toast.error((e as Error).message);
    } finally {
      setPageBusy(false);
    }
  }
  // the shop checked its UPI app: the money is added to the bill as a UPI payment, and the payment request is tied to the bill
  async function receivePageClaim() {
    if (pageClaim === null) return;
    setPageBusy(true);
    try {
      await api(`/api/bills/${bill.id}/payments`, { method: "POST", json: { mode: "UPI", amount: pageClaim, notes: "Paid on the payment page (customer confirmed)" } });
      void api("/api/pending-payment/link", { method: "POST", json: { sessionKey: pageKey.current, billId: bill.id } }).catch(() => {});
      done.current = true;
      await onPaid();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setPageBusy(false);
    }
  }

  // after a request went out (WhatsApp, or the payment page opened): look every 5 seconds, for at most 10 minutes
  const watching = sent || pageOpened;
  useEffect(() => {
    if (!watching) return;
    const started = Date.now();
    let stop = false;
    const tick = async () => {
      if (stop || done.current) return;
      try {
        const r = await api<PaymentStatus>(`/api/bills/${bill.id}/payment-status`);
        if (stop) return;
        if (r.paid) {
          done.current = true;
          await onPaid();
          return;
        }
        setClaim(r.balancePaymentStatus === "PENDING" ? r : null);
        if (pageOpened && !pageDismissed.current) {
          const pp = await api<{ status: string; amount: number }>(`/api/pending-payment/status?sessionKey=${pageKey.current}`).catch(() => null);
          if (!stop && pp && pp.status === "confirmed") setPageClaim(pp.amount);
        }
      } catch {
        /* a failed look is simply tried again */
      }
    };
    const t = setInterval(() => {
      if (Date.now() - started > POLL_FOR_MS) clearInterval(t);
      else void tick();
    }, POLL_EVERY_MS);
    return () => {
      stop = true;
      clearInterval(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [watching, bill.id]);

  return (
    <div className="space-y-2 rounded-lg border border-indigo-200 bg-indigo-50/60 p-3" role="group" aria-label="UPI options for the customer">
      <p className="text-xs font-semibold uppercase tracking-wide text-indigo-800">Customer pays by UPI</p>
      <div className="flex flex-col gap-2 sm:flex-row">
        <button type="button" className="btn-secondary min-h-[44px] flex-1" onClick={() => setQrOpen(true)} disabled={!qr && !upiId}>
          📱 Show QR for Customer to Scan
        </button>
        <button type="button" className="btn min-h-[44px] flex-1 bg-green-700 text-white hover:bg-green-800" onClick={send} disabled={sending || !canSend} title={canSend ? undefined : "Needs the customer's phone number and a connected WhatsApp"}>
          {sending ? "Sending…" : sent ? "✓ Sent!" : "💬 Send Payment Request on WhatsApp"}
        </button>
      </div>
      <button type="button" className="btn-secondary min-h-[40px] w-full text-sm" onClick={showPaymentPage} disabled={pageBusy || !(bill.amountDue > 0) || (!qr && !upiId)} title="Opens the payment page in a new tab, to show on the customer's phone">
        {pageBusy ? "Opening…" : "🔗 Show Payment Page"}
      </button>
      {pageOpened && !pageClaim && <p className="text-sm text-indigo-900">Payment page opened. When the customer pays and confirms there, this page will update automatically.</p>}
      {!qr && !upiId && <p className="text-xs text-amber-800">No UPI QR or UPI ID is set up yet (Settings → Payments).</p>}
      {!canSend && <p className="text-xs text-gray-600">WhatsApp needs the customer&apos;s phone number and a connected WhatsApp.</p>}
      {sent && !claim && (
        <p className="text-sm text-indigo-900">
          Customer will receive the tracking link. They can pay and confirm from there. This page will update automatically.
        </p>
      )}
      {pageClaim !== null && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-3" role="status" aria-label="Customer confirmed on the payment page">
          <p className="text-sm font-semibold text-amber-900">The customer says they paid {formatMoney(pageClaim)} on the payment page.</p>
          <p className="text-xs text-amber-900">Check your UPI app, then confirm. (Money is only added once you confirm.)</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" className="btn-primary" disabled={busy || pageBusy} onClick={() => void receivePageClaim()}>✅ Yes, received</button>
            <button type="button" className="btn-secondary" disabled={busy || pageBusy} onClick={() => { pageDismissed.current = true; setPageClaim(null); }}>Not received</button>
          </div>
        </div>
      )}
      {claim && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-3" role="status" aria-label="Customer says they paid">
          <p className="text-sm font-semibold text-amber-900">The customer says they paid {formatMoney(claim.balancePaymentAmount ?? bill.amountDue)} by UPI.</p>
          <p className="text-xs text-amber-900">Check your UPI app, then confirm. (Money is only added once you confirm.)</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" className="btn-primary" disabled={busy} onClick={() => void onConfirmClaim()}>✅ Yes, received</button>
            <button type="button" className="btn-secondary" disabled={busy} onClick={() => void onRejectClaim()}>Not received</button>
          </div>
        </div>
      )}

      {qrOpen && (
        <Modal title="Scan to pay" onClose={() => setQrOpen(false)}>
          <div className="text-center" aria-label="UPI QR for the customer">
            {qr ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={qr.image} alt="Shop UPI QR code" width={250} height={250} className="mx-auto h-[250px] w-[250px] rounded-lg border border-gray-200 object-contain" />
            ) : (
              <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">Ask customer to enter this UPI ID in their app</p>
            )}
            {upiId && <p className="mt-3 break-all text-lg font-bold text-gray-900">{upiId}</p>}
            <p className="mt-1 text-lg font-semibold text-indigo-700">Customer scan करें</p>
            <p className="mt-1 text-sm text-gray-600">Amount due: <b className="text-red-600">{formatMoney(bill.amountDue)}</b></p>
            <button type="button" className="btn-primary mt-4 w-full" onClick={() => setQrOpen(false)}>Close</button>
          </div>
        </Modal>
      )}
    </div>
  );
}
