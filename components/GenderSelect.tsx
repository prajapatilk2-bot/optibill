"use client";

import { GENDERS } from "@/lib/types";

/** Optional Male / Female / Other buttons. Tap the selected one again to clear it. */
export default function GenderSelect({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div className="grid grid-cols-3 gap-1.5" role="radiogroup" aria-label="Gender">
      {GENDERS.map((g) => (
        <button
          key={g}
          type="button"
          role="radio"
          aria-checked={value === g}
          onClick={() => onChange(value === g ? "" : g)}
          className={`min-h-[44px] rounded-lg border text-sm font-medium transition ${
            value === g ? "border-indigo-600 bg-indigo-600 text-white" : "border-gray-300 bg-white text-gray-700 hover:bg-gray-50"
          }`}
        >
          {g}
        </button>
      ))}
    </div>
  );
}
