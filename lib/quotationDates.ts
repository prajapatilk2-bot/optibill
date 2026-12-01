import { DAY_MS } from "@/lib/subscriptionDates";
import { toDateStr } from "@/lib/dates";

// Quotation validity (pure: safe for the browser and the server).

export const QUOTATION_STATUSES = ["OPEN", "CONVERTED", "EXPIRED"] as const;
export type QuotationStatus = (typeof QUOTATION_STATUSES)[number];
export const DEFAULT_VALID_DAYS = 7;
export const MAX_VALID_DAYS = 365;

export const QUOTATION_STATUS_STYLES: Record<QuotationStatus, string> = {
  OPEN: "bg-blue-100 text-blue-800",
  CONVERTED: "bg-green-100 text-green-800",
  EXPIRED: "bg-red-100 text-red-800",
};

interface Q {
  type?: string;
  date?: string | Date; // created
  createdAt?: string | Date;
  quotationValidDays?: number | null;
  quotationStatus?: string | null;
}

/** The moment a quotation stops being valid: created + validDays x 24 h */
export function quotationExpiry(q: Q): Date | null {
  const created = q.createdAt ?? q.date;
  if (!created || !q.quotationValidDays) return null;
  return new Date(new Date(created).getTime() + q.quotationValidDays * DAY_MS);
}

/**
 * Where a quotation stands right now: its stored status, except that an OPEN one past its validity counts as EXPIRED even
 * before the daily job has written that down. `validUntil` is the last day it can be accepted (shop timezone).
 */
export function quotationState(q: Q, now = new Date()) {
  const expiry = quotationExpiry(q);
  const stored = (QUOTATION_STATUSES as readonly string[]).includes(q.quotationStatus ?? "") ? (q.quotationStatus as QuotationStatus) : "OPEN";
  const expired = stored === "OPEN" && !!expiry && expiry.getTime() < now.getTime();
  const status: QuotationStatus = expired ? "EXPIRED" : stored;
  const overdueBy = expiry && expiry.getTime() < now.getTime() ? Math.max(1, Math.floor((now.getTime() - expiry.getTime()) / DAY_MS)) : 0;
  return {
    status,
    validUntil: expiry ? toDateStr(expiry) : null,
    expired: status === "EXPIRED",
    /** whole days since it expired (0 while still valid) */
    expiredDaysAgo: status === "EXPIRED" ? Math.max(1, overdueBy) : 0,
    canConvert: status === "OPEN",
  };
}
