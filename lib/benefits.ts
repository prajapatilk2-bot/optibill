// Membership / offer benefits: the rules and the maths. Pure functions, used by the bill form (live preview) AND by the server
// (which is the one that decides what is really discounted), so both always give the same rupees.

import { dayStart, toDateStr } from "@/lib/dates";

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export type BenefitScope = "ALL" | "CATEGORY" | "SUBCATEGORY" | "PRODUCT";
export type BenefitDiscountType = "PERCENT" | "AMOUNT";

/** "20% off all frames", "₹500 off the whole bill"… */
export interface DiscountBenefit {
  kind: "DISCOUNT";
  scope: BenefitScope;
  targetId: number | null; // the category / sub-category / stock line (null for ALL)
  targetName: string | null; // snapshot of its name, for display
  discountType: BenefitDiscountType;
  discountValue: number;
}

/** A product given free (price 0) or at a special price when the benefits are used. */
export interface GiftBenefit {
  kind: "GIFT";
  stockItemId: number;
  name: string;
  quantity: number;
  price: number; // per unit; 0 = free
}

export type Benefit = DiscountBenefit | GiftBenefit;

export const SCOPES: BenefitScope[] = ["ALL", "CATEGORY", "SUBCATEGORY", "PRODUCT"];
export const SCOPE_LABELS: Record<BenefitScope, string> = { ALL: "Whole bill", CATEGORY: "Category", SUBCATEGORY: "Sub-category", PRODUCT: "Product" };

/** A bill line as far as discounts are concerned. `base` = what is left of the line after any discount typed on the line itself. */
export interface BenefitLine {
  categoryId: number | null;
  subCategoryId: number | null;
  stockItemId: number | null;
  base: number;
}

const matches = (b: DiscountBenefit, l: BenefitLine) =>
  b.scope === "ALL" ||
  (b.scope === "CATEGORY" && b.targetId != null && l.categoryId === b.targetId) ||
  (b.scope === "SUBCATEGORY" && b.targetId != null && l.subCategoryId === b.targetId) ||
  (b.scope === "PRODUCT" && b.targetId != null && l.stockItemId === b.targetId);

/**
 * The extra discount (rupees) each line gets from a list of discount rules.
 *  - A PERCENT rule takes that % off every line it matches.
 *  - An AMOUNT rule is a flat sum off ALL the lines it matches together (never more than they cost), shared out in proportion.
 *  - Rules never stack: every line takes the single best rule that applies to it.
 * Never more than the line's `base`, never negative.
 */
export function benefitDiscounts(lines: BenefitLine[], rules: DiscountBenefit[]): number[] {
  const best = lines.map(() => 0);
  for (const rule of rules) {
    const value = Number(rule.discountValue);
    if (!Number.isFinite(value) || value <= 0) continue;
    const idx = lines.map((l, i) => (l.base > 0 && matches(rule, l) ? i : -1)).filter((i) => i >= 0);
    if (idx.length === 0) continue;
    const share = new Map<number, number>();
    if (rule.discountType === "PERCENT") {
      const pct = Math.min(100, value);
      for (const i of idx) share.set(i, round2((lines[i].base * pct) / 100));
    } else {
      const sumBase = idx.reduce((s, i) => s + lines[i].base, 0);
      const total = Math.min(round2(value), round2(sumBase));
      let given = 0;
      idx.forEach((i, n) => {
        const part = n === idx.length - 1 ? round2(total - given) : round2((total * lines[i].base) / sumBase); // the last line takes the rounding paise
        share.set(i, part);
        given = round2(given + part);
      });
    }
    for (const i of idx) best[i] = Math.max(best[i], share.get(i) ?? 0);
  }
  return best.map((v, i) => round2(Math.max(0, Math.min(v, lines[i].base))));
}

export const discountRules = (b: Benefit[]): DiscountBenefit[] => b.filter((x): x is DiscountBenefit => x.kind === "DISCOUNT");
export const giftBenefits = (b: Benefit[]): GiftBenefit[] => b.filter((x): x is GiftBenefit => x.kind === "GIFT");

