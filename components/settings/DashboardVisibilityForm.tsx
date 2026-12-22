"use client";

import { useEffect, useState } from "react";
import useSWR from "swr";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { useShop } from "@/components/SessionContext";
import { useToast } from "@/components/Toast";
import { DASHBOARD_SECTIONS, type DashboardSectionKey } from "@/lib/dashboardSections";

type SectionKey = DashboardSectionKey;
const SECTIONS = DASHBOARD_SECTIONS;

interface People {
  defaultHide: string[];
  users: { id: number; name: string; username: string; role: string; hide: string[] | null }[];
}

export default function DashboardVisibilityForm() {
  const shop = useShop();
  const router = useRouter();
  const toast = useToast();
  const { data: people, mutate } = useSWR<People>("/api/users/dashboard-visibility");

  // who the switches below are for: "default" = every staff member who has no setting of their own, or one person
  const [target, setTarget] = useState<"default" | number>("default");
  const person = typeof target === "number" ? people?.users.find((u) => u.id === target) : undefined;
  const defaultHide = (people?.defaultHide ?? shop.staffDashboardHide ?? []) as SectionKey[];

  const [hidden, setHidden] = useState<Set<SectionKey>>(new Set(((shop.staffDashboardHide ?? []) as SectionKey[])));
  const [useDefault, setUseDefault] = useState(false); // one person only: "follow the shop-wide default"
  const [saving, setSaving] = useState(false);

  // load the switches for whoever is chosen (and again after a save)
  const personKey = person ? JSON.stringify(person.hide) : "";
  const defaultKey = JSON.stringify(defaultHide);
  useEffect(() => {
    if (target === "default") {
      setUseDefault(false);
      setHidden(new Set(defaultHide));
    } else if (person) {
      setUseDefault(person.hide === null);
      setHidden(new Set((person.hide ?? defaultHide) as SectionKey[]));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target, personKey, defaultKey]);

  function toggle(key: SectionKey) {
    if (useDefault) return;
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
      if (target === "default") {
        await api("/api/settings", { method: "PUT", json: { staffDashboardHide: [...hidden] } });
        toast.success("Default for staff saved");
      } else {
        await api("/api/users/dashboard-visibility", { method: "PUT", json: { userId: target, hide: useDefault ? null : [...hidden] } });
        toast.success(`Saved for ${person?.name ?? "this person"}`);
      }
      await mutate();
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
          Choose which sections appear on the dashboard for your staff (Managers and Staff roles), for everyone at once or for one person.
          Sections you hide are only hidden for them — you as the owner always see everything.
        </p>
      </div>

      <div>
        <label className="label" htmlFor="dash-target">Settings for</label>
        <select id="dash-target" className="input" value={String(target)} onChange={(e) => setTarget(e.target.value === "default" ? "default" : Number(e.target.value))}>
          <option value="default">Everyone (default for staff without their own setting)</option>
          {(people?.users ?? []).map((u) => (
            <option key={u.id} value={u.id}>
              {u.name} ({u.role === "MANAGER" ? "Manager" : "Staff"}){u.hide !== null ? " · own setting" : ""}
            </option>
          ))}
        </select>
        {person && (
          <label className="mt-2 flex items-center gap-2 text-sm text-gray-700">
            <input type="checkbox" className="h-4 w-4" checked={useDefault} onChange={(e) => { setUseDefault(e.target.checked); if (e.target.checked) setHidden(new Set(defaultHide)); }} />
            Same as everyone else (follow the default)
          </label>
        )}
      </div>

      <ul className="divide-y divide-gray-100 rounded-lg border border-gray-200">
        {SECTIONS.map(({ key, label, desc }) => {
          const isHidden = hidden.has(key);
          return (
            <li key={key} className={useDefault ? "opacity-60" : ""}>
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
            ? target === "default" ? "All sections visible to staff" : `All sections visible to ${person?.name ?? "this person"}`
            : `${hidden.size} section${hidden.size === 1 ? "" : "s"} hidden from ${target === "default" ? "staff" : person?.name ?? "this person"}`}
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
