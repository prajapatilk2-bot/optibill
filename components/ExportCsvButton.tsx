"use client";

import { useState } from "react";
import { useToast } from "@/components/Toast";

/** "Export CSV": runs `onExport` (which builds the rows and calls downloadCsv). Shows "Exporting…" while it fetches data. */
export default function ExportCsvButton({ onExport, disabled, title, className = "btn-secondary no-print" }: { onExport: () => void | Promise<void>; disabled?: boolean; title?: string; className?: string }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  async function click() {
    setBusy(true);
    try {
      await onExport();
    } catch (e) {
      toast.error((e as Error).message || "Could not export");
    } finally {
      setBusy(false);
    }
  }
  return (
    <button type="button" className={className} onClick={click} disabled={disabled || busy} title={title}>
      {busy ? "Exporting…" : "⬇️ Export CSV"}
    </button>
  );
}
