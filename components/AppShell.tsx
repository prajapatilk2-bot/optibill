"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { SessionProvider } from "@/components/SessionContext";
import { ROLE_LABELS, canManageStock, canSeeFinance, isMasterAdmin, type Role } from "@/lib/roles";
import type { SessionUser } from "@/lib/session-types";
import type { ShopInfo } from "@/lib/types";

interface NavItem {
  href: string;
  label: string;
  icon: string;
  allow?: (role: Role) => boolean; // omitted = every logged-in user
}

const NAV: NavItem[] = [
  { href: "/dashboard", label: "Dashboard", icon: "📊" },
  { href: "/billing", label: "Billing", icon: "🧾" },
  { href: "/customers", label: "Customers", icon: "👤" },
  { href: "/prescriptions", label: "Prescriptions", icon: "👁️" },
  { href: "/categories", label: "Categories", icon: "🏷️" },
  { href: "/stock", label: "Stock", icon: "📦", allow: canManageStock },
  { href: "/suppliers", label: "Suppliers", icon: "🚚", allow: canSeeFinance },
  { href: "/purchases", label: "Purchases", icon: "🛒", allow: canSeeFinance },
  { href: "/expenses", label: "Expenses", icon: "💸", allow: canSeeFinance },
  { href: "/reports", label: "Reports", icon: "📈", allow: canSeeFinance },
  { href: "/settings", label: "Settings", icon: "⚙️", allow: canSeeFinance },
  { href: "/admin/clients", label: "Clients", icon: "🏢", allow: isMasterAdmin },
];

export default function AppShell({ user, shop, children }: { user: SessionUser; shop: ShopInfo; children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [drawer, setDrawer] = useState(false);

  const nav = NAV.filter((n) => !n.allow || n.allow(user.role));
  const isActive = (href: string) => pathname === href || pathname.startsWith(href + "/");
  // "/billing/new" belongs to the New Bill tab, not the Billing list link.
  const navActive = (href: string) => (href === "/billing" ? isActive(href) && !pathname.startsWith("/billing/new") : isActive(href));

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.replace("/login");
    router.refresh();
  }

  const who = (
    <div className="min-w-0 px-3 pb-2">
      <p className="truncate text-sm font-semibold text-gray-800">{user.name}</p>
      <p className="truncate text-xs text-gray-500">
        {ROLE_LABELS[user.role]}
        {user.subStoreName ? ` · ${user.subStoreName}` : ""}
      </p>
    </div>
  );

  return (
    <SessionProvider user={user} shop={shop}>
      <div className="min-h-screen md:flex">
        {/* Desktop / tablet sidebar */}
        <aside className="no-print hidden w-60 shrink-0 flex-col border-r border-gray-200 bg-white md:fixed md:inset-y-0 md:flex">
          <div className="flex h-16 items-center gap-2 border-b border-gray-200 px-5">
            <ShopMark shop={shop} />
          </div>
          <nav className="flex-1 space-y-1 overflow-y-auto p-3">
            <Link href="/billing/new" className="btn-primary mb-3 w-full">
              + New Bill
            </Link>
            {nav.map((n) => (
              <Link
                key={n.href}
                href={n.href}
                className={`flex min-h-[44px] items-center gap-3 rounded-lg px-3 text-sm font-medium ${
                  navActive(n.href) ? "bg-indigo-50 text-indigo-700" : "text-gray-600 hover:bg-gray-100"
                }`}
              >
                <span className="text-lg">{n.icon}</span>
                {n.label}
              </Link>
            ))}
          </nav>
          <div className="border-t border-gray-200 p-3">
            {who}
            <button onClick={logout} className="flex min-h-[44px] w-full items-center gap-3 rounded-lg px-3 text-sm font-medium text-gray-600 hover:bg-gray-100">
              <span className="text-lg">🚪</span>
              Logout
            </button>
          </div>
        </aside>

        <main className="min-w-0 flex-1 px-4 pb-24 pt-4 sm:px-6 md:ml-60 md:pb-8 md:pt-6">
          <div className="mx-auto max-w-6xl">{children}</div>
        </main>

        {/* Mobile bottom tab bar */}
        <nav className="no-print fixed inset-x-0 bottom-0 z-40 flex border-t border-gray-200 bg-white pb-[env(safe-area-inset-bottom)] md:hidden">
          <Tab href="/dashboard" icon="📊" label="Dashboard" active={isActive("/dashboard")} />
          <Tab href="/billing/new" icon="➕" label="New Bill" active={pathname === "/billing/new"} />
          <Tab href="/customers" icon="👤" label="Customers" active={isActive("/customers")} />
          <button
            onClick={() => setDrawer(true)}
            className="flex min-h-[56px] flex-1 flex-col items-center justify-center gap-0.5 text-xs font-medium text-gray-500"
          >
            <span className="text-xl">☰</span>
            More
          </button>
        </nav>

        {/* Mobile drawer */}
        {drawer && (
          <div className="no-print fixed inset-0 z-50 md:hidden" onClick={() => setDrawer(false)}>
            <div className="absolute inset-0 bg-black/40" />
            <div
              className="absolute inset-x-0 bottom-0 max-h-[85vh] overflow-y-auto rounded-t-2xl bg-white p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] shadow-xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="mb-2 flex items-center justify-between">
                <ShopMark shop={shop} small />
                <button className="btn-icon" onClick={() => setDrawer(false)} aria-label="Close menu">
                  ✕
                </button>
              </div>
              <div className="mb-2 border-b border-gray-100 pb-2">{who}</div>
              <div className="grid grid-cols-1 gap-1">
                {nav
                  .filter((n) => !["/dashboard", "/customers"].includes(n.href))
                  .map((n) => (
                    <Link
                      key={n.href}
                      href={n.href}
                      onClick={() => setDrawer(false)}
                      className={`flex min-h-[48px] items-center gap-3 rounded-lg px-3 text-base font-medium ${
                        navActive(n.href) ? "bg-indigo-50 text-indigo-700" : "text-gray-700"
                      }`}
                    >
                      <span className="text-xl">{n.icon}</span>
                      {n.label}
                    </Link>
                  ))}
                <button onClick={logout} className="flex min-h-[48px] items-center gap-3 rounded-lg px-3 text-base font-medium text-red-600">
                  <span className="text-xl">🚪</span>
                  Logout
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </SessionProvider>
  );
}

function ShopMark({ shop, small }: { shop: ShopInfo; small?: boolean }) {
  return (
    <div className="flex min-w-0 items-center gap-2">
      {shop.logo ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={shop.logo} alt="" className={`${small ? "h-8" : "h-10"} w-auto max-w-[48px] shrink-0 object-contain`} />
      ) : (
        <span className="text-2xl">👓</span>
      )}
      <span className={`truncate font-bold text-indigo-700 ${small ? "text-base" : "text-lg"}`}>{shop.shopName}</span>
    </div>
  );
}

function Tab({ href, icon, label, active }: { href: string; icon: string; label: string; active: boolean }) {
  return (
    <Link
      href={href}
      className={`flex min-h-[56px] flex-1 flex-col items-center justify-center gap-0.5 text-xs font-medium ${
        active ? "text-indigo-600" : "text-gray-500"
      }`}
    >
      <span className="text-xl">{icon}</span>
      {label}
    </Link>
  );
}
