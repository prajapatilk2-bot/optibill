import { QUOTATION_STATUS_STYLES, quotationState } from "@/lib/quotationDates";
import type { Bill } from "@/lib/types";

export const isQuotation = (b: Pick<Bill, "type">) => b.type === "QUOTATION";

/** Blue "QUOTATION" tag */
export function QuotationTag() {
  return <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide text-blue-800">Quotation</span>;
}

/** Amber "WALK-IN" tag: bill taken as walk-in / items ready now */
export function WalkinTag() {
  return <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide text-amber-800">Walk-in</span>;
}

/** OPEN / CONVERTED / EXPIRED (an open one past its validity reads EXPIRED) */
export function QuotationStatusBadge({ bill }: { bill: Pick<Bill, "date" | "createdAt" | "quotationValidDays" | "quotationStatus"> }) {
  const s = quotationState(bill);
  return <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${QUOTATION_STATUS_STYLES[s.status]}`}>{s.status}</span>;
}
