"use client";

import { useEffect, useState } from "react";
import { formatMoney } from "@/lib/format";
import { upiLink, upiShown, upiSlots } from "@/lib/upi";
import type { ShopInfo } from "@/lib/types";

/**
 * "Scan to Pay": a QR for each UPI ID (side by side when there are two) with the UPI name and ID under each. With an amount due it is drawn here from the
 * UPI ID with that amount; with none, it is the shop's counter QR from the server. No QR image is stored anywhere.
 * Renders nothing unless "Show UPI on bills" is on and at least one UPI is set up.
 */
export default function CollectPayment({
  shop,
  amountDue,
  qrAmount,
  billNo,
  note,
}: {
  shop: ShopInfo;
  amountDue: number; // shown as "Amount Due" when above 0
  qrAmount?: number; // amount a generated QR asks for (default: the amount due)
  billNo?: string;
  note?: string; // small line under the heading
}) {
  const slots = upiSlots(shop);
  const askFor = qrAmount ?? amountDue;
  const [generated, setGenerated] = useState<Record<number, string>>({});

  // With an amount to pay: a QR for that amount, drawn here in the browser from the UPI ID (kept in memory only, never stored). Without one: the shop's
  // counter QR from the server (<img src="/api/shop/1/qr">, drawn fresh from the UPI ID each time).
  const key = slots.map((s) => `${s.slot}:${s.id}:${s.name ?? ""}`).join("|") + `@${askFor}@${billNo ?? ""}`;
  useEffect(() => {
    let cancelled = false;
    const need = slots;
    if (need.length === 0 || askFor <= 0) {
      setGenerated({});
      return;
    }
    import("qrcode").then(async (QR) => {
      const out: Record<number, string> = {};
      for (const s of need) out[s.slot] = await (QR.default ?? QR).toDataURL(upiLink({ upiId: s.id, upiName: s.name, amount: askFor, billNo }), { margin: 1, width: 288 });
      if (!cancelled) setGenerated(out);
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  if (!upiShown(shop)) return null;

  return (
    <section className="rounded-lg border border-indigo-100 bg-indigo-50/50 p-4 text-center" aria-label="Scan to Pay">
      <h3 className="text-base font-bold text-gray-900">Scan to Pay</h3>
      {note && <p className="text-xs text-gray-500">{note}</p>}
      {amountDue > 0 && <p className="mt-1 text-lg font-bold text-red-600">Amount Due: {formatMoney(amountDue)}</p>}
      <div className="mt-3 flex flex-wrap items-start justify-center gap-6">
        {slots.map((s) => {
          const img = askFor > 0 ? generated[s.slot] ?? null : `/api/shop/1/qr?slot=${s.slot}`;
          return (
            <div key={s.slot} className="flex w-36 flex-col items-center gap-0.5">
              {img && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={img} alt={`UPI QR code${s.name ? ` for ${s.name}` : ""}`} width={120} height={120} className="h-[120px] w-[120px] rounded-md border border-gray-200 bg-white object-contain p-1" />
              )}
              {s.name && <p className="text-sm font-semibold text-gray-900">{s.name}</p>}
              <p className="break-all text-xs text-gray-600">{askFor > 0 ? `Pay to: ${s.id}` : s.id}</p>
              {askFor > 0 && (
                <a href={upiLink({ upiId: s.id, upiName: s.name, amount: askFor, billNo })} className="no-print text-xs font-medium text-indigo-600 underline">
                  Pay on your phone
                </a>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
