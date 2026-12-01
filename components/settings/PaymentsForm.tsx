"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { isValidUpiId } from "@/lib/upi";
import { useShop, useUser } from "@/components/SessionContext";
import PasswordConfirmModal from "@/components/PasswordConfirmModal";
import { isSuperAdmin } from "@/lib/roles";
import { useToast } from "@/components/Toast";

const MAX_QR_BYTES = 300 * 1024;

/**
 * One QR slot: the image (or a dashed "upload" box), a label, "Set as Primary" and Remove.
 * The file is read in the browser (FileReader) into a data URL and saved with the other payment settings.
 */
function QrCard({ n, value, onChange, label, onLabel, primary, onPrimary }: { n: 1 | 2; value: string | null; onChange: (v: string | null) => void; label: string; onLabel: (v: string) => void; primary: boolean; onPrimary: () => void }) {
  const toast = useToast();
  const ref = useRef<HTMLInputElement>(null);
  const [error, setError] = useState("");

  function pick(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setError("");
    if (!/^image\/(png|jpeg)$/.test(file.type)) return setError("Please choose a JPG or PNG image.");
    if (file.size > MAX_QR_BYTES) return setError(`That image is too large (${Math.round(file.size / 1024)} KB). The limit is 300 KB.`);
    const reader = new FileReader();
    reader.onload = () => onChange(String(reader.result)); // previews at once
    reader.onerror = () => toast.error("That image could not be read");
    reader.readAsDataURL(file);
  }

  return (
    <div className={`rounded-xl border-2 p-3 ${primary ? "border-green-500 bg-green-50/40" : "border-gray-200"}`} aria-label={`QR Code ${n}`}>
      <div className="mb-2 flex items-center justify-between gap-2">
        <p className="text-sm font-semibold text-gray-800">QR Code {n}</p>
        {primary && <span className="rounded-full bg-green-600 px-2 py-0.5 text-xs font-bold text-white">✓ Primary</span>}
      </div>
      <button type="button" onClick={() => ref.current?.click()} className="mx-auto block" aria-label={value ? `Change QR Code ${n} image` : `Upload QR Code ${n} image`}>
        {value ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={value} alt={`QR Code ${n}`} className="h-36 w-36 rounded-lg border border-gray-200 bg-white object-contain" />
        ) : (
          <span className="flex h-36 w-36 flex-col items-center justify-center gap-1 rounded-lg border-2 border-dashed border-gray-300 text-xs text-gray-500 hover:border-indigo-400 hover:text-indigo-600">
            <span className="text-2xl">＋</span>
            Click to upload
          </span>
        )}
      </button>
      <input ref={ref} type="file" accept="image/png,image/jpeg" className="hidden" onChange={pick} />
      {error ? <p role="alert" className="mt-1 text-center text-xs text-red-600">{error}</p> : <p className="mt-1 text-center text-xs text-gray-500">JPG or PNG, up to 300 KB</p>}
      <label className="label mt-2" htmlFor={`qr-label-${n}`}>Label</label>
      <input id={`qr-label-${n}`} className="input" value={label} maxLength={40} onChange={(e) => onLabel(e.target.value)} placeholder={n === 1 ? "Main QR" : "Backup QR"} />
      <div className="mt-2 grid grid-cols-2 gap-2">
        <button type="button" className={primary ? "btn min-h-0 h-10 bg-green-600 px-2 text-sm text-white" : "btn-secondary min-h-0 h-10 px-2 text-sm"} disabled={!value || primary} onClick={onPrimary} title={value ? undefined : "Upload an image first"}>
          {primary ? "Primary" : "Set as Primary"}
        </button>
        <button type="button" className="btn-secondary min-h-0 h-10 px-2 text-sm" disabled={!value} onClick={() => onChange(null)}>Remove</button>
      </div>
    </div>
  );
}

