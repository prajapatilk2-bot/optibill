"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { useShop } from "@/components/SessionContext";
import { useToast } from "@/components/Toast";

// All dashboard sections that can be shown or hidden for staff
const SECTIONS = [
  { key: "stats", label: "📊 Summary Stats", desc: "Top row: total revenue, number of bills, customers, etc." },
  { key: "daily_sales", label: "📅 Daily Sales", desc: "Today's total sales amount and bill count." },
  { key: "monthly_sales", label: "📆 Monthly Sales", desc: "This month's total sales amount and bill count." },
  { key: "balance_collections", label: "💰 Balance Collections", desc: "Chart / list of payments collected recently." },
  { key: "outstanding_due", label: "⏳ Outstanding Due", desc: "Customers with unpaid balances." },
  { key: "reminders", label: "📅 Annual Reminders", desc: "Customers due for a yearly follow-up." },
  { key: "low_stock", label: "📦 Low Stock", desc: "Items running below their alert level." },
  { key: "payment_modes", label: "💳 Payment Modes", desc: "Breakdown of cash, UPI, card, etc." },
  { key: "recent_bills", label: "🧾 Recent Bills", desc: "The latest bills created in the shop." },
] as const;

type SectionKey = (typeof SECTIONS)[number]["key"];

export default function DashboardVisibilityForm() {
  const shop = useShop();
  const router = useRouter();
  const toast = useToast();

  const initialHide = new Set<SectionKey>((shop.staffDashboardHide ?? []) as SectionKey[]);
  const [hidden, setHidden] = useState<Set<SectionKey>>(initialHide);
  const [saving, setSaving] = useState(false);

  function toggle(key: SectionKey) {
    setHidden((prev: Set<SectionKey>) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  async function save() {
    setSaving(true);
    try {
      await api("/api/settings", {
        method: "PUT",
        json: { staffDashboardHide: [...hidden] },
      });
      toast.success("Dashboard visibility saved");
      router.refresh();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="card space-y-4 p-4 sm:p-5">
      <div>
        <h2 className="text-base font-semibold text-gray-900">Staff Dashboard Sections</h2>
        <p className="mt-0.5 text-sm text-gray-500">
          Choose which sections appear on the dashboard for your staff (Managers and Staff roles).
          Sections you hide are only hidden for them — you as the owner always see everything.
        </p>
      </div>

      <ul className="divide-y divide-gray-100 rounded-lg border border-gray-200">
        {SECTIONS.map(({ key, label, desc }) => {
          const isHidden = hidden.has(key);
          return (
            <li key={key}>
              <label className="flex min-h-[52px] cursor-pointer items-center gap-3 px-4 py-2.5">
                {/* Toggle: ON = visible, OFF = hidden */}
                <button
                  type="button"
                  role="switch"
                  aria-checked={!isHidden}
                  onClick={() => toggle(key)}
                  className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-2 ${
                    !isHidden ? "bg-indigo-600" : "bg-gray-300"
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 rounded-full bg-white shadow transition-transform ${
                      !isHidden ? "translate-x-6" : "translate-x-1"
                    }`}
                  />
                </button>
                <div className="min-w-0">
                  <p className={`text-sm font-medium ${isHidden ? "text-gray-400 line-through" : "text-gray-800"}`}>{label}</p>
                  <p className="text-xs text-gray-500">{desc}</p>
                </div>
              </label>
            </li>
          );
        })}
      </ul>

      <div className="flex items-center justify-between pt-1">
        <p className="text-xs text-gray-400">
          {hidden.size === 0
            ? "All sections visible to staff"
            : `${hidden.size} section${hidden.size === 1 ? "" : "s"} hidden from staff`}
        </p>
        <button
          type="button"
          onClick={save}
          disabled={saving}
          className="btn btn-primary min-w-[90px]"
        >
          {saving ? "Saving…" : "Save"}
        </button>
      </div>
    </section>
  );
}
