"use client";

import { useState } from "react";
import { formatMoney } from "@/lib/format";
import type { QrOption } from "@/lib/upi";
import { Modal } from "@/components/ui";

/**
 * "Scan to Pay (UPI)": the shop's counter QR (drawn by the server from its UPI ID, no amount in it: the customer types the amount) big enough to scan
 * from a phone screen, with a switch to the second UPI's QR.
 * Display only: it never blocks saving the bill and does not confirm any payment.
 */
export default function UpiQrModal({ options, amount, onClose }: { options: QrOption[]; amount: number; onClose: () => void }) {
  const [index, setIndex] = useState(0); // 0 = primary, 1 = backup
  const current = options[index] ?? options[0];
  if (!current) return null;
  const hasBackup = options.length > 1;

  return (
    <Modal title="Scan to Pay (UPI)" onClose={onClose}>
      <div className="text-center">
        {amount > 0 && <p className="mb-2 text-3xl font-extrabold tabular-nums text-gray-900" aria-label="Amount to pay">{formatMoney(amount)}</p>}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={current.src} alt={`UPI QR: ${current.label}`} width={220} height={220} className="mx-auto h-[220px] w-[220px] rounded-xl border border-gray-200 bg-white object-contain p-1" />
        <p className="mt-2 text-sm font-medium text-gray-700">{current.label}</p>
        {hasBackup && (
          <button type="button" className="mt-3 text-sm font-medium text-indigo-600 underline" onClick={() => setIndex((i) => (i === 0 ? 1 : 0))}>
            {index === 0 ? "⚠️ Problem with this QR? Switch" : "Switch back to main QR"}
          </button>
        )}
        <button type="button" className="btn-primary mt-4 w-full" onClick={onClose}>Done</button>
      </div>
    </Modal>
  );
}
