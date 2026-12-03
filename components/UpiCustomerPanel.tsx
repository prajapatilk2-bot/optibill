"use client";

import { useRef, useState } from "react";
import { api } from "@/lib/api";
import { formatMoney } from "@/lib/format";
import { rupees } from "@/lib/whatsapp";
import { Modal } from "@/components/ui";
import { useToast } from "@/components/Toast";
import { useWhatsappStatus } from "@/lib/useWhatsappStatus";
import { canRequestPayment } from "@/components/RequestPaymentButton";
import { staticQrOptions, upiSlots } from "@/lib/upi";
import type { Bill, ShopInfo } from "@/lib/types";

/**
 * Inside "Record Payment", when the mode is UPI: ways to be paid, then the ONE way a payment gets recorded.
 *  - "Show QR for Customer to Scan": the shop's UPI QR (or just the UPI ID) full-size for the customer at the counter
 *  - "Send Payment Request on WhatsApp": the customer gets the tracking link with the payment options
 *  - "Show Payment Page": /pay/<id> opened in a new tab, for the customer's own phone
 *  - "✅ I checked my UPI app — ₹X received — Confirm": the shop owner has SEEN the money in their own UPI / bank app, and says so. Only this adds the
 *    payment to the bill. Nothing the customer does on any page is trusted, so nothing is detected or polled here.
 */
export default function UpiCustomerPanel({ bill, shop, amount, onPaid }: {
  bill: Bill;
  shop: ShopInfo;
  /** the amount typed in the dialog (what the shop says arrived) */
  amount: number;
  onPaid: (amount: number) => void | Promise<void>;
}) {
  const toast = useToast();
  const { status } = useWhatsappStatus();
  const [qrOpen, setQrOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [pageBusy, setPageBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const page = useRef<{ id: string; key: string } | null>(null); // the /pay page opened for this bill, if any
  const asked = sent || page.current !== null;

  const qr = staticQrOptions(shop)[0] ?? null; // the counter QR, drawn by the server from the UPI ID
  const slot = upiSlots(shop).find((x) => x.slot === (qr?.slot ?? 1)) ?? null;
  const upiId = slot?.id ?? null;
  const canSend = canRequestPayment(bill, status);

  async function send() {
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
  }

  async function showPaymentPage() {
    // the tab is opened first, inside the tap (a browser blocks one opened after a wait), and pointed at the page once it exists
    const tab = window.open("", "_blank");
    setPageBusy(true);
    try {
      const key = `bill${bill.id}x${Math.random().toString(36).slice(2, 10)}`;
      const r = await api<{ id: string; url: string }>("/api/pending-payment", {
        method: "POST",
        json: { customerPhone: (bill.customerMobile ?? "").replace(/\D/g, ""), customerName: bill.customerName || undefined, amount: bill.amountDue, sessionKey: key, sendWhatsapp: false },
      });
      page.current = { id: r.id, key };
      if (tab) tab.location.href = r.url;
      else window.location.href = r.url;
    } catch (e) {
      tab?.close();
      toast.error((e as Error).message);
    } finally {
      setPageBusy(false);
    }
  }

  async function confirm() {
    if (!(amount > 0)) return toast.error("Enter the amount you received");
    if (amount > bill.amountDue + 0.004) return toast.error(`Amount is more than the due amount (${formatMoney(bill.amountDue)})`);
    setConfirming(true);
    try {
      await api(`/api/bills/${bill.id}/payments`, { method: "POST", json: { mode: "UPI", amount, notes: "UPI payment confirmed by the shop after checking its UPI app" } });
      if (page.current) {
        // the payment request made for this bill is marked as verified by the shop and tied to the bill
        void api(`/api/pending-payment/${page.current.id}/shop-verify`, { method: "POST" }).then(() => api("/api/pending-payment/link", { method: "POST", json: { sessionKey: page.current!.key, billId: bill.id } })).catch(() => {});
      }
      await onPaid(amount);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setConfirming(false);
    }
  }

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
      {!qr && !upiId && <p className="text-xs text-amber-800">No UPI QR or UPI ID is set up yet (Settings → Payments).</p>}
      {!canSend && <p className="text-xs text-gray-600">WhatsApp needs the customer&apos;s phone number and a connected WhatsApp.</p>}
      {asked && (
        <p className="rounded-lg bg-indigo-100 px-3 py-2 text-sm text-indigo-900" role="status">
          ⏳ Payment request sent. When customer pays, you will get a notification on your PhonePe/GPay app. Then tap below to confirm.
        </p>
      )}
      <button type="button" className="btn w-full bg-green-700 px-3 text-sm font-semibold text-white hover:bg-green-800" onClick={confirm} disabled={confirming} aria-label="Confirm UPI payment received">
        {confirming ? "Confirming…" : `✅ I checked my UPI app — ${rupees(amount > 0 ? amount : 0)} received — Confirm`}
      </button>

      {qrOpen && (
        <Modal title="Scan to pay" onClose={() => setQrOpen(false)}>
          <div className="text-center" aria-label="UPI QR for the customer">
            {qr ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={qr.src} alt="Shop UPI QR code" width={250} height={250} className="mx-auto h-[250px] w-[250px] rounded-lg border border-gray-200 object-contain" />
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
