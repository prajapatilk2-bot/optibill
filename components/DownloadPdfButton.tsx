"use client";

import { useState } from "react";
import { useToast } from "@/components/Toast";

/** "Download PDF": runs `onDownload` (which builds the report PDF in the browser and saves it). Shows "Preparing PDF…" meanwhile. */
export default function DownloadPdfButton({ onDownload, disabled, label = "Download PDF", className = "btn-secondary no-print" }: { onDownload: () => void | Promise<void>; disabled?: boolean; label?: string; className?: string }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  async function click() {
    setBusy(true);
    try {
      await onDownload();
    } catch (e) {
      toast.error((e as Error).message || "Could not make the PDF");
    } finally {
      setBusy(false);
    }
  }
  return (
    <button type="button" className={className} onClick={click} disabled={disabled || busy}>
      {busy ? "Preparing PDF…" : `📄 ${label}`}
    </button>
  );
}
