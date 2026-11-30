"use client";

import { useEffect, useRef, useState } from "react";
import { api, qs } from "@/lib/api";
import { GENDERS, type Customer } from "@/lib/types";

export interface BillCustomerState {
  mobile: string;
  name: string;
  gender: string;
  /** A saved customer this bill is linked to (found by mobile number, or picked from the name suggestions) */
  linked: Customer | null;
}

export const EMPTY_BILL_CUSTOMER: BillCustomerState = { mobile: "", name: "", gender: "", linked: null };

const digitsOf = (s: string) => s.replace(/\D/g, "");
const last10 = (s: string) => digitsOf(s).slice(-10);

/**
 * One compact row: Mobile | Name | Gender.
 * Typing a 10-digit mobile number looks the customer up immediately; a match fills in the saved name and gender
 * and links the bill to that customer. Typing a name offers suggestions. Otherwise name + mobile become a new customer on save.
 */
export default function BillCustomer({ value, onChange }: { value: BillCustomerState; onChange: (v: BillCustomerState) => void }) {
  const [suggestions, setSuggestions] = useState<Customer[]>([]);
  const [open, setOpen] = useState(false);
  const [looking, setLooking] = useState(false);
  // always call the latest onChange / value from async callbacks
  const latest = useRef({ value, onChange });
  latest.current = { value, onChange };
  const box = useRef<HTMLDivElement>(null);

  const link = (c: Customer) => onChange({ mobile: c.mobile, name: c.name, gender: c.gender ?? "", linked: c });

  // ---- mobile lookup (debounced). Runs once 10 digits are typed.
  const mobileKey = last10(value.mobile);
  useEffect(() => {
    if (value.linked || digitsOf(value.mobile).length < 10) {
      setLooking(false);
      return;
    }
    let cancelled = false;
    setLooking(true);
    const t = setTimeout(async () => {
      try {
        const found = await api<Customer[]>(`/api/customers${qs({ search: mobileKey, limit: "5" })}`);
        const match = found.find((c) => last10(c.mobile) === mobileKey);
        // ignore the answer if the user has typed something else in the meantime
        if (!cancelled && match && last10(latest.current.value.mobile) === mobileKey && !latest.current.value.linked) link(match);
      } catch {
        /* lookup is a convenience; saving still works */
      } finally {
        if (!cancelled) setLooking(false);
      }
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mobileKey, value.linked]);

  // ---- name suggestions (2+ letters, only while no customer is linked)
  const nameQuery = value.name.trim();
  useEffect(() => {
    if (value.linked || nameQuery.length < 2) {
      setSuggestions([]);
      return;
    }
    let cancelled = false;
    const t = setTimeout(async () => {
      try {
        const found = await api<Customer[]>(`/api/customers${qs({ search: nameQuery, limit: "6" })}`);
        if (!cancelled) setSuggestions(found);
      } catch {
        if (!cancelled) setSuggestions([]);
      }
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [nameQuery, value.linked]);

  useEffect(() => {
    const onDown = (e: MouseEvent) => box.current && !box.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, []);

  const linked = value.linked;
  const newCustomer = !linked && value.name.trim() && digitsOf(value.mobile).length >= 7;

  return (
    <div>
      <div className="grid grid-cols-2 gap-2 md:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)_minmax(0,1.1fr)]">
        <div>
          <label className="mb-0.5 block text-xs font-semibold text-gray-600" htmlFor="bc-mobile">Mobile</label>
          <input
            id="bc-mobile"
            className="input-sm"
            type="tel"
            inputMode="tel"
            autoComplete="off"
            placeholder="10-digit mobile"
            value={value.mobile}
            onChange={(e) => {
              const mobile = e.target.value;
              // typing a different number detaches the linked customer (name + gender stay as typed)
              if (linked && last10(mobile) !== last10(linked.mobile)) onChange({ ...value, mobile, linked: null });
              else onChange({ ...value, mobile });
            }}
          />
        </div>

        <div ref={box} className="relative">
          <label className="mb-0.5 block text-xs font-semibold text-gray-600" htmlFor="bc-name">Name</label>
          <input
            id="bc-name"
            className="input-sm disabled:bg-gray-100 disabled:text-gray-700"
            autoComplete="off"
            placeholder="Customer name"
            value={value.name}
            disabled={!!linked}
            onChange={(e) => {
              onChange({ ...value, name: e.target.value });
              setOpen(true);
            }}
            onFocus={() => setOpen(true)}
          />
          {open && !linked && suggestions.length > 0 && (
            <ul className="absolute z-20 mt-1 max-h-56 w-full overflow-y-auto rounded-lg border border-gray-200 bg-white shadow-lg">
              {suggestions.map((c) => (
                <li key={c.id}>
                  <button
                    type="button"
                    className="flex min-h-[40px] w-full flex-col items-start px-3 py-1.5 text-left hover:bg-indigo-50"
                    onClick={() => {
                      link(c);
                      setOpen(false);
                    }}
                  >
                    <span className="text-sm font-medium">{c.name}</span>
                    <span className="text-xs text-gray-500">{c.mobile}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="col-span-2 md:col-span-1">
          <span className="mb-0.5 block text-xs font-semibold text-gray-600">Gender</span>
          <div className="grid grid-cols-3 gap-1" role="radiogroup" aria-label="Gender">
            {GENDERS.map((g) => (
              <button
                key={g}
                type="button"
                role="radio"
                aria-checked={value.gender === g}
                disabled={!!linked}
                onClick={() => onChange({ ...value, gender: value.gender === g ? "" : g })}
                className={`h-10 rounded-md border text-sm font-medium transition disabled:cursor-not-allowed ${
                  value.gender === g ? "border-indigo-600 bg-indigo-600 text-white disabled:opacity-80" : "border-gray-300 bg-white text-gray-700 hover:bg-gray-50 disabled:bg-gray-100 disabled:text-gray-400"
                }`}
              >
                {g}
              </button>
            ))}
          </div>
        </div>
      </div>

      {linked && (
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-md border border-green-200 bg-green-50 px-3 py-1.5 text-sm text-green-800">
          <span>
            ✓ <b>Existing customer:</b> {linked.name}
            {linked.gender ? <span className="text-green-700"> · {linked.gender}</span> : null}
            <span className="text-green-700"> — this bill will be linked to them.</span>
          </span>
          <button type="button" className="text-xs font-semibold text-green-800 underline" onClick={() => onChange({ ...EMPTY_BILL_CUSTOMER, mobile: value.mobile })}>
            Not them? Change
          </button>
        </div>
      )}
      {!linked && looking && <p className="mt-1.5 text-xs text-gray-500">Checking saved customers…</p>}
      {newCustomer && !looking && <p className="mt-1.5 text-xs text-green-700">✓ New customer — will be saved with this bill.</p>}
    </div>
  );
}
