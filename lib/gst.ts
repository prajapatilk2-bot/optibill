// GST maths shared by the server and the screens.
//
// Prices are GST-INCLUSIVE: the shopkeeper types a price that already contains the tax, and the tax is extracted:
//   gst = amount x rate / (100 + rate)        taxable = amount - gst        (the total never changes)
// e.g. ₹1,180 at 18%  ->  taxable ₹1,000, GST ₹180 (CGST ₹90 + SGST ₹90), total still ₹1,180.

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export interface GstSlab {
  name: string;
  rate: number; // percent
}

export const DEFAULT_GST_SLABS: GstSlab[] = [
  { name: "GST 5%", rate: 5 },
  { name: "GST 12%", rate: 12 },
  { name: "GST 18%", rate: 18 },
];

/** Defensive read of the stored slabs JSON, lowest rate first. */
export function readSlabs(json: unknown): GstSlab[] {
  if (!Array.isArray(json)) return DEFAULT_GST_SLABS;
  const out: GstSlab[] = [];
  for (const r of json) {
    const s = r as Partial<GstSlab> | null;
    const rate = Number(s?.rate);
    if (!s || typeof s.name !== "string" || !s.name.trim() || !Number.isFinite(rate) || rate <= 0 || rate > 100) continue;
    out.push({ name: s.name.trim(), rate: round2(rate) });
  }
  return out.sort((a, b) => a.rate - b.rate);
}

/** "9" for 18, "2.5" for 5 — half of the rate, for the CGST / SGST labels */
export const halfRate = (rate: number) => round2(rate / 2);

export interface GstRateRow {
  rate: number;
  inclusive: number; // what the customer pays for items at this rate
  taxable: number; // inclusive - gst
  gst: number;
  cgst: number;
  sgst: number;
}

interface GstLine {
  total: number; // the line's amount after its item discount
  gstRate?: number | null;
}

export const billHasGst = (items: { gstRate?: number | null }[] | undefined) => !!items?.some((it) => (it.gstRate ?? 0) > 0);

/**
 * GST breakdown of a bill: one row per rate used, plus totals.
 * A bill-level discount is spread over the lines in proportion, so the tax is always taken from what the
 * customer actually pays. `nonGst` is the part of the total on items with no GST (so taxable + gst + nonGst = total).
 */
export function gstBreakdown(items: GstLine[], grandTotal: number) {
  const itemsTotal = items.reduce((s, it) => s + it.total, 0);
  const factor = itemsTotal > 0 ? grandTotal / itemsTotal : 0;

  const raw = new Map<number, number>();
  let nonGstRaw = 0;
  for (const it of items) {
    const rate = it.gstRate ?? 0;
    const amount = it.total * factor;
    if (rate > 0) raw.set(rate, (raw.get(rate) ?? 0) + amount);
    else nonGstRaw += amount;
  }

  const nonGst = round2(nonGstRaw);
  const rates = [...raw.keys()].sort((a, b) => a - b);
  const inclusive = new Map(rates.map((r) => [r, round2(raw.get(r)!)]));
  // put any rounding paise on the biggest group so everything adds up to the total exactly
  if (rates.length > 0) {
    const residual = round2(grandTotal - nonGst - [...inclusive.values()].reduce((s, v) => s + v, 0));
    if (residual !== 0) {
      const biggest = rates.reduce((a, b) => (raw.get(b)! > raw.get(a)! ? b : a));
      inclusive.set(biggest, round2(inclusive.get(biggest)! + residual));
    }
  }

  const rows: GstRateRow[] = rates
    .map((rate) => {
      const incl = inclusive.get(rate)!;
      const gst = round2((incl * rate) / (100 + rate));
      const cgst = round2(gst / 2);
      return { rate, inclusive: incl, taxable: round2(incl - gst), gst, cgst, sgst: round2(gst - cgst) };
    })
    .filter((r) => r.inclusive > 0);

  const sum = (f: (r: GstRateRow) => number) => round2(rows.reduce((s, r) => s + f(r), 0));
  return {
    rows,
    hasGst: rows.length > 0,
    taxable: sum((r) => r.taxable),
    totalGst: sum((r) => r.gst),
    cgst: sum((r) => r.cgst),
    sgst: sum((r) => r.sgst),
    nonGst,
  };
}
