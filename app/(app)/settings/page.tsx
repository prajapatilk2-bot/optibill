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
import WhatsAppPanel from "@/components/settings/WhatsAppPanel";
import { useUser } from "@/components/SessionContext";
import { isSuperAdmin } from "@/lib/roles";

const TABS = [
  { key: "shop", label: "🏪 Shop", adminOnly: true },
  { key: "tax", label: "🧾 Tax / GST", adminOnly: false },
  { key: "delivery", label: "🚚 Delivery", adminOnly: true },
  { key: "payments", label: "💳 Payments", adminOnly: true },
  { key: "categories", label: "🏷️ Categories", adminOnly: false },
  { key: "whatsapp", label: "💬 WhatsApp", adminOnly: false },
  { key: "export", label: "📤 Export Data", adminOnly: true },
  { key: "users", label: "👥 Users", adminOnly: true },
  { key: "account", label: "🔑 Account", adminOnly: false },
] as const;
type TabKey = (typeof TABS)[number]["key"];

export default function SettingsPage() {
  const user = useUser();
  // Super Admin sees every tab. A Manager only gets Tax / GST (the server enforces this too).
  const tabs = TABS.filter((t) => !t.adminOnly || isSuperAdmin(user.role));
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
        {tab === "export" && <ExportPanel />}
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
