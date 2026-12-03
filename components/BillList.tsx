"use client";

import SameNumberTag from "@/components/SameNumberTag";
import Link from "next/link";
import { formatDate, formatMoney, formatTime } from "@/lib/format";
import type { Bill } from "@/lib/types";
import { ModeBadge, PaymentStatusBadge } from "@/components/ui";
import { modesLabel, readPayments } from "@/lib/payments";
import OrderStatusSelect from "@/components/OrderStatusSelect";
import { QuotationStatusBadge, QuotationTag, WalkinTag, isQuotation } from "@/components/QuotationBadge";
import { HeaderCheck, RowCheck, type BulkState } from "@/components/Bulk";

/** Total on top, then (smaller) what was paid in green and what is still due in red. */
function AmountCell({ bill, align = "right" }: { bill: Bill; align?: "left" | "right" }) {
  if (isQuotation(bill)) {
    return (
      <div className={`whitespace-nowrap leading-tight ${align === "right" ? "text-right" : ""}`}>
        <p className="font-semibold text-gray-900">{formatMoney(bill.total)}</p>
        <p className="text-xs text-gray-500">estimate</p>
      </div>
    );
  }
  return (
    <div className={`whitespace-nowrap leading-tight ${align === "right" ? "text-right" : ""}`}>
      <p className="font-semibold text-gray-900">{formatMoney(bill.total)}</p>
      <p className="text-xs font-medium text-green-700">Paid: {formatMoney(bill.amountPaid)}</p>
      {bill.amountDue > 0 && <p className="text-xs font-semibold text-red-600">Due: {formatMoney(bill.amountDue)}</p>}
    </div>
  );
}

/** Shared bill list: cards on mobile, table on desktop. `onStatusChange` fires after an order status is saved. */
export default function BillList({ bills, onStatusChange, bulk }: { bills: Bill[]; onStatusChange?: () => void; bulk?: BulkState }) {
  return (
    <>
      <ul className="space-y-2 md:hidden">
        {bills.map((b) => (
          <li key={b.id} className="card group p-4">
            {bulk && (
              <div className="mb-2"><RowCheck bulk={bulk} id={b.id} label={`bill ${b.billNo}`} /></div>
            )}
            <Link href={`/billing/${b.id}`} className="block">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-semibold text-indigo-700">{b.billNo} {isQuotation(b) && <QuotationTag />}{b.isWalkin && <WalkinTag />}</p>
                  <p className="truncate text-sm text-gray-700">{b.customerName || "Walk-in"}{b.sameNumber && <SameNumberTag />}</p>
                  <p className="text-xs text-gray-500">
                    {formatDate(b.date)} · {formatTime(b.date)}
                    
                  </p>
                </div>
                <div className="text-right">
                  <AmountCell bill={b} />
                  <div className="mt-1">{isQuotation(b) ? <QuotationStatusBadge bill={b} /> : <PaymentStatusBadge status={b.paymentStatus} />}</div>
                </div>
              </div>
            </Link>
            {/* outside the link, so using the dropdown never opens the bill */}
            <div className="mt-2 flex items-center justify-between gap-2 border-t border-gray-100 pt-2">
              {isQuotation(b) ? <span className="text-xs text-gray-500">Quotation</span> : <OrderStatusSelect billId={b.id} status={b.orderStatus} deliveryRequested={b.deliveryRequested} onChanged={onStatusChange} />}
              <Link href={`/billing/${b.id}`} className="text-sm font-medium text-indigo-600">
                View
              </Link>
            </div>
          </li>
        ))}
      </ul>

      <div className="card hidden overflow-x-auto md:block">
        <table className="w-full">
          <thead className="border-b border-gray-200 bg-gray-50">
            <tr>
              {bulk && <th className="th w-10"><HeaderCheck bulk={bulk} ids={bills.map((b) => b.id)} /></th>}
              <th className="th">Bill No</th>
              <th className="th">Date</th>
              <th className="th">Customer</th>
              <th className="th text-right">Amount</th>
              <th className="th">Mode</th>
              <th className="th">Payment</th>
              <th className="th">Order status</th>
              <th className="th" />
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {bills.map((b) => (
              <tr key={b.id} className={`group hover:bg-gray-50 ${bulk?.has(b.id) ? "bg-indigo-50/50" : ""}`}>
                {bulk && <td className="td w-10"><RowCheck bulk={bulk} id={b.id} label={`bill ${b.billNo}`} /></td>}
                <td className="td font-medium text-gray-900">{b.billNo}{isQuotation(b) && <span className="ml-1.5"><QuotationTag /></span>}{b.isWalkin && <span className="ml-1.5"><WalkinTag /></span>}</td>
                <td className="td">
                  {formatDate(b.date)} {formatTime(b.date)}
                </td>
                <td className="td">
                  {b.customerName || <span className="text-gray-400">Walk-in</span>}
                  {b.customerMobile && <span className="ml-1 text-xs text-gray-500">{b.customerMobile}</span>}
                  {b.sameNumber && <SameNumberTag />}
                </td>
                <td className="td">
                  <AmountCell bill={b} />
                </td>
                <td className="td">
                  {isQuotation(b) ? <span className="text-gray-400">—</span> : b.primaryPaymentMode ? <ModeBadge mode={b.primaryPaymentMode} /> : <span className="text-gray-400">—</span>}
                  {readPayments(b.payments).length > 1 && (
                    <span className="ml-1 text-xs text-gray-500">{modesLabel(readPayments(b.payments)).replace(/^[A-Za-z]+/, "")}</span>
                  )}
                </td>
                <td className="td">{isQuotation(b) ? <QuotationStatusBadge bill={b} /> : <PaymentStatusBadge status={b.paymentStatus} />}</td>
                <td className="td">
                  {isQuotation(b) ? <span className="text-gray-400">—</span> : <OrderStatusSelect billId={b.id} status={b.orderStatus} deliveryRequested={b.deliveryRequested} onChanged={onStatusChange} />}
                </td>
                <td className="td text-right">
                  <Link href={`/billing/${b.id}`} className="font-medium text-indigo-600 hover:underline">
                    View
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
