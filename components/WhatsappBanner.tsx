"use client";

import Link from "next/link";
import { useWhatsappStatus } from "@/lib/useWhatsappStatus";

/** Top of the dashboard, only while WhatsApp is disconnected: bills are not being sent, so it has to be impossible to miss. */
export default function WhatsappBanner() {
  const { disconnected } = useWhatsappStatus();
  if (!disconnected) return null;
  return (
    <div role="alert" className="no-print mb-4 flex flex-col gap-3 rounded-xl border-2 border-red-700 bg-red-600 px-4 py-4 text-white shadow-lg sm:flex-row sm:items-center sm:justify-between sm:px-5">
      <p className="text-base font-bold sm:text-lg">
        <span aria-hidden="true">⚠️ </span>WhatsApp Disconnected — Bills will NOT be sent automatically
      </p>
      <Link href="/settings?tab=whatsapp" className="inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-lg bg-white px-4 text-sm font-bold text-red-700 hover:bg-red-50">
        Go to WhatsApp Settings →
      </Link>
    </div>
  );
}
