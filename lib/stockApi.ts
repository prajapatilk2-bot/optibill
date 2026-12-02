import { HttpError } from "@/lib/http";

const MAX_STOCK = 1_000_000;

/** Relations returned with every stock line. */
export const stockInclude = {
  category: { select: { name: true } },
  subCategory: { select: { name: true } },
  variant: { select: { name: true } },
  adjustments: { select: { createdAt: true }, orderBy: { createdAt: "desc" as const }, take: 1 }, // the latest manual correction ("Last Updated")
};

/** Cost price per unit (without GST): 0 or more, 2 decimals. Empty = not given. */
export function costNumber(v: unknown, fallback: number): number {
  if (v === undefined || v === null || v === "") return fallback;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || n > 100_000_000) throw new HttpError(400, "Cost price must be a number, 0 or more");
  return Math.round(n * 100) / 100;
}

/** Selling price per unit: empty = none set (null), else 0 or more, 2 decimals. */
export function priceOrNull(v: unknown): number | null {
  if (v === undefined || v === null || v === "") return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || n > 100_000_000) throw new HttpError(400, "Selling price must be a number, 0 or more");
  return Math.round(n * 100) / 100;
}

export function wholeNumber(v: unknown, label: string, fallback: number): number {
  if (v === undefined || v === null || v === "") return fallback;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 0 || n > MAX_STOCK) throw new HttpError(400, `${label} must be a whole number, 0 or more`);
  return n;
}

/**
 * The cost fields of a stock form: { costPrice, costPriceIncludesGst, costGstRate }. The price is kept as entered; when it includes GST
 * the GST % to take out is required (the effective, GST-exclusive cost is worked out from the two wherever it is used).
 */
export function costFields(body: Record<string, unknown>, fallback: { costPrice: number; costPriceIncludesGst: boolean; costGstRate: number | null }) {
  const costPrice = "costPrice" in body ? costNumber(body.costPrice, 0) : fallback.costPrice;
  const includes = "costPriceIncludesGst" in body ? body.costPriceIncludesGst === true : fallback.costPriceIncludesGst;
  let rate: number | null = null;
  if (includes) {
    const raw = "costGstRate" in body ? body.costGstRate : fallback.costGstRate;
    rate = raw === null || raw === undefined || raw === "" ? null : Number(raw);
    if (rate === null || !Number.isFinite(rate) || rate <= 0 || rate > 100) throw new HttpError(400, "Choose the GST % that is included in the cost price");
    rate = Math.round(rate * 100) / 100;
  }
  return { costPrice, costPriceIncludesGst: includes, costGstRate: rate };
}
