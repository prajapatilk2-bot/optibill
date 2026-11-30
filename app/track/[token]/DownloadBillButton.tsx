"use client";

import { useState } from "react";
import type { PdfBill } from "@/lib/pdf";
import type { ShopInfo } from "@/lib/types";

/** Public: builds the bill PDF in the customer's browser and downloads it (no login needed). */
export default function DownloadBillButton({ token }: { token: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function download() {
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/track/${token}/bill`);
      if (!res.ok) throw new Error("Could not load the bill");
      const { bill, shop } = (await res.json()) as { bill: PdfBill; shop: ShopInfo };
      const { buildBillPdf } = await import("@/lib/pdf");
      const doc = await buildBillPdf(bill, shop);
      doc.save(`bill-${bill.billNo}.pdf`);
    } catch {
      setError("Sorry, the bill could not be downloaded. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <button type="button" className="btn-primary w-full" onClick={download} disabled={busy}>
        {busy ? "Preparing PDF…" : "⬇️ Download Bill (PDF)"}
      </button>
      {error && <p role="alert" className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
    </div>
  );
}
