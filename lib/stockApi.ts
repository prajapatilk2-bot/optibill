import { HttpError } from "@/lib/http";

const MAX_STOCK = 1_000_000;

/** Relations returned with every stock line. */
export const stockInclude = {
  category: { select: { name: true } },
  subCategory: { select: { name: true } },
};

export function wholeNumber(v: unknown, label: string, fallback: number): number {
  if (v === undefined || v === null || v === "") return fallback;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 0 || n > MAX_STOCK) throw new HttpError(400, `${label} must be a whole number, 0 or more`);
  return n;
}
