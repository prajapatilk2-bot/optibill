"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { isValidUpiId } from "@/lib/upi";
import { useShop } from "@/components/SessionContext";
import { useToast } from "@/components/Toast";

const MAX_QR_BYTES = 300 * 1024;

/** Upload button + 80×80 preview + Remove for one QR image. The file is read in the browser (FileReader) into a data URL. */
function QrUpload({ label, value, onChange }: { label: string; value: string | null; onChange: (v: string | null) => void }) {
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
    reader.onload = () => onChange(String(reader.result));
    reader.onerror = () => toast.error("That image could not be read");
    reader.readAsDataURL(file);
  }

  return (
    <div>
      <p className="label">{label}</p>
      <div className="flex items-center gap-3">
        {value && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={value} alt={`${label} preview`} width={80} height={80} className="h-20 w-20 shrink-0 rounded-lg border border-gray-200 bg-white object-contain" />
        )}
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-secondary" onClick={() => ref.current?.click()}>
            {value ? "Change image" : "Upload QR Image"}
          </button>
          {value && (
            <button type="button" className="btn-secondary" onClick={() => onChange(null)}>
              Remove
            </button>
          )}
          <input ref={ref} type="file" accept="image/png,image/jpeg" className="hidden" onChange={pick} />
        </div>
      </div>
      {error ? <p role="alert" className="mt-1 text-xs text-red-600">{error}</p> : <p className="mt-1 text-xs text-gray-500">JPG or PNG, up to 300 KB.</p>}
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
  const [saving, setSaving] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (upiId.trim() && !isValidUpiId(upiId.trim())) return toast.error("Enter a valid UPI ID, like shopname@upi");
    if (upiId2.trim() && !isValidUpiId(upiId2.trim())) return toast.error("Enter a valid second UPI ID, like shopname@upi");
    if (enabled && !upiId.trim() && !upiId2.trim() && !qr1 && !qr2) return toast.error("Enter a UPI ID or upload a QR image before showing UPI on bills");
    setSaving(true);
    try {
      await api("/api/settings", {
        method: "PUT",
        json: { upiId, upiName, upiQr1Base64: qr1, upiId2, upiName2, upiQr2Base64: qr2, upiQrEnabled: enabled },
      });
      toast.success("Payment settings saved");
      router.refresh();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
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
        <QrUpload label="QR image" value={qr1} onChange={setQr1} />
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
        <QrUpload label="QR image 2" value={qr2} onChange={setQr2} />
      </fieldset>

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
  );
}
