"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { PageHeader } from "@/components/ui";
import ShopProfileForm from "@/components/settings/ShopProfileForm";
import DeliveryForm from "@/components/settings/DeliveryForm";
import PaymentsForm from "@/components/settings/PaymentsForm";
import TaxForm from "@/components/settings/TaxForm";
import UsersPanel from "@/components/settings/UsersPanel";
import ChangePasswordForm from "@/components/ChangePasswordForm";
import CategoriesPanel from "@/components/settings/CategoriesPanel";
import ExportPanel from "@/components/settings/ExportPanel";
import BackupPanel from "@/components/settings/BackupPanel";
import DeviceBackupCard from "@/components/settings/DeviceBackupCard";
import { isSuperAdmin } from "@/lib/roles";
import WhatsAppPanel from "@/components/settings/WhatsAppPanel";
import DashboardVisibilityForm from "@/components/settings/DashboardVisibilityForm";
import { useUser } from "@/components/SessionContext";
import { hasPermission, settingsAccess, canManageWhatsApp } from "@/lib/permissions";
import type { SessionUser } from "@/lib/session-types";

// Which settings tabs a user sees: Change Settings (everything) / the Manager's limited part / Users and Export Data have their own permission.
const full = (u: SessionUser) => settingsAccess(u) === "full";
const limited = (u: SessionUser) => settingsAccess(u) !== "none";
const TABS = [
  { key: "shop", label: "🏪 Shop", allow: full },
  { key: "tax", label: "🧾 Tax / GST", allow: limited },
  { key: "delivery", label: "🚚 Delivery", allow: full },
  { key: "payments", label: "💳 Payments", allow: full },
  { key: "categories", label: "🏷️ Categories", allow: limited },
  // WhatsApp tab: visible to managers/full-settings users AND anyone with the manage_whatsapp permission
  { key: "whatsapp", label: "💬 WhatsApp", allow: (u: SessionUser) => canManageWhatsApp(u) },
  // Dashboard customization: only the owner (Super Admin) can configure what staff sees
  { key: "dashboard", label: "📊 Dashboard", allow: full },
  { key: "export", label: "📤 Export & Backup", allow: (u: SessionUser) => hasPermission(u, "export_data") },
  { key: "users", label: "👥 Users", allow: (u: SessionUser) => hasPermission(u, "manage_users") },
  { key: "account", label: "🔑 Account", allow: () => true },
] as const;
type TabKey = (typeof TABS)[number]["key"];

export default function SettingsPage() {
  const user = useUser();
  // Super Admin sees every tab. A Manager only gets Tax / GST (the server enforces this too).
  const tabs = TABS.filter((t) => t.allow(user));
  // "/settings?tab=whatsapp" (the banner and the sidebar link) opens that tab
  const wanted = useSearchParams().get("tab");
  const [tab, setTab] = useState<TabKey>(tabs.find((t) => t.key === wanted)?.key ?? tabs[0].key);
  useEffect(() => {
    const t = tabs.find((x) => x.key === wanted);
    if (t) setTab(t.key);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wanted]);
  return (
    <>
      <PageHeader title="Settings" />
      <div className={`mb-4 grid gap-1 rounded-lg bg-gray-200 p-1 ${tabs.length > 1 ? "grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5" : "max-w-xs grid-cols-1"}`} role="tablist">
        {tabs.map((t) => (
          <button
            key={t.key}
            role="tab"
            aria-selected={tab === t.key}
            onClick={() => {
              setTab(t.key);
              window.history.replaceState(null, "", `/settings?tab=${t.key}`); // keeps the address in step, so a link back to a tab works from any tab
            }}
            className={`min-h-[44px] rounded-md px-2 text-sm font-medium ${tab === t.key ? "bg-white text-indigo-700 shadow" : "text-gray-600"}`}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div className="max-w-2xl">
        {tab === "shop" && <ShopProfileForm />}
        {tab === "tax" && <TaxForm />}
        {tab === "delivery" && <DeliveryForm />}
        {tab === "payments" && <PaymentsForm />}
        {tab === "categories" && <CategoriesPanel />}
        {tab === "whatsapp" && <WhatsAppPanel />}
        {tab === "dashboard" && <DashboardVisibilityForm />}
        {tab === "export" && (
          <div className="space-y-4">
            <ExportPanel />
            {isSuperAdmin(user.role) && <><BackupPanel /><DeviceBackupCard /></>}
          </div>
        )}
        {tab === "users" && <UsersPanel />}
        {tab === "account" && (
          <section className="card max-w-md space-y-3 p-4 sm:p-5">
            <h2 className="font-semibold text-gray-900">Change password</h2>
            <ChangePasswordForm />
          </section>
        )}
      </div>
    </>
  );
}
