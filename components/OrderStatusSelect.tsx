"use client";

import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import { ORDER_STATUSES, STATUS_LABELS, STATUS_STYLES, isOrderStatus, type OrderStatus } from "@/lib/orderStatus";
import { useToast } from "@/components/Toast";

/** Colour-coded order-status dropdown. Saves immediately when changed (no page reload). */
export default function OrderStatusSelect({
  billId,
  status,
  onChanged,
}: {
  billId: number;
  status: string;
  onChanged?: (next: OrderStatus) => void;
}) {
  const toast = useToast();
  const [value, setValue] = useState(status);
  const [busy, setBusy] = useState(false);
  const [tick, setTick] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>();

  useEffect(() => setValue(status), [status]);
  useEffect(() => () => clearTimeout(timer.current), []);

  async function change(e: React.ChangeEvent<HTMLSelectElement>) {
    const next = e.target.value;
    if (!isOrderStatus(next)) return;
    const previous = value;
    setValue(next);
    setBusy(true);
    try {
      await api(`/api/bills/${billId}`, { method: "PATCH", json: { orderStatus: next } });
      setTick(true);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setTick(false), 1800);
      toast.success(`Status: ${STATUS_LABELS[next]}`);
      onChanged?.(next);
    } catch (err) {
      setValue(previous); // save failed: put the old status back
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <span className="inline-flex items-center gap-1.5">
      <select
        aria-label="Order status"
        value={value}
        disabled={busy}
        onChange={change}
        className={`min-h-[40px] max-w-[11.5rem] rounded-lg border-0 py-1 pl-3 pr-7 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-400 disabled:opacity-60 ${
          isOrderStatus(value) ? STATUS_STYLES[value] : "bg-gray-100 text-gray-800"
        }`}
      >
        {ORDER_STATUSES.map((st) => (
          <option key={st} value={st}>
            {STATUS_LABELS[st]}
          </option>
        ))}
      </select>
      <span className={`w-4 text-green-600 transition-opacity ${tick ? "opacity-100" : "opacity-0"}`} aria-hidden>
        ✓
      </span>
    </span>
  );
}