/** UPI: up to two UPI IDs, each with the shop's own QR image. Shown on bills, the bill page and the PDF. */
export default function PaymentsForm() {
  const shop = useShop();
  const router = useRouter();
  const toast = useToast();
  const [upiId, setUpiId] = useState(shop.upiId ?? "");
  const [upiName, setUpiName] = useState(shop.upiName ?? "");
  const [qr1, setQr1] = useState<string | null>(shop.upiQr1 ?? null);
  const [upiId2, setUpiId2] = useState(shop.upiId2 ?? "");
  const [upiName2, setUpiName2] = useState(shop.upiName2 ?? "");
  const [qr2, setQr2] = useState<string | null>(shop.upiQr2 ?? null);
  const [enabled, setEnabled] = useState(shop.upiQrEnabled);
  const [primary, setPrimary] = useState<1 | 2>(shop.upiQrPrimary === 2 ? 2 : 1);
  const [label1, setLabel1] = useState(shop.upiQr1Label ?? "");
  const [label2, setLabel2] = useState(shop.upiQr2Label ?? "");
  const [saving, setSaving] = useState(false);
  const [askPassword, setAskPassword] = useState(false); // the "confirm your password" dialog (QR changes only)
  const owner = isSuperAdmin(useUser().role); // the QR section is for the shop owner only: others don't even see it

  // Did the owner change a QR image or which one is primary? Those need the password.
  const qrChanged = (shop.upiQr1 ?? null) !== qr1 || (shop.upiQr2 ?? null) !== qr2 || (shop.upiQrPrimary === 2 ? 2 : 1) !== primary;

  function save(e: React.FormEvent) {
    e.preventDefault();
    if (upiId.trim() && !isValidUpiId(upiId.trim())) return toast.error("Enter a valid UPI ID, like shopname@upi");
    if (upiId2.trim() && !isValidUpiId(upiId2.trim())) return toast.error("Enter a valid second UPI ID, like shopname@upi");
    if (enabled && !upiId.trim() && !upiId2.trim() && !qr1 && !qr2) return toast.error("Enter a UPI ID or upload a QR image before showing UPI on bills");
    if (owner && qrChanged) return setAskPassword(true); // nothing is saved until the password is confirmed
    persist().catch((err) => toast.error((err as Error).message));
  }

  /** Sends the settings. `confirmPassword` goes along when QR codes changed (the server checks it again). */
  async function persist(confirmPassword?: string) {
    setSaving(true);
    try {
      await api("/api/settings", {
        method: "PUT",
        json: {
          upiId, upiName, upiId2, upiName2, upiQrEnabled: enabled,
          // only the owner ever sends QR fields (the server refuses them from anyone else)
          ...(owner ? { upiQr1Base64: qr1, upiQr2Base64: qr2, upiQrPrimary: primary, upiQr1Label: label1, upiQr2Label: label2 } : {}),
          ...(confirmPassword ? { confirmPassword } : {}),
        },
      });
      toast.success(qrChanged && confirmPassword ? "UPI QR codes updated" : "Payment settings saved");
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

  /** Cancel in the password dialog: the QR edits are dropped and nothing is saved. */
  function discardQrChanges() {
    setAskPassword(false);
    setQr1(shop.upiQr1 ?? null);
    setQr2(shop.upiQr2 ?? null);
    setPrimary(shop.upiQrPrimary === 2 ? 2 : 1);
    setLabel1(shop.upiQr1Label ?? "");
    setLabel2(shop.upiQr2Label ?? "");
  }

  return (
    <>
    <form onSubmit={save} className="card space-y-5 p-4 sm:p-5">
      <div>
        <h2 className="font-semibold text-gray-900">UPI payments</h2>
        <p className="text-xs text-gray-500">
          Upload your own QR image(s) (from PhonePe, Google Pay, Paytm…) and/or enter a UPI ID. They show on the bill page, the new-bill page and the PDF so customers can scan and pay.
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
              </fieldset>

      {owner && (
      <section className="space-y-3 border-t border-gray-100 pt-4" aria-label="UPI QR Codes">
        <div>
          <h3 className="flex items-center gap-2 text-sm font-semibold text-gray-800">
            <span aria-hidden>🔒</span> UPI QR Codes <span className="font-normal text-gray-400">•</span> <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">Owner only</span>
          </h3>
          <p className="text-xs text-gray-500">
            Upload up to two QR images. When you take UPI payment on a new bill, the <b>primary</b> QR pops up for the customer to scan, with a button to switch to the other one if it doesn&apos;t work.
          </p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <QrCard n={1} value={qr1} onChange={(v) => { setQr1(v); if (!v && primary === 1 && qr2) setPrimary(2); }} label={label1} onLabel={setLabel1} primary={primary === 1 && !!qr1} onPrimary={() => setPrimary(1)} />
          <QrCard n={2} value={qr2} onChange={(v) => { setQr2(v); if (!v && primary === 2 && qr1) setPrimary(1); }} label={label2} onLabel={setLabel2} primary={primary === 2 && !!qr2} onPrimary={() => setPrimary(2)} />
        </div>
        <p className="text-xs text-gray-500">Changing a QR code asks for your password when you save.</p>
      </section>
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
        title="Confirm your password to update UPI QR codes"
        hint="Changing the QR codes changes where customers send their money, so please confirm it is you."
        onConfirm={confirmAndSave}
        onCancel={discardQrChanges}
      />
    )}
    </>
  );
}
