"use client";

import { useState } from "react";
import { api } from "@/lib/api";
import { buildQuotationMessage, buildWhatsAppMessage } from "@/lib/whatsapp";
import { newBillMessage } from "@/lib/whatsappTemplates";
import { resolveBranding } from "@/lib/branding";
import { trackingUrl } from "@/lib/trackingUrl";
import type { Bill, ShopInfo } from "@/lib/types";
import { Modal } from "@/components/ui";
import { useToast } from "@/components/Toast";

/** "📱 Send WhatsApp": edit the message and number, then send it from the shop's own WhatsApp (through the server). */
export default function SendWhatsAppModal({ bill, shop, onClose }: { bill: Bill; shop: ShopInfo; onClose: () => void }) {
  const toast = useToast();
  const shopName = resolveBranding(shop, bill.subStore).shopName;
  const short = () =>
    bill.type === "QUOTATION" ? buildQuotationMessage(bill, shop) : newBillMessage({
      customerName: bill.customerName,
      billNumber: bill.billNo,
      shopName,
      total: bill.total,
      paid: bill.amountPaid,
      due: bill.amountDue,
      trackUrl: trackingUrl(bill.trackingToken),
    });
  const [phone, setPhone] = useState(bill.customerMobile ?? "");
  const [message, setMessage] = useState(short);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (!phone.trim()) return setError("Enter the customer's phone number");
    if (!message.trim()) return setError("Message can't be empty");
    setSending(true);
    setError("");
    try {
      await api(`/api/bills/${bill.id}/whatsapp`, { method: "POST", json: { phone, message } });
      toast.success("WhatsApp message sent ✅");
      onClose();
    } catch (err) {
      const msg = (err as Error).message;
      setError(msg);
      toast.error(msg);
    } finally {
      setSending(false);
    }
  }

  return (
    <Modal title="📱 Send WhatsApp" onClose={onClose}>
      <form onSubmit={send} className="space-y-3">
        <div>
          <label className="label" htmlFor="wa-phone">Customer's phone</label>
          <input id="wa-phone" className="input" type="tel" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="98765 43210" maxLength={20} />
        </div>
        <div>
          <div className="mb-1 flex items-center justify-between gap-2">
            <label className="label !mb-0" htmlFor="wa-message">Message</label>
            <span className="flex gap-3 text-xs">
              <button type="button" className="text-indigo-600 underline" onClick={() => setMessage(short())}>Short</button>
              <button type="button" className="text-indigo-600 underline" onClick={() => setMessage(buildWhatsAppMessage(bill, shop))}>Full bill</button>
            </span>
          </div>
          <textarea id="wa-message" className="input min-h-[200px] font-sans" value={message} onChange={(e) => setMessage(e.target.value)} maxLength={4000} />
        </div>
        {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn-primary" disabled={sending}>{sending ? "Sending…" : "Send"}</button>
        </div>
      </form>
    </Modal>
  );
}
