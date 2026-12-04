"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { isValidUpiId } from "@/lib/upi";
import { useShop, useUser } from "@/components/SessionContext";
import PasswordConfirmModal from "@/components/PasswordConfirmModal";
import { isSuperAdmin } from "@/lib/roles";
import { useToast } from "@/components/Toast";

/**
 * UPI: up to two UPI IDs. Every QR (at the counter, on bills, on customer pages) is DRAWN from the UPI ID each time it is needed: no QR image is
 * uploaded or stored anywhere. The preview below is that same picture, fetched from the server.
 */
export default function PaymentsForm() {
  const shop = useShop();
  const router = useRouter();
  const toast = useToast();
  const [upiId, setUpiId] = useState(shop.upiId ?? "");
  const [upiName, setUpiName] = useState(shop.upiName ?? "");
  const [upiId2, setUpiId2] = useState(shop.upiId2 ?? "");
  const [upiName2, setUpiName2] = useState(shop.upiName2 ?? "");
  const [enabled, setEnabled] = useState(shop.upiQrEnabled);
  const [primary, setPrimary] = useState<1 | 2>(shop.upiQrPrimary === 2 ? 2 : 1);
  const [bankNumbers, setBankNumbers] = useState(shop.bankAlertNumbers ?? "");
  const [saving, setSaving] = useState(false);
  const [askPassword, setAskPassword] = useState(false); // the "confirm your password" dialog (changing where customers pay)
  const [stamp, setStamp] = useState(0); // makes the preview picture load again after a save
  const owner = isSuperAdmin(useUser().role);

  // Changing a UPI ID, or which one is primary, changes where customers send their money: that needs the password
  const saved1 = shop.upiId ?? "";
  const saved2 = shop.upiId2 ?? "";
  const destinationChanged = upiId.trim() !== saved1 || upiId2.trim() !== saved2 || bankNumbers.replace(/\s/g, "") !== (shop.bankAlertNumbers ?? "") || (shop.upiQrPrimary === 2 ? 2 : 1) !== primary;

  function save(e: React.FormEvent) {
    e.preventDefault();
    if (upiId.trim() && !isValidUpiId(upiId.trim())) return toast.error("Enter a valid UPI ID, like shopname@upi");
    if (upiId2.trim() && !isValidUpiId(upiId2.trim())) return toast.error("Enter a valid second UPI ID, like shopname@upi");
    if (enabled && !upiId.trim() && !upiId2.trim()) return toast.error("Enter a UPI ID before showing UPI on bills");
    if (owner && destinationChanged) return setAskPassword(true); // nothing is saved until the password is confirmed
    persist().catch((err) => toast.error((err as Error).message));
  }

  /** Sends the settings. `confirmPassword` goes along when a UPI ID changed (the server checks it again). */
  async function persist(confirmPassword?: string) {
    setSaving(true);
    try {
      await api("/api/settings", {
        method: "PUT",
        json: {
          upiId, upiName, upiId2, upiName2, upiQrEnabled: enabled,
          ...(owner ? { upiQrPrimary: primary, bankAlertNumbers: bankNumbers } : {}),
          ...(confirmPassword ? { confirmPassword } : {}),
        },
      });
      toast.success(destinationChanged && confirmPassword ? "UPI details updated" : "Payment settings saved");
      setStamp(Date.now());
      router.refresh();
    } finally {
      setSaving(false);
    }
  }

  /** The dialog's Confirm: check the password, then save. A wrong password stays in the dialog. */
  async function confirmAndSave(password: string) {
    const r = await api<{ valid: boolean }>("/api/auth/verify-password", { method: "POST", json: { password } });
    if (!r.valid) throw new Error("Incorrect password");
    try {
      await persist(password);
    } catch (err) {
      if (/incorrect password/i.test((err as Error).message)) throw new Error("Incorrect password");
      setAskPassword(false);
      toast.error((err as Error).message);
      return;
    }
    setAskPassword(false);
  }

  /** Cancel in the password dialog: the edits are dropped and nothing is saved. */
  function discardChanges() {
    setAskPassword(false);
    setUpiId(shop.upiId ?? "");
    setUpiId2(shop.upiId2 ?? "");
    setPrimary(shop.upiQrPrimary === 2 ? 2 : 1);
    setBankNumbers(shop.bankAlertNumbers ?? "");
  }

  const previews = [
    ...(saved1 ? [{ slot: 1, id: saved1, name: shop.upiName }] : []),
    ...(saved2 ? [{ slot: 2, id: saved2, name: shop.upiName2 }] : []),
  ];

  return (
    <>
    <form onSubmit={save} className="card space-y-5 p-4 sm:p-5">
      <div>
        <h2 className="font-semibold text-gray-900">UPI payments</h2>
        <p className="text-xs text-gray-500">
          Enter your UPI ID. The QR codes customers scan (at the counter, on bills and on payment pages) are made from it automatically.
          Money goes straight to your UPI ID; mark the bill as paid when it arrives.
        </p>
      </div>

      <fieldset className="space-y-3">
        <legend className="mb-1 text-sm font-semibold text-gray-800">UPI 1</legend>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="p-upi">UPI ID</label>
            <input id="p-upi" className="input" autoCapitalize="none" value={upiId} onChange={(e) => setUpiId(e.target.value)} placeholder="shopname@upi or 9876543210@paytm" maxLength={80} />
          </div>
          <div>
            <label className="label" htmlFor="p-name">UPI Name</label>
            <input id="p-name" className="input" value={upiName} onChange={(e) => setUpiName(e.target.value)} placeholder="Name shown in UPI apps" maxLength={60} />
          </div>
        </div>
      </fieldset>

      <fieldset className="space-y-3 border-t border-gray-100 pt-4">
        <legend className="mb-1 text-sm font-semibold text-gray-800">Second UPI — optional</legend>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="p-upi2">UPI ID 2</label>
            <input id="p-upi2" className="input" autoCapitalize="none" value={upiId2} onChange={(e) => setUpiId2(e.target.value)} placeholder="second@upi" maxLength={80} />
          </div>
          <div>
            <label className="label" htmlFor="p-name2">UPI Name 2</label>
            <input id="p-name2" className="input" value={upiName2} onChange={(e) => setUpiName2(e.target.value)} placeholder="Name shown in UPI apps" maxLength={60} />
          </div>
        </div>
        {owner && upiId.trim() && upiId2.trim() && (
          <div role="radiogroup" aria-label="Primary UPI" className="flex flex-wrap items-center gap-3 text-sm">
            <span className="font-medium text-gray-800">Primary UPI (shown first):</span>
            {([1, 2] as const).map((n) => (
              <label key={n} className="inline-flex min-h-[36px] cursor-pointer items-center gap-1.5">
                <input type="radio" name="primary-upi" className="accent-indigo-600" checked={primary === n} onChange={() => setPrimary(n)} /> UPI {n}
              </label>
            ))}
          </div>
        )}
      </fieldset>

      <section className="space-y-2 border-t border-gray-100 pt-4" aria-label="UPI QR preview">
        <h3 className="text-sm font-semibold text-gray-800">Your QR code</h3>
        {previews.length === 0 ? (
          <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">Please add your UPI ID first</p>
        ) : (
          <>
            <div className="flex flex-wrap gap-5">
              {previews.map((p) => (
                <div key={p.slot} className="text-center">
                  {/* the picture is drawn by the server from the saved UPI ID on every load */}
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={`/api/shop/1/qr?slot=${p.slot}&t=${stamp}`} alt={`QR for ${p.id}`} width={160} height={160} className="h-40 w-40 rounded-lg border border-gray-200 bg-white object-contain p-1" />
                  <p className="mt-1 break-all text-xs text-gray-600">{p.name ? `${p.name} · ` : ""}{p.id}</p>
                </div>
              ))}
            </div>
            <p className="text-xs text-gray-500">This QR is auto-generated from your UPI ID above (the saved one). Nothing is uploaded or stored.</p>
          </>
        )}
        {owner && <p className="text-xs text-gray-500">Changing a UPI ID asks for your password when you save.</p>}
      </section>

      {owner && (
        <section className="space-y-2 border-t border-gray-100 pt-4" aria-label="Bank alert numbers">
          <h3 className="text-sm font-semibold text-gray-800">Bank alerts on WhatsApp (optional)</h3>
          <p className="text-xs text-gray-500">
            If your bank sends credit alerts to this shop&apos;s WhatsApp, enter the bank&apos;s WhatsApp number(s) here (with country code, e.g. 919876543210; separate several with commas).
            A &ldquo;credited&rdquo; alert from one of these numbers, with the amount (or the OB… reference) of a waiting payment request, confirms it automatically.
            Messages from any other number are ignored: anyone can send you a WhatsApp, so only a number you list here is trusted. Leave empty to switch this off.
          </p>
          <input id="p-bank" aria-label="Bank WhatsApp numbers" className="input" value={bankNumbers} onChange={(e) => setBankNumbers(e.target.value)} placeholder="91XXXXXXXXXX" maxLength={120} inputMode="tel" />
        </section>
      )}

      {owner && previews.length > 0 && (
        <details className="rounded-lg border border-gray-200 p-3 text-sm" aria-label="Test QR codes">
          <summary className="cursor-pointer font-semibold text-gray-800">Payment failing in PhonePe / GPay / Paytm? Test QR codes</summary>
          <p className="mt-2 text-xs text-gray-600">Scan each with the app that fails and pay ₹1. They all pay your first UPI ID. Tell the developer which ones work.</p>
          <div className="mt-2 flex flex-wrap gap-4">
            {([["bare", "1. Minimal: pa, pn, am"], ["cu", "2. + cu=INR"], ["tn", "3. + cu=INR + tn=test"], ["encoded", "4. Minimal, but @ written as %40 (the old way)"]] as const).map(([k, label]) => (
              <div key={k} className="w-36 text-center">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`/api/shop/1/qr?slot=1&test=${k}&t=${stamp}`} alt={`Test QR ${label}`} width={140} height={140} className="mx-auto h-[140px] w-[140px] rounded-md border border-gray-200 bg-white p-1" />
                <p className="mt-1 text-xs text-gray-700">{label}</p>
              </div>
            ))}
          </div>
        </details>
      )}

      <label className="flex min-h-[44px] cursor-pointer items-center justify-between gap-3">
        <span>
          <span className="block font-medium text-gray-900">Show UPI on bills</span>
          <span className="block text-xs text-gray-500">&ldquo;Scan to Pay&rdquo; on the bill page, the new-bill page and the PDF.</span>
        </span>
        <input type="checkbox" role="switch" className="h-6 w-11 shrink-0 cursor-pointer accent-indigo-600" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
      </label>
      <div className="flex justify-end">
        <button type="submit" className="btn-primary" disabled={saving}>{saving ? "Saving…" : "Save payment settings"}</button>
      </div>
    </form>
    {askPassword && (
      <PasswordConfirmModal
        title="Confirm your password to change your UPI details"
        hint="Changing a UPI ID changes where customers send their money, so please confirm it is you."
        onConfirm={confirmAndSave}
        onCancel={discardChanges}
      />
    )}
    </>
  );
}
