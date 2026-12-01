"use client";

import { useState } from "react";
import { useToast } from "@/components/Toast";

const ITEMS = [
  { key: "bills", label: "Export Bills", icon: "🧾", hint: "Bill No, date, customer, items, total, GST, paid, balance, status" },
  { key: "customers", label: "Export Customers", icon: "👤", hint: "Name, phone, address, total bills and amount, last visit" },
  { key: "products", label: "Export Products/Inventory", icon: "📦", hint: "Stock lines with category, subcategory, stock and low-stock level" },
  { key: "suppliers", label: "Export Suppliers", icon: "🚚", hint: "Name, phone, GSTIN, city, total purchases" },
] as const;

/** Triggers a browser download of a file the server just generated. */
function saveBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

function Spin() {
  return <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" aria-hidden="true" />;
}

/** Settings → Export Data (Super Admin): CSV files (and one ZIP of all of them), generated from the live database on each click. */
export default function ExportPanel() {
  const toast = useToast();
  const [busy, setBusy] = useState<string>("");

  async function download(key: string) {
    if (busy) return;
    setBusy(key);
    try {
      const res = await fetch(`/api/export/${key}`, { cache: "no-store" });
      if (!res.ok) {
        let msg = "Export failed";
        try {
          msg = (await res.json()).error || msg;
        } catch {}
        throw new Error(msg);
      }
      const name = /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") ?? "")?.[1] ?? `${key}.${key === "all" ? "zip" : "csv"}`;
      saveBlob(await res.blob(), name);
      toast.success(`Downloaded ${name}`);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy("");
    }
  }

  return (
    <div className="card space-y-4 p-4 sm:p-5">
      <div>
        <h2 className="font-semibold text-gray-900">Export Data</h2>
        <p className="text-xs text-gray-500">Download your records as CSV files (open in Excel or Google Sheets). Each file is created fresh from the database when you click.</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {ITEMS.map((i) => (
          <button key={i.key} type="button" className="btn-secondary h-auto items-start justify-start gap-3 px-4 py-3 text-left" disabled={!!busy} onClick={() => download(i.key)} aria-busy={busy === i.key}>
            <span className="text-2xl" aria-hidden="true">{busy === i.key ? <Spin /> : i.icon}</span>
            <span className="min-w-0">
              <span className="block font-medium text-gray-900">{busy === i.key ? "Preparing…" : i.label}</span>
              <span className="block whitespace-normal text-xs font-normal text-gray-500">{i.hint}</span>
            </span>
          </button>
        ))}
      </div>
      <button type="button" className="btn-primary w-full sm:w-auto" disabled={!!busy} onClick={() => download("all")} aria-busy={busy === "all"}>
        {busy === "all" ? <><Spin /> Preparing ZIP…</> : "⬇️ Export All (ZIP)"}
      </button>
      <p className="text-xs text-gray-500">The inventory file has an empty <b>Price</b> column: the app keeps no product price (prices are typed on each bill).</p>
    </div>
  );
}
