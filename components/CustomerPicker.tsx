"use client";

import { useEffect, useRef, useState } from "react";
import { api, qs } from "@/lib/api";
import type { Customer } from "@/lib/types";
import GenderSelect from "@/components/GenderSelect";

export interface ManualCustomer {
  name: string;
  mobile: string;
  gender?: string;
}

/**
 * Customer autocomplete. Either pick a saved customer (shown as a badge) or type name/mobile manually.
 * Leaving everything empty = walk-in.
 */
export default function CustomerPicker({
  selected,
  onSelect,
  manual,
  onManualChange,
  manualRequired = false,
  showGender = false,
}: {
  selected: Customer | null;
  onSelect: (c: Customer | null) => void;
  manual: ManualCustomer;
  onManualChange: (m: ManualCustomer) => void;
  manualRequired?: boolean;
  showGender?: boolean; // gender buttons for a customer that will be saved automatically
}) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Customer[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const q = query.trim();
    if (!q) {
      setResults([]);
      return;
    }
    let cancelled = false;
    setLoading(true);
    const t = setTimeout(async () => {
      try {
        const data = await api<Customer[]>(`/api/customers${qs({ search: q, limit: "6" })}`);
        if (!cancelled) setResults(data);
      } catch {
        if (!cancelled) setResults([]);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [query]);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, []);

  if (selected) {
    return (
      <div className="flex items-center justify-between gap-2 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2">
        <div className="min-w-0">
          <p className="truncate font-medium text-indigo-900">👤 {selected.name}</p>
          <p className="text-sm text-indigo-700">{selected.mobile}</p>
        </div>
        <button type="button" className="btn-secondary shrink-0" onClick={() => onSelect(null)}>
          Change
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div ref={box} className="relative">
        <input
          className="input"
          placeholder="Search customer by name or mobile"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          autoComplete="off"
        />
        {open && query.trim() && (
          <ul className="absolute z-20 mt-1 max-h-64 w-full overflow-y-auto rounded-lg border border-gray-200 bg-white shadow-lg">
            {loading && results.length === 0 ? (
              <li className="px-3 py-3 text-sm text-gray-500">Searching…</li>
            ) : results.length === 0 ? (
              <li className="px-3 py-3 text-sm text-gray-500">No saved customer found — enter details below.</li>
            ) : (
              results.map((c) => (
                <li key={c.id}>
                  <button
                    type="button"
                    className="flex min-h-[44px] w-full flex-col items-start px-3 py-2 text-left hover:bg-indigo-50"
                    onClick={() => {
                      onSelect(c);
                      setQuery("");
                      setOpen(false);
                    }}
                  >
                    <span className="text-sm font-medium">{c.name}</span>
                    <span className="text-xs text-gray-500">{c.mobile}</span>
                  </button>
                </li>
              ))
            )}
          </ul>
        )}
      </div>

      <div>
        <p className="mb-1 text-xs text-gray-500">
          {manualRequired ? "Or enter details manually" : "Walk-in (default) — or type name / mobile if not saved"}
        </p>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <input
            className="input"
            placeholder={manualRequired ? "Name *" : "Name (optional)"}
            value={manual.name}
            onChange={(e) => onManualChange({ ...manual, name: e.target.value })}
          />
          <input
            className="input"
            type="tel"
            inputMode="tel"
            placeholder="Mobile (optional)"
            value={manual.mobile}
            onChange={(e) => onManualChange({ ...manual, mobile: e.target.value })}
          />
        </div>
        {showGender && (
          <div className="mt-2">
            <p className="mb-1 text-xs text-gray-500">Gender (optional)</p>
            <GenderSelect value={manual.gender ?? ""} onChange={(g) => onManualChange({ ...manual, gender: g })} />
          </div>
        )}
        {showGender && manual.name.trim() && manual.mobile.trim() && (
          <p className="mt-2 text-xs text-green-700">✓ This customer will be saved automatically with the bill.</p>
        )}
      </div>
    </div>
  );
}
