"use client";

import { useEffect, useState } from "react";
import { formatMoney } from "@/lib/format";
import { upiLink, upiShown, upiSlots } from "@/lib/upi";
import type { ShopInfo } from "@/lib/types";

/**
 * "Scan to Pay": the shop's uploaded QR image(s) (side by side when there are two) with the UPI name and ID under each.
 * A UPI ID without an uploaded image gets a generated QR with the amount filled in (when there is an amount) and "Pay to: <id>".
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

  // Slots without an uploaded image: make a QR for the amount (free: it just encodes a upi:// link)
  const key = slots.map((s) => (!s.qr && s.id ? `${s.slot}:${s.id}:${s.name ?? ""}` : "")).join("|") + `@${askFor}@${billNo ?? ""}`;
  useEffect(() => {
    let cancelled = false;
    const need = slots.filter((s) => !s.qr && s.id);
    if (need.length === 0 || askFor <= 0) {
      setGenerated({});
      return;
    }
    import("qrcode").then(async (QR) => {
      const out: Record<number, string> = {};
      for (const s of need) out[s.slot] = await (QR.default ?? QR).toDataURL(upiLink({ upiId: s.id!, upiName: s.name, amount: askFor, billNo }), { margin: 1, width: 288 });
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
          const img = s.qr ?? generated[s.slot] ?? null;
          return (
            <div key={s.slot} className="flex w-36 flex-col items-center gap-0.5">
              {img && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={img} alt={`UPI QR code${s.name ? ` for ${s.name}` : ""}`} width={120} height={120} className="h-[120px] w-[120px] rounded-md border border-gray-200 bg-white object-contain p-1" />
              )}
              {s.name && <p className="text-sm font-semibold text-gray-900">{s.name}</p>}
              {s.id && <p className="break-all text-xs text-gray-600">{s.qr ? s.id : `Pay to: ${s.id}`}</p>}
              {!s.qr && s.id && askFor > 0 && (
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
