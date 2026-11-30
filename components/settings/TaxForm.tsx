"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { DEFAULT_GST_SLABS, type GstSlab } from "@/lib/gst";
import { useShop } from "@/components/SessionContext";
import { useToast } from "@/components/Toast";

/** Tax / GST settings. Prices are GST-INCLUSIVE: the tax is taken out of the price, never added on top. */
export default function TaxForm() {
  const shop = useShop();
  const router = useRouter();
  const toast = useToast();
  const [enabled, setEnabled] = useState(shop.gstEnabled);
  const [slabs, setSlabs] = useState<GstSlab[]>(shop.gstSlabs.length > 0 || shop.gstEnabled ? shop.gstSlabs : DEFAULT_GST_SLABS);
  const [defaultRate, setDefaultRate] = useState<string>(shop.defaultGstRate != null ? String(shop.defaultGstRate) : "");
  const [newName, setNewName] = useState("");
  const [newRate, setNewRate] = useState("");
  const [saving, setSaving] = useState(false);

  function addSlab() {
    const name = newName.trim();
    const rate = Number(newRate);
    if (!name) return toast.error("Enter a name for the slab, e.g. GST 28%");
    if (!(rate > 0 && rate <= 100)) return toast.error("The rate must be above 0 and at most 100");
    if (slabs.some((s) => Math.abs(s.rate - rate) < 1e-9)) return toast.error(`There is already a ${rate}% slab`);
    setSlabs((s) => [...s, { name, rate: Math.round(rate * 100) / 100 }].sort((a, b) => a.rate - b.rate));
    setNewName("");
    setNewRate("");
  }

  function deleteSlab(rate: number) {
    setSlabs((s) => s.filter((x) => x.rate !== rate));
    if (Number(defaultRate) === rate) setDefaultRate(""); // the default can't point at a deleted slab
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await api("/api/settings", {
        method: "PUT",
        json: { gstEnabled: enabled, gstSlabs: slabs, defaultGstRate: defaultRate === "" ? null : Number(defaultRate) },
      });
      toast.success("Tax settings saved");
      router.refresh();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={save} className="card space-y-4 p-4 sm:p-5">
      <label className="flex min-h-[44px] cursor-pointer items-center justify-between gap-3">
        <span>
          <span className="block font-medium text-gray-900">Enable GST on bills</span>
          <span className="block text-xs text-gray-500">Adds a GST column to the bill form, a tax breakdown on bills and a &quot;TAX INVOICE&quot; PDF.</span>
        </span>
        <input type="checkbox" role="switch" className="h-6 w-11 shrink-0 cursor-pointer accent-indigo-600" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
      </label>

      <div className="rounded-lg bg-indigo-50 px-3 py-2 text-xs text-indigo-900">
        <b>GST is inclusive.</b> The price you type already contains GST — it is taken out of the price, never added on top. Example: price
        ₹1,180 at 18% → taxable ₹1,000 + GST ₹180 (CGST ₹90 + SGST ₹90); the customer still pays ₹1,180.
      </div>

      {enabled && (
        <>
          <div>
            <p className="label">GST slabs</p>
            <div className="overflow-hidden rounded-lg border border-gray-200">
              <table className="w-full">
                <thead className="bg-gray-50">
                  <tr>
                    <th className="th">Name</th>
                    <th className="th w-28">Rate %</th>
                    <th className="th w-16 text-center">Delete</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {slabs.length === 0 && (
                    <tr>
                      <td colSpan={3} className="td text-center text-gray-500">No slabs yet — add one below.</td>
                    </tr>
                  )}
                  {slabs.map((s) => (
                    <tr key={s.rate}>
                      <td className="td font-medium text-gray-900">{s.name}</td>
                      <td className="td">{s.rate}%</td>
                      <td className="td text-center">
                        <button type="button" className="h-9 w-9 rounded-md text-gray-400 hover:bg-red-50 hover:text-red-600" onClick={() => deleteSlab(s.rate)} aria-label={`Delete ${s.name}`}>
                          ✕
                        </button>
                      </td>
                    </tr>
                  ))}
                  {/* add a slab */}
                  <tr className="bg-gray-50/60">
                    <td className="td">
                      <input className="input-sm" placeholder="Name, e.g. GST 28%" aria-label="New slab name" value={newName} maxLength={40} onChange={(e) => setNewName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), addSlab())} />
                    </td>
                    <td className="td">
                      <input className="input-sm" type="number" inputMode="decimal" min="0" max="100" step="any" placeholder="Rate %" aria-label="New slab rate" value={newRate} onChange={(e) => setNewRate(e.target.value)} onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), addSlab())} />
                    </td>
                    <td className="td text-center">
                      <button type="button" className="btn-primary min-h-0 h-10 px-3 text-sm" onClick={addSlab}>
                        Add
                      </button>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          <div className="max-w-sm">
            <label className="label" htmlFor="gst-default">Default GST rate</label>
            <select id="gst-default" className="input" value={defaultRate} onChange={(e) => setDefaultRate(e.target.value)}>
              <option value="">None (select per item)</option>
              {slabs.map((s) => (
                <option key={s.rate} value={s.rate}>
                  {s.name} ({s.rate}%)
                </option>
              ))}
            </select>
            <p className="mt-1 text-xs text-gray-500">Pre-selected for each item on a new bill. Staff can change it per item.</p>
          </div>
        </>
      )}

      <div className="flex justify-end">
        <button type="submit" className="btn-primary" disabled={saving}>
          {saving ? "Saving…" : "Save tax settings"}
        </button>
      </div>
    </form>
  );
}
