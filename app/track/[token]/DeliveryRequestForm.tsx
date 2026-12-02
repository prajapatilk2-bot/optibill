"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { formatMoney } from "@/lib/format";
import { upiLink } from "@/lib/upi";
import { deliveryChargeFor, deliveryPaymentRef } from "@/lib/delivery";

export interface DeliveryFormProps {
  token: string;
  billNo: string;
  shopName: string;
  /** the shop's WhatsApp number (digits), for questions: a screenshot is never treated as proof of payment */
  shopWhatsapp: string | null;
  chargeType: "fixed" | "per_km";
  fixedCharge: number | null;
  perKm: number;
  note: string | null;
  /** null = the shop takes no UPI payments here (only cash on delivery is offered) */
  upi: { id: string | null; name: string | null; qrImage: string | null } | null;
}

/** The home-delivery request: address, how the delivery charge will be paid (cash on delivery, or UPI now), then send. */
export default function DeliveryRequestForm(p: DeliveryFormProps) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [address, setAddress] = useState("");
  const [km, setKm] = useState("");
  const [method, setMethod] = useState<"COD" | "UPI">("COD");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [qr, setQr] = useState<string | null>(null);

  const distance = Number(km);
  const charge = deliveryChargeFor({ deliveryEnabled: true, deliveryChargeType: p.chargeType, deliveryFixedCharge: p.fixedCharge, deliveryPerKm: p.perKm, deliveryMinOrder: null }, p.chargeType === "per_km" ? distance : null);

  // UPI: the deep link opens PhonePe / GPay / Paytm on a phone; the QR is for people on a computer (scan with a phone)
  const link = p.upi?.id && charge != null ? upiLink({ upiId: p.upi.id, upiName: p.shopName, amount: charge, note: deliveryPaymentRef(p.billNo) }) : null;
  useEffect(() => {
    let cancelled = false;
    if (!link) return setQr(null);
    import("qrcode").then((m) => (m.default ?? m).toDataURL(link, { margin: 1, width: 416 })).then((url) => !cancelled && setQr(url)).catch(() => !cancelled && setQr(null));
    return () => {
      cancelled = true;
    };
  }, [link]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (!address.trim()) return setError("Please enter your full address");
    if (p.chargeType === "per_km" && !(distance > 0)) return setError("Please enter the approximate distance in km");
    setBusy(true);
    try {
      const res = await fetch(`/api/track/${p.token}/delivery`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ address, paymentMethod: method, ...(p.chargeType === "per_km" ? { distanceKm: distance } : {}) }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        setError(data?.error || "Something went wrong. Please try again.");
        return;
      }
      router.refresh(); // the page now shows "Your delivery request has been sent!"
    } catch {
      setError("Could not reach the server. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <section className="rounded-2xl border-2 border-indigo-500 bg-gradient-to-br from-indigo-600 to-violet-600 p-5 text-center text-white shadow-lg" aria-label="Home delivery">
        <p className="text-2xl font-extrabold">🛵 Want it delivered to your door?</p>
        <p className="mt-1 text-sm text-indigo-100">Delivery available for this order</p>
        <button type="button" onClick={() => setOpen(true)} className="mt-4 inline-flex min-h-[52px] w-full items-center justify-center rounded-xl bg-white px-4 text-lg font-bold text-indigo-700 shadow hover:bg-indigo-50">
          Request Home Delivery →
        </button>
      </section>
    );
  }

  const chargeText = charge != null ? formatMoney(charge) : "—";
  const wa = p.shopWhatsapp ? `https://wa.me/${p.shopWhatsapp}` : null;
  return (
    <section className="card border-2 border-indigo-200 p-4" aria-label="Home delivery request">
      <h2 className="mb-3 text-lg font-bold text-indigo-800">🛵 Request Home Delivery</h2>
      <form onSubmit={submit} className="space-y-4">
        {p.note && <p className="whitespace-pre-line rounded-lg bg-gray-50 p-3 text-xs text-gray-600">{p.note}</p>}
        <div>
          <label className="label" htmlFor="dr-addr">Full address</label>
          <textarea id="dr-addr" className="input" rows={3} value={address} onChange={(e) => setAddress(e.target.value)} maxLength={500} autoComplete="street-address" placeholder="House no., street, area, landmark, pincode" />
        </div>
        {p.chargeType === "per_km" && (
          <div>
            <label className="label" htmlFor="dr-km">Approximate distance from the shop (km)</label>
            <input id="dr-km" className="input" type="number" inputMode="decimal" min="0" step="any" value={km} onChange={(e) => setKm(e.target.value)} placeholder="e.g. 4.5" />
          </div>
        )}
        <div className="flex items-center justify-between gap-3 rounded-lg bg-indigo-50 px-3 py-2 text-sm">
          <span className="text-indigo-900">{p.chargeType === "per_km" ? `Delivery charge (${formatMoney(p.perKm)} per km)` : "Delivery charge"}</span>
          <span className="shrink-0 text-lg font-bold text-indigo-700">{chargeText}</span>
        </div>

        <fieldset>
          <legend className="label">Payment method</legend>
          <div className="space-y-1">
            <label className="flex min-h-[44px] cursor-pointer items-center gap-3 rounded-lg border border-gray-200 px-3 text-sm has-[:checked]:border-indigo-500 has-[:checked]:bg-indigo-50">
              <input type="radio" name="dr-method" className="h-4 w-4 accent-indigo-600" checked={method === "COD"} onChange={() => setMethod("COD")} />
              Cash on Delivery (COD)
            </label>
            {p.upi && (
              <label className="flex min-h-[44px] cursor-pointer items-center gap-3 rounded-lg border border-gray-200 px-3 text-sm has-[:checked]:border-indigo-500 has-[:checked]:bg-indigo-50">
                <input type="radio" name="dr-method" className="h-4 w-4 accent-indigo-600" checked={method === "UPI"} onChange={() => setMethod("UPI")} />
                Pay via UPI now
              </label>
            )}
          </div>
        </fieldset>

        {method === "COD" && charge != null && <p className="rounded-lg bg-green-50 px-3 py-2 text-sm text-green-800">You will pay <b>{formatMoney(charge)}</b> in cash when your order is delivered.</p>}

        {method === "UPI" && p.upi && (
          <div className="rounded-xl border border-gray-200 p-3 text-center">
            {charge == null ? (
              <p className="text-sm text-gray-600">Enter the distance above to see the amount to pay.</p>
            ) : (
              <>
                {/* Who the money goes to, BEFORE the QR / button: the customer checks it is the shop they ordered from */}
                <div className="mb-3 rounded-lg border-2 border-green-600 bg-green-50 px-3 py-2 text-left">
                  <p className="text-base font-extrabold text-green-900">✅ Paying to: {p.shopName}</p>
                  {p.upi.id && <p className="text-base font-extrabold text-green-900">UPI ID: <span className="break-all">{p.upi.id}</span></p>}
                  <p className="mt-0.5 text-xs text-green-800">Check that this is the shop you ordered from before you pay.</p>
                </div>
                {/* the QR asks for exactly the delivery charge; without a UPI ID the shop's own QR image is shown instead */}
                {(link ? qr : p.upi.qrImage) && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={(link ? qr : p.upi.qrImage) ?? ""} alt="UPI QR code" width={208} height={208} className="mx-auto mb-3 h-52 w-52 rounded-lg border border-gray-200 bg-white object-contain" />
                )}
                {link && (
                  <a href={link} className="mb-3 inline-flex min-h-[48px] w-full items-center justify-center rounded-xl bg-green-600 px-4 text-sm font-bold text-white hover:bg-green-700">
                    Open in PhonePe / GPay / Paytm
                  </a>
                )}
                <p className="text-sm font-medium text-gray-800">Scan QR or click to pay {formatMoney(charge)} via UPI</p>
                <p className="mt-1 text-xs text-gray-600">The shop will verify your payment automatically in their UPI app.</p>
                {wa && (
                  <a href={wa} target="_blank" rel="noopener noreferrer" className="mt-2 inline-block text-sm font-semibold text-green-700 underline">
                    💬 Questions? WhatsApp the shop{p.shopWhatsapp ? ` (+${p.shopWhatsapp})` : ""}
                  </a>
                )}
              </>
            )}
          </div>
        )}

        {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        <button type="submit" className="btn-primary min-h-[48px] w-full" disabled={busy || (method === "UPI" && charge == null)}>
          {busy ? "Sending…" : method === "UPI" ? "I have paid, submit request" : "Submit delivery request"}
        </button>
        <button type="button" className="w-full text-center text-sm text-gray-500 underline" onClick={() => setOpen(false)} disabled={busy}>Not now</button>
      </form>
    </section>
  );
}