/** Reads benefits stored as JSON (database or request). Anything malformed is dropped, never trusted. */
export function parseBenefits(raw: unknown): Benefit[] {
  if (!Array.isArray(raw)) return [];
  const out: Benefit[] = [];
  for (const x of raw.slice(0, 30)) {
    if (!x || typeof x !== "object") continue;
    const r = x as Record<string, unknown>;
    if (r.kind === "DISCOUNT") {
      const scope = SCOPES.includes(r.scope as BenefitScope) ? (r.scope as BenefitScope) : null;
      const type = r.discountType === "AMOUNT" ? "AMOUNT" : r.discountType === "PERCENT" ? "PERCENT" : null;
      const value = Number(r.discountValue);
      const targetId = r.targetId == null || r.targetId === "" ? null : Number(r.targetId);
      if (!scope || !type || !Number.isFinite(value) || value <= 0) continue;
      if (type === "PERCENT" && value > 100) continue;
      if (scope !== "ALL" && (targetId == null || !Number.isInteger(targetId) || targetId < 1)) continue;
      out.push({ kind: "DISCOUNT", scope, targetId: scope === "ALL" ? null : targetId, targetName: typeof r.targetName === "string" ? r.targetName.slice(0, 120) : null, discountType: type, discountValue: round2(value) });
    } else if (r.kind === "GIFT") {
      const stockItemId = Number(r.stockItemId);
      const quantity = Number(r.quantity);
      const price = Number(r.price);
      if (!Number.isInteger(stockItemId) || stockItemId < 1 || !Number.isInteger(quantity) || quantity < 1 || quantity > 100) continue;
      if (!Number.isFinite(price) || price < 0 || price > 10_000_000) continue;
      out.push({ kind: "GIFT", stockItemId, name: typeof r.name === "string" ? r.name.slice(0, 120) : "Gift", quantity, price: round2(price) });
    }
  }
  return out;
}

/** One line of text for a benefit, e.g. "20% off Frames" / "₹500 off the whole bill" / "Free: Lens cleaner × 1". */
export function describeBenefit(b: Benefit, money: (n: number) => string = (n) => `₹${n}`): string {
  if (b.kind === "GIFT") return `${b.price === 0 ? "Free" : `${money(b.price)} each`}: ${b.name}${b.quantity > 1 ? ` × ${b.quantity}` : ""}`;
  const what = b.discountType === "PERCENT" ? `${b.discountValue}% off` : `${money(b.discountValue)} off`;
  const on = b.scope === "ALL" ? "the whole bill" : b.targetName || SCOPE_LABELS[b.scope].toLowerCase();
  return `${what} ${on}`;
}

// ---------------------------------------------------------------- membership duration
export type DurationUnit = "DAYS" | "MONTHS" | "YEARS";
export const DURATION_UNITS: DurationUnit[] = ["DAYS", "MONTHS", "YEARS"];

/**
 * The last moment of a membership that starts at `from`, in the SHOP's timezone (servers run in UTC): "6 months from 1 Jan"
 * is valid through the whole of 30 Jun. Month ends are respected (31 Aug + 6 months ends 27 Feb, not in March).
 */
export function membershipEnd(from: Date, value: number, unit: DurationUnit): Date {
  const [y, m, d] = toDateStr(from).split("-").map(Number); // the shop's calendar day of the sale
  let ty = y, tm = m - 1, td = d; // the day the membership runs OUT (first day it no longer works)
  if (unit === "DAYS") td = d + value;
  else if (unit === "MONTHS") {
    const total = tm + value;
    ty = y + Math.floor(total / 12);
    tm = total % 12;
  } else ty = y + value;
  if (unit !== "DAYS") td = Math.min(d, new Date(Date.UTC(ty, tm + 1, 0)).getUTCDate());
  const out = new Date(Date.UTC(ty, tm, td)); // normalises e.g. day 45 of a month
  const outStr = `${out.getUTCFullYear()}-${String(out.getUTCMonth() + 1).padStart(2, "0")}-${String(out.getUTCDate()).padStart(2, "0")}`;
  return new Date(dayStart(outStr).getTime() - 1); // the instant before that day starts = the end of the last valid day
}

export const durationLabel = (value: number, unit: DurationUnit) => `${value} ${(unit === "DAYS" ? "day" : unit === "MONTHS" ? "month" : "year")}${value === 1 ? "" : "s"}`;

/** The last 10 digits of a mobile number: how a returning customer is matched whatever way the number was typed (+91, spaces, 0…). */
export function mobileKey(mobile: string | null | undefined): string {
  const digits = (mobile ?? "").replace(/\D/g, "");
  return digits.length > 10 ? digits.slice(-10) : digits;
}
