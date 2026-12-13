"use client";

import useSWR from "swr";
import { formatMoney } from "@/lib/format";

interface StoreOffer {
  id: number;
  name: string;
  type: "OFFER" | "COUPON" | "MEMBERSHIP";
  description: string | null;
  discountType: "PERCENT" | "AMOUNT";
  discountValue: number;
  code: string | null;
}

const TYPE_ICONS: Record<string, string> = { OFFER: "🏷️", COUPON: "🎟️", MEMBERSHIP: "⭐" };

function discountLabel(o: StoreOffer) {
  return o.discountType === "PERCENT" ? `${o.discountValue}% off` : `${formatMoney(o.discountValue)} off`;
}

interface Props {
  /** Called when staff picks an offer: provides the discount type and value to apply to the bill */
  onApply: (offer: { name: string; discountType: "PERCENT" | "AMOUNT"; discountValue: number }) => void;
  /** Currently applied offer name (for highlight) */
  appliedName?: string;
}

export default function ActiveOffersPanel({ onApply, appliedName }: Props) {
  const { data: offers } = useSWR<StoreOffer[]>("/api/offers?active=1");

  if (!offers) return null;
  if (offers.length === 0) {
    return (
      <p className="rounded-xl border border-dashed border-gray-200 px-3 py-2 text-xs text-gray-400">
        🏷️ No active offers right now. Owners and managers can create and switch them on in the Offers section.
      </p>
    );
  }

  return (
    <div className="rounded-xl border border-indigo-100 bg-indigo-50/60 p-3">
      <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-indigo-700">🏷️ Active Offers — click to apply</p>
      <div className="flex flex-wrap gap-2">
        {offers.map((o) => {
          const isApplied = appliedName === o.name;
          return (
            <button
              key={o.id}
              type="button"
              onClick={() => onApply({ name: o.name, discountType: o.discountType, discountValue: o.discountValue })}
              className={`flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm font-medium transition ${
                isApplied
                  ? "border-indigo-600 bg-indigo-600 text-white"
                  : "border-indigo-200 bg-white text-indigo-800 hover:border-indigo-400 hover:bg-indigo-50"
              }`}
              title={o.description ?? ""}
            >
              <span>{TYPE_ICONS[o.type]}</span>
              <span>{o.name}</span>
              <span className={`text-xs ${isApplied ? "text-indigo-200" : "text-indigo-500"}`}>{discountLabel(o)}</span>
              {o.code && <span className={`ml-0.5 font-mono text-xs ${isApplied ? "text-indigo-200" : "text-gray-400"}`}>{o.code}</span>}
            </button>
          );
        })}
      </div>
      {appliedName && (
        <p className="mt-2 text-xs text-indigo-600">
          ✓ <b>{appliedName}</b> applied — discount filled in below.
        </p>
      )}
    </div>
  );
}
