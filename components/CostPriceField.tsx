"use client";

import { useShop } from "@/components/SessionContext";
import { effectiveCost, effectiveCostText } from "@/lib/gstCost";

export interface CostValue {
  price: string; // as typed
  includesGst: boolean;
  gstRate: string; // the GST % included in the price (only used while includesGst)
}

/** A starting value: the price excludes GST (the default). */
export const blankCost = (price = ""): CostValue => ({ price, includesGst: false, gstRate: "" });

/** What a stock line already has -> the form value. */
export const costValueOf = (s: { costPrice?: number; costPriceIncludesGst?: boolean; costGstRate?: number | null }): CostValue => ({
  price: s.costPrice != null ? String(s.costPrice) : "",
  includesGst: s.costPriceIncludesGst === true,
  gstRate: s.costGstRate != null ? String(s.costGstRate) : "",
});

/** The fields the stock API takes (null = the form is wrong: say what). */
export function costPayload(v: CostValue): { costPrice: number; costPriceIncludesGst: boolean; costGstRate: number | null } | string {
  const price = Number(v.price || 0);
  if (!Number.isFinite(price) || price < 0) return "Cost price must be a number, 0 or more";
  if (!v.includesGst) return { costPrice: price, costPriceIncludesGst: false, costGstRate: null };
  const rate = Number(v.gstRate);
  if (!Number.isFinite(rate) || rate <= 0) return "Choose the GST % that is included in the cost price";
  return { costPrice: price, costPriceIncludesGst: true, costGstRate: rate };
}

/**
 * Cost price of a stock line: "Price includes GST" / "Price excludes GST" (default), one amount, the GST % when it includes GST, and the
 * effective cost WITHOUT GST underneath: that is what profit reports use.
 */
export default function CostPriceField({ value, onChange, idPrefix, optional = false }: { value: CostValue; onChange: (v: CostValue) => void; idPrefix: string; optional?: boolean }) {
  const shop = useShop();
  const rates = shop.gstSlabs.map((s) => s.rate).filter((r) => r > 0);
  const pickRate = () => value.gstRate || String(shop.defaultGstRate && shop.defaultGstRate > 0 ? shop.defaultGstRate : rates[0] ?? "");
  const effective = effectiveCost({ costPrice: Number(value.price) || 0, costPriceIncludesGst: value.includesGst, costGstRate: Number(value.gstRate) || null });

  return (
    <div>
      <label className="label" htmlFor={`${idPrefix}-cost`}>Cost Price <span className="font-normal text-gray-500">(per unit{optional ? " — optional" : ""})</span></label>
      <div className="mb-2 flex flex-wrap gap-x-5 gap-y-1" role="radiogroup" aria-label="Does the cost price include GST?">
        <label className="flex cursor-pointer items-center gap-2 text-sm">
          <input type="radio" name={`${idPrefix}-gst`} className="h-4 w-4 accent-indigo-600" checked={!value.includesGst} onChange={() => onChange({ ...value, includesGst: false })} />
          Price excludes GST
        </label>
        <label className="flex cursor-pointer items-center gap-2 text-sm">
          <input type="radio" name={`${idPrefix}-gst`} className="h-4 w-4 accent-indigo-600" checked={value.includesGst} onChange={() => onChange({ ...value, includesGst: true, gstRate: pickRate() })} />
          Price includes GST
        </label>
      </div>
      <div className="flex gap-2">
        <input id={`${idPrefix}-cost`} className="input" type="number" inputMode="decimal" min="0" step="any" placeholder="0" value={value.price} onChange={(e) => onChange({ ...value, price: e.target.value })} />
        {value.includesGst && (
          <select className="input w-28 shrink-0" aria-label="GST % included in the cost price" value={value.gstRate} onChange={(e) => onChange({ ...value, gstRate: e.target.value })}>
            {[...new Set([...rates, ...(value.gstRate && !rates.includes(Number(value.gstRate)) ? [Number(value.gstRate)] : [])])].sort((a, b) => a - b).map((r) => <option key={r} value={r}>{r}% GST</option>)}
            {rates.length === 0 && !value.gstRate && <option value="">GST %…</option>}
          </select>
        )}
      </div>
      <p className="mt-1 text-xs text-gray-500" aria-live="polite">
        Effective cost (without GST): <b className="text-gray-800">{effectiveCostText({ costPrice: Number(value.price) || 0, costPriceIncludesGst: value.includesGst, costGstRate: Number(value.gstRate) || null })}</b>
        {value.includesGst && effective > 0 ? ` = ₹${(Number(value.price) || 0).toFixed(2)} ÷ (1 + ${Number(value.gstRate) || 0}%)` : ""}. Profit reports use this.
      </p>
    </div>
  );
}
