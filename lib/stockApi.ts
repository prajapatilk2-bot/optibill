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
