"use client";

import Link from "next/link";
import { formatDate, formatMoney, formatTime } from "@/lib/format";
import type { Bill } from "@/lib/types";
import { ModeBadge, PaymentStatusBadge } from "@/components/ui";
import { modesLabel, readPayments } from "@/lib/payments";
import { useUser } from "@/components/SessionContext";
import { canSeeFinance } from "@/lib/roles";
import { STATUS_LABELS, STATUS_STYLES, isOrderStatus } from "@/lib/orderStatus";

function StatusBadge({ status }: { status: string }) {
  const ok = isOrderStatus(status);
  return (
    <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-medium ${ok ? STATUS_STYLES[status] : ""}`}>
      {ok ? STATUS_LABELS[status] : status}
    </span>
  );
}

/** Shared bill list: cards on mobile, table on desktop. */
export default function BillList({ bills }: { bills: Bill[] }) {
  const showBranch = canSeeFinance(useUser().role);
  return (
    <>
      <ul className="space-y-2 md:hidden">
        {bills.map((b) => (
          <li key={b.id}>
            <Link href={`/billing/${b.id}`} className="card block p-4">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-semibold text-indigo-700">{b.billNo}</p>
                  <p className="truncate text-sm text-gray-700">{b.customerName || "Walk-in"}</p>
                  <p className="text-xs text-gray-500">{formatDate(b.date)} · {formatTime(b.date)}{showBranch ? ` · ${b.subStore?.name ?? "Main"}` : ""}</p>
                  <div className="mt-1"><StatusBadge status={b.orderStatus} /></div>
                </div>
                <div className="text-right">
                  <p className="font-semibold">{formatMoney(b.total)}</p>
                  {b.amountDue > 0 && <p className="text-xs font-semibold text-red-600">Due {formatMoney(b.amountDue)}</p>}
                  <div className="mt-0.5"><PaymentStatusBadge status={b.paymentStatus} /></div>
                </div>
              </div>
            </Link>
          </li>
        ))}
      </ul>

      <div className="card hidden overflow-x-auto md:block">
        <table className="w-full">
          <thead className="border-b border-gray-200 bg-gray-50">
            <tr>
              <th className="th">Bill No</th>
              <th className="th">Date</th>
              <th className="th">Customer</th>
              {showBranch && <th className="th">Branch</th>}
              <th className="th text-right">Amount</th>
              <th className="th">Mode</th>
              <th className="th">Payment</th>
              <th className="th">Order</th>
              <th className="th" />
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {bills.map((b) => (
              <tr key={b.id} className="hover:bg-gray-50">
                <td className="td font-medium text-gray-900">{b.billNo}</td>
                <td className="td">{formatDate(b.date)} {formatTime(b.date)}</td>
                <td className="td">
                  {b.customerName || <span className="text-gray-400">Walk-in</span>}
                  {b.customerMobile && <span className="ml-1 text-xs text-gray-500">{b.customerMobile}</span>}
                </td>
                {showBranch && <td className="td">{b.subStore?.name ?? <span className="text-gray-400">Main</span>}</td>}
                <td className="td whitespace-nowrap text-right font-medium">
                  {formatMoney(b.total)}
                  {b.amountDue > 0 && <span className="block text-xs font-semibold text-red-600">Due {formatMoney(b.amountDue)}</span>}
                </td>
                <td className="td">{b.primaryPaymentMode ? <ModeBadge mode={b.primaryPaymentMode} /> : <span className="text-gray-400">—</span>}{readPayments(b.payments).length > 1 && <span className="ml-1 text-xs text-gray-500">{modesLabel(readPayments(b.payments)).replace(/^[A-Za-z]+/, "")}</span>}</td>
                <td className="td"><PaymentStatusBadge status={b.paymentStatus} /></td>
                <td className="td"><StatusBadge status={b.orderStatus} /></td>
                <td className="td text-right">
                  <Link href={`/billing/${b.id}`} className="font-medium text-indigo-600 hover:underline">View</Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
