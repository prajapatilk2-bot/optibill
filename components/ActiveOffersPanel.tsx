"use client";

import useSWR from "swr";
import { formatMoney } from "@/lib/format";

/** An offer / coupon as billing sees it (only active ones inside their dates are ever sent). */
export interface PanelOffer {
  id: number;
  name: string;
  type: "OFFER" | "COUPON";
  description: string | null;
  discountType: "PERCENT" | "AMOUNT";
  discountValue: number;
  code: string | null;
  scopeType: "ALL" | "CATEGORY" | "SUBCATEGORY" | "PRODUCT";
  scopeId: number | null;
  scopeName: string | null;
  giftStockItemId: number | null;
  giftName: string | null;
  giftQuantity: number;
  giftPrice: number;
  giftChargeInBill: boolean;
  giftShowPrice: boolean;
}

const TYPE_ICONS: Record<string, string> = { OFFER: "🏷️", COUPON: "🎟️" };

/** "20% off Frames · Free: Lens cleaner" */
export function offerSummary(o: PanelOffer): string {
  const parts: string[] = [];
  if (o.discountValue > 0) parts.push(`${o.discountType === "PERCENT" ? `${o.discountValue}%` : formatMoney(o.discountValue)} off${o.scopeType === "ALL" ? "" : ` ${o.scopeName ?? ""}`}`.trim());
  if (o.giftStockItemId) parts.push(`${o.giftChargeInBill && o.giftPrice > 0 ? `${formatMoney(o.giftPrice)}` : "Free"}: ${o.giftName ?? "gift"}${o.giftQuantity > 1 ? ` × ${o.giftQuantity}` : ""}`);
  return parts.join(" · ");
}

interface Props {
  /** Called when staff picks an offer: the bill form applies its discount (on the whole bill or on the linked products) and adds its gift product */
  onApply: (offer: PanelOffer) => void;
  /** The offer applied last (for the highlight) */
  appliedId?: number;
}

export default function ActiveOffersPanel({ onApply, appliedId }: Props) {
  const { data: offers } = useSWR<PanelOffer[]>("/api/offers?active=1");

  if (!offers) return null;
  if (offers.length === 0) {
    return (
      <p className="rounded-xl border border-dashed border-gray-200 px-3 py-2 text-xs text-gray-400">
        🏷️ No active offers right now. Owners and managers can create and switch them on in the Offers section.
      </p>
    );
  }
  const applied = offers.find((o) => o.id === appliedId);

  return (
    <div className="rounded-xl border border-indigo-100 bg-indigo-50/60 p-3">
      <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-indigo-700">🏷️ Active Offers — click to apply</p>
      <div className="flex flex-wrap gap-2">
        {offers.map((o) => {
          const isApplied = appliedId === o.id;
          return (
            <button
              key={o.id}
              type="button"
              onClick={() => onApply(o)}
              className={`flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm font-medium transition ${
                isApplied
                  ? "border-indigo-600 bg-indigo-600 text-white"
                  : "border-indigo-200 bg-white text-indigo-800 hover:border-indigo-400 hover:bg-indigo-50"
              }`}
              title={o.description ?? ""}
            >
              <span>{TYPE_ICONS[o.type]}</span>
              <span>{o.name}</span>
              <span className={`text-xs ${isApplied ? "text-indigo-200" : "text-indigo-500"}`}>{offerSummary(o)}</span>
              {o.code && <span className={`ml-0.5 font-mono text-xs ${isApplied ? "text-indigo-200" : "text-gray-400"}`}>{o.code}</span>}
            </button>
          );
        })}
      </div>
      {applied && (
        <p className="mt-2 text-xs text-indigo-600">
          ✓ <b>{applied.name}</b> applied — {applied.scopeType === "ALL" ? "discount filled in below" : "discount put on the linked items"}
          {applied.giftStockItemId ? ", gift added to the items" : ""}.
        </p>
      )}
    </div>
  );
}
