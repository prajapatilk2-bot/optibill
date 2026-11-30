"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { isValidUpiId } from "@/lib/upi";
import { useShop } from "@/components/SessionContext";
import { useToast } from "@/components/Toast";

/** Free UPI QR codes: no payment gateway, the customer's app pays straight to your UPI ID. */
export default function PaymentsForm() {
  const shop = useShop();
  const router = useRouter();
  const toast = useToast();
  const [upiId, setUpiId] = useState(shop.upiId ?? "");
  const [upiName, setUpiName] = useState(shop.upiName ?? "");
  const [enabled, setEnabled] = useState(shop.upiQrEnabled);
  const [saving, setSaving] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (upiId.trim() && !isValidUpiId(upiId.trim())) return toast.error("Enter a valid UPI ID, like shopname@upi");
    if (enabled && !upiId.trim()) return toast.error("Enter your UPI ID before turning the QR code on");
    setSaving(true);
    try {
      await api("/api/settings", { method: "PUT", json: { upiId, upiName, upiQrEnabled: enabled } });
      toast.success("Payment settings saved");
      router.refresh();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={save} className="card space-y-4 p-4 sm:p-5">
      <div>
        <h2 className="font-semibold text-gray-900">UPI payments</h2>
        <p className="text-xs text-gray-500">
          Bills with a balance due (or a UPI payment) show a QR code that opens any UPI app with the exact amount filled in.
          Money goes straight to your UPI ID; mark the bill as paid when it arrives.
        </p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className="label" htmlFor="p-upi">UPI ID</label>
          <input id="p-upi" className="input" autoCapitalize="none" value={upiId} onChange={(e) => setUpiId(e.target.value)} placeholder="shopname@upi or 9876543210@paytm" maxLength={80} />
        </div>
        <div>
          <label className="label" htmlFor="p-name">UPI name</label>
          <input id="p-name" className="input" value={upiName} onChange={(e) => setUpiName(e.target.value)} placeholder="Name shown in UPI apps" maxLength={60} />
        </div>
      </div>
      <label className="flex min-h-[44px] cursor-pointer items-center justify-between gap-3">
        <span>
          <span className="block font-medium text-gray-900">Show UPI QR on bills</span>
          <span className="block text-xs text-gray-500">On the bill page, the PDF and the customer's tracking page.</span>
        </span>
        <input type="checkbox" role="switch" className="h-6 w-11 shrink-0 cursor-pointer accent-indigo-600" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
      </label>
      <div className="flex justify-end">
        <button type="submit" className="btn-primary" disabled={saving}>{saving ? "Saving…" : "Save payment settings"}</button>
      </div>
    </form>
  );
}
