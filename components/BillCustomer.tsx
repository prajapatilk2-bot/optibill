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
  /** The other saved customers on this number (family / friends who share one phone), for switching quickly */
  others?: Customer[];
  /** "Different person?": the auto-filled customer this bill is NOT for. The number stays; the typed name becomes (or finds) another customer on it. */
  different?: Customer | null;
}

export const EMPTY_BILL_CUSTOMER: BillCustomerState = { mobile: "", name: "", gender: "", linked: null };

const digitsOf = (s: string) => s.replace(/\D/g, "");
const last10 = (s: string) => digitsOf(s).slice(-10);

/**
 * One compact row: Mobile | Name | Gender.
 * Typing a 10-digit mobile number looks the customer up immediately; a match fills in the saved name and gender
 * and links the bill to that customer. Typing a name offers suggestions. Otherwise name + mobile become a new customer on save.
 * One number can belong to several people (family, friends): "Different person?" clears the name, keeps the number, and the bill is
 * saved under the name typed (a new customer on that number, or the existing one with that exact name). Others on the number are
 * offered as quick choices.
 */
export default function BillCustomer({ value, onChange }: { value: BillCustomerState; onChange: (v: BillCustomerState) => void }) {
  const [suggestions, setSuggestions] = useState<Customer[]>([]);
  const [open, setOpen] = useState(false);
  const [looking, setLooking] = useState(false);
  // always call the latest onChange / value from async callbacks
  const latest = useRef({ value, onChange });
  latest.current = { value, onChange };
  const box = useRef<HTMLDivElement>(null);

  const link = (c: Customer, others?: Customer[]) => onChange({ mobile: c.mobile, name: c.name, gender: c.gender ?? "", linked: c, others, different: null });

  // ---- mobile lookup (debounced). Runs once 10 digits are typed: fills in the first customer on that number (the one saved first)
  // unless "Different person?" was chosen, and remembers the other customers on the number.
  const mobileKey = last10(value.mobile);
  const linkedId = value.linked?.id ?? null;
  const isDifferent = !!value.different;
  useEffect(() => {
    if (digitsOf(value.mobile).length < 10) {
      setLooking(false);
      return;
    }
    let cancelled = false;
    setLooking(linkedId == null && !isDifferent);
    const t = setTimeout(async () => {
      try {
        const found = await api<Customer[]>(`/api/customers${qs({ search: mobileKey, limit: "20" })}`);
        const matches = found.filter((c) => last10(c.mobile) === mobileKey).sort((x, y) => x.createdAt.localeCompare(y.createdAt));
        const cur = latest.current.value;
        // ignore the answer if the user has typed something else in the meantime
        if (cancelled || last10(cur.mobile) !== mobileKey) return;
        const base = cur.linked ?? (cur.different ? null : matches[0] ?? null);
        const others = matches.filter((c) => c.id !== base?.id);
        if (base && !cur.linked) link(base, others);
        else if ((cur.others ?? []).map((c) => c.id).join() !== others.map((c) => c.id).join()) latest.current.onChange({ ...cur, others });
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
  }, [mobileKey, linkedId, isDifferent]);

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
  const different = value.different ?? null;
  const norm = (n: string) => n.trim().replace(/\s+/g, " ").toLowerCase();
  // a name typed in "Different person?" mode that already exists on this number: the bill will be linked to that customer
  const sameNameOnNumber = different && value.name.trim() ? (value.others ?? []).find((c) => norm(c.name) === norm(value.name)) : undefined;
  const newCustomer = !linked && value.name.trim() && digitsOf(value.mobile).length >= 7 && !sameNameOnNumber;
  // the other customers on this number, as quick choices (switch to them, or pick one instead of typing a name)
  const quick = (linked ? value.others ?? [] : value.others ?? []).filter((c) => c.id !== linked?.id);
  const everyone = linked ? [linked, ...quick] : quick;
  const chips = everyone.filter((c) => c.id !== linked?.id && c.id !== different?.id);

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
              if (last10(mobile) !== last10(value.mobile)) onChange({ ...value, mobile, linked: null, others: [], different: null });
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
            placeholder={different ? "Enter their name" : "Customer name"}
            value={value.name}
            disabled={!!linked}
            onChange={(e) => {
              onChange({ ...value, name: e.target.value });
              setOpen(true);
            }}
            onFocus={() => setOpen(true)}
          />
          {linked && (
            <button
              type="button"
              className="mt-1 text-xs font-semibold text-indigo-700 underline"
              onClick={() => onChange({ ...value, name: "", gender: "", linked: null, different: linked, others: [linked, ...quick] })}
            >
              Different person?
            </button>
          )}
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

        </div>
      )}
      {chips.length > 0 && (
        <p className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs text-gray-600" aria-label="Customers on this number">
          <span>Also on this number:</span>
          {chips.map((c) => (
              <button key={c.id} type="button" className="rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 font-semibold text-amber-800 hover:bg-amber-100" onClick={() => link(c, everyone.filter((x) => x.id !== c.id))}>
                {c.name}
              </button>
          ))}
        </p>
      )}
      {different && (
        <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 rounded-md border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs text-indigo-900">
          <span>Bill will be linked to this number under a new name.</span>
          <button type="button" className="font-semibold underline" onClick={() => link(different, (value.others ?? []).filter((c) => c.id !== different.id))}>
            ↩ Same person as {different.name}
          </button>
        </div>
      )}
      {sameNameOnNumber && <p className="mt-1.5 text-xs text-green-700">✓ {sameNameOnNumber.name} is already on this number — the bill will be linked to them.</p>}
      {!linked && looking && <p className="mt-1.5 text-xs text-gray-500">Checking saved customers…</p>}
      {newCustomer && !looking && <p className="mt-1.5 text-xs text-green-700">✓ New customer — will be saved with this bill.</p>}
    </div>
  );
}
