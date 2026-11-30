"use client";

import { useState } from "react";
import { PageHeader } from "@/components/ui";
import ShopProfileForm from "@/components/settings/ShopProfileForm";
import DeliveryForm from "@/components/settings/DeliveryForm";
import PaymentsForm from "@/components/settings/PaymentsForm";
import UsersPanel from "@/components/settings/UsersPanel";
import SubStoresPanel from "@/components/settings/SubStoresPanel";

const TABS = [
  { key: "shop", label: "🏪 Shop" },
  { key: "delivery", label: "🚚 Delivery" },
  { key: "payments", label: "💳 Payments" },
  { key: "users", label: "👥 Users" },
  { key: "stores", label: "🏬 Sub-Stores" },
] as const;

export default function SettingsPage() {
  const [tab, setTab] = useState<(typeof TABS)[number]["key"]>("shop");
  return (
    <>
      <PageHeader title="Settings" />
      <div className="mb-4 grid grid-cols-2 gap-1 rounded-lg bg-gray-200 p-1 sm:grid-cols-5" role="tablist">
        {TABS.map((t) => (
          <button
            key={t.key}
            role="tab"
            aria-selected={tab === t.key}
            onClick={() => setTab(t.key)}
            className={`min-h-[44px] rounded-md px-2 text-sm font-medium ${tab === t.key ? "bg-white text-indigo-700 shadow" : "text-gray-600"}`}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div className="max-w-2xl">
        {tab === "shop" && <ShopProfileForm />}
        {tab === "delivery" && <DeliveryForm />}
        {tab === "payments" && <PaymentsForm />}
        {tab === "users" && <UsersPanel />}
        {tab === "stores" && <SubStoresPanel />}
      </div>
    </>
  );
}
