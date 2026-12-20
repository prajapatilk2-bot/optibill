"use client";

import Link from "next/link";
import { AppSWRProvider } from "@/lib/swr";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import NotificationBell from "@/components/NotificationBell";
import DeviceBackupRunner from "@/components/DeviceBackupRunner";
import { useWhatsappStatus } from "@/lib/useWhatsappStatus";
import { useAppState } from "@/lib/useAppState";
import { SessionProvider } from "@/components/SessionContext";
import { ROLE_LABELS, canEditRecords, isMasterAdmin, isSuperAdmin } from "@/lib/roles";
import { hasAnyPermission, hasPermission, settingsAccess } from "@/lib/permissions";
import type { SessionUser } from "@/lib/session-types";
import type { ShopInfo } from "@/lib/types";

interface NavItem {
  href: string;
  label: string;
  icon: string;
  allow?: (user: SessionUser) => boolean; // omitted = every logged-in user
  /** A group: expands / collapses in the sidebar to show these links */
  children?: { href: string; label: string; icon: string; allow?: (user: SessionUser) => boolean }[];
  /** shows the "customers due" count next to the label */
  badge?: "reminders" | "whatsapp";
}

const canSettings = (u: SessionUser) => settingsAccess(u) !== "none" || hasAnyPermission(u, "manage_users", "export_data", "manage_whatsapp");
const NAV: NavItem[] = [
  { href: "/dashboard", label: "Dashboard", icon: "📊" },
  { href: "/billing", label: "Billing", icon: "🧾", allow: (u) => hasAnyPermission(u, "view_bills", "create_bills", "edit_bills") },
  { href: "/customers", label: "Customers", icon: "👤", allow: (u) => hasAnyPermission(u, "view_customers", "edit_customers") },
  { href: "/prescriptions", label: "Prescriptions", icon: "👁️", allow: (u) => hasAnyPermission(u, "view_customers", "edit_customers", "create_bills") },
  { href: "/categories", label: "Categories", icon: "🏷️" },
  { href: "/stock", label: "Stock", icon: "📦", allow: (u) => hasPermission(u, "view_stock") },
  { href: "/suppliers", label: "Suppliers", icon: "🚚", allow: (u) => hasPermission(u, "view_purchases") },
  { href: "/purchases", label: "Purchases", icon: "🛒", allow: (u) => hasPermission(u, "view_purchases") },
  { href: "/reminders", label: "Reminders", icon: "📋", allow: (u) => hasPermission(u, "edit_customers"), badge: "reminders" },
  { href: "/returns", label: "Returns", icon: "↩️", allow: (u) => canEditRecords(u.role) },
  { href: "/offers", label: "Offers", icon: "🏷️", allow: (u) => hasAnyPermission(u, "create_bills", "edit_bills", "view_bills") },
  { href: "/expenses", label: "Expenses", icon: "💸", allow: (u) => hasPermission(u, "manage_expenses") },
  {
    href: "/reports",
    label: "Reports",
    icon: "📈",
    allow: (u) => hasAnyPermission(u, "view_daily_sales", "view_outstanding", "view_gst_report", "view_sales_report"),
    children: [
      { href: "/reports/daily", label: "Daily Sales", icon: "📅", allow: (u) => hasPermission(u, "view_daily_sales") },
      { href: "/reports/sales", label: "Sales Report", icon: "📊", allow: (u) => hasPermission(u, "view_sales_report") },
      { href: "/reports/outstanding", label: "Outstanding Dues", icon: "⏳", allow: (u) => hasPermission(u, "view_outstanding") },
      { href: "/reports", label: "GST Report", icon: "🧮", allow: (u) => hasPermission(u, "view_gst_report") },
    ],
  },
  { href: "/recycle-bin", label: "Recycle Bin", icon: "🗑️", allow: (u) => hasPermission(u, "manage_recycle_bin") },
  { href: "/help", label: "Help", icon: "❓", allow: (u) => !isMasterAdmin(u.role) },
  { href: "/settings", label: "Settings", icon: "⚙️", allow: canSettings },
  { href: "/settings?tab=whatsapp", label: "WhatsApp", icon: "💬", allow: (u) => settingsAccess(u) !== "none", badge: "whatsapp" },
  { href: "/admin/clients", label: "Clients", icon: "🏢", allow: (u) => isMasterAdmin(u.role) },
  { href: "/admin/customers", label: "All Customers", icon: "📇", allow: (u) => isMasterAdmin(u.role) },
  { href: "/admin/tickets", label: "Support Tickets", icon: "🎫", allow: (u) => isMasterAdmin(u.role) },
  { href: "/admin/security", label: "Security Logs", icon: "🛡️", allow: (u) => isMasterAdmin(u.role) },
];

export default function AppShell({ user, shop, children }: { user: SessionUser; shop: ShopInfo; children: React.ReactNode }) {
  return (
    <SessionProvider user={user} shop={shop}>
      <AppSWRProvider>
        <Shell user={user} shop={shop}>{children}</Shell>
      </AppSWRProvider>
    </SessionProvider>
  );
}

// Inside the providers, so the layout itself can use the shared app state.
function Shell({ user, shop, children }: { user: SessionUser; shop: ShopInfo; children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [drawer, setDrawer] = useState(false);
  const [closedGroups, setClosedGroups] = useState<string[]>([]); // groups the user collapsed (a group opens by itself when you are inside it)

  // The master deployment has no shop of its own: its menu is the dashboard, the client panel and settings (no billing, customers, stock...)
  const master = isMasterAdmin(user.role);
  const nav = NAV.filter((n) => !master || ["/dashboard", "/admin/clients", "/admin/customers", "/admin/tickets", "/admin/security", "/settings"].includes(n.href)).filter((n) => !n.allow || n.allow(user)).map((n) => {
    if (!n.children) return n;
    const kids = n.children.filter((c) => !c.allow || c.allow(user));
    return kids.length === 1 ? { ...n, href: kids[0].href, children: undefined } : { ...n, children: kids }; // a group of one is just a link
  });
  const isActive = (href: string) => pathname === href || pathname.startsWith(href + "/");
  // "/billing/new" belongs to the New Bill tab, not the Billing list link.
  const navActive = (href: string) => (href === "/billing" ? isActive(href) && !pathname.startsWith("/billing/new") : isActive(href));

  // The Reminders badge comes from the shared app state (one request for bell + WhatsApp + reminders). It is re-read when the page
  // changes (a send on the Reminders page lowers it).
  const { data: appState, mutate: refreshAppState } = useAppState();
  const dueCount = hasPermission(user, "edit_customers") ? appState?.reminders.count ?? 0 : 0;
  const firstPath = useRef(true);
  useEffect(() => {
    if (firstPath.current) return void (firstPath.current = false); // the first load already fetched it
    refreshAppState();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);
  const labelOf = (n: NavItem) => (n.badge === "reminders" && dueCount > 0 ? `${n.label} (${dueCount})` : n.label);

  // A child link is active on its own page only ("/reports" must not light up on /reports/daily)
  const childActive = (href: string) => pathname === href || (href !== "/reports" && pathname.startsWith(href + "/"));
  const groupOpen = (n: NavItem) => !closedGroups.includes(n.href) || (n.children?.some((c) => childActive(c.href)) ?? false);
  const toggleGroup = (href: string) => setClosedGroups((g) => (g.includes(href) ? g.filter((x) => x !== href) : [...g, href]));

  async function logout() {
    try {
      await api("/api/auth/logout", { method: "POST" }); // the Logout button shows its spinner meanwhile
    } catch {
      /* signing out of a session that is already gone is fine */
    }
    router.replace("/login");
    router.refresh();
  }

  // Warm the busiest API route once per browser session (the page itself loads it right away when you are on the dashboard)
  useEffect(() => {
    try {
      if (sessionStorage.getItem("optibill-warm")) return;
      sessionStorage.setItem("optibill-warm", "1");
    } catch {
      return;
    }
    if (pathname !== "/dashboard") fetch("/api/dashboard", { cache: "no-store" }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Silently refresh the session cookie once per browser session if it is about to expire.
  // This prevents the "logged out again and again" problem for users who use the app every day.
  useEffect(() => {
    try {
      if (sessionStorage.getItem("optibill-touched")) return;
      sessionStorage.setItem("optibill-touched", "1");
    } catch {
      return;
    }
    fetch("/api/auth/touch", { method: "POST", credentials: "same-origin" }).catch(() => {});
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const who = (
    <div className="min-w-0 px-3 pb-2">
      <p className="truncate text-sm font-semibold text-gray-800">{user.name}</p>
      <p className="truncate text-xs text-gray-500">
        {ROLE_LABELS[user.role]}
      </p>
      <Link href="/account" className="mt-0.5 inline-block text-xs font-medium text-indigo-600 hover:underline">🔑 Change password</Link>
    </div>
  );

  return (
    <>
      <div className="min-h-screen md:flex">
        {/* Desktop / tablet sidebar */}
        <aside className="no-print hidden w-60 shrink-0 flex-col border-r border-gray-200 bg-white md:fixed md:inset-y-0 md:flex">
          <div className="flex h-16 items-center gap-2 border-b border-gray-200 px-5">
            <ShopMark shop={shop} />
          </div>
          <nav className="flex-1 space-y-1 overflow-y-auto p-3">
            {!master && (
              <Link prefetch href="/billing/new" className="btn-primary mb-3 w-full">
                + New Bill
              </Link>
            )}
            {nav.map((n) =>
              n.children && n.children.length >= 2 ? (
                <div key={n.href}>
                  <button
                    type="button"
                    aria-expanded={groupOpen(n)}
                    aria-controls={`nav-group-${n.label}`}
                    onClick={() => toggleGroup(n.href)}
                    className="flex min-h-[44px] w-full items-center gap-3 rounded-lg px-3 text-sm font-medium text-gray-600 hover:bg-gray-100"
                  >
                    <span className="text-lg">{n.icon}</span>
                    <span className="flex-1 text-left">{n.label}</span>
                    <span className={`text-xs text-gray-400 transition-transform ${groupOpen(n) ? "rotate-90" : ""}`} aria-hidden="true">▶</span>
                  </button>
                  {groupOpen(n) && (
                    <div id={`nav-group-${n.label}`} className="ml-4 space-y-0.5 border-l border-gray-200 pl-2">
                      {n.children.map((c) => (
                        <Link prefetch
                          key={c.href}
                          href={c.href}
                          className={`flex min-h-[40px] items-center gap-2 rounded-lg px-3 text-sm font-medium ${childActive(c.href) ? "bg-indigo-50 text-indigo-700" : "text-gray-600 hover:bg-gray-100"}`}
                        >
                          <span aria-hidden="true">{c.icon}</span>
                          {c.label}
                        </Link>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <Link prefetch
                  key={n.href}
                  href={n.href}
                  className={`flex min-h-[44px] items-center gap-3 rounded-lg px-3 text-sm font-medium ${
                    navActive(n.href) ? "bg-indigo-50 text-indigo-700" : "text-gray-600 hover:bg-gray-100"
                  }`}
                >
                  <span className="text-lg">{n.icon}</span>
                  {labelOf(n)}
                  {n.badge === "whatsapp" && <WhatsappDot />}
                </Link>
              )
            )}
          </nav>
          <div className="border-t border-gray-200 p-3">
            {who}
            <button onClick={logout} className="flex min-h-[44px] w-full items-center gap-3 rounded-lg px-3 text-sm font-medium text-gray-600 hover:bg-gray-100">
              <span className="text-lg">🚪</span>
              Logout
            </button>
          </div>
          <div className="border-t p-4 text-xs text-gray-400">
            <a href="/terms" target="_blank" rel="noopener noreferrer" className="hover:text-gray-600">Terms</a>
            {" · "}
            <a href="/privacy" target="_blank" rel="noopener noreferrer" className="hover:text-gray-600">Privacy</a>
            {" · "}
            <a href="/contact" target="_blank" rel="noopener noreferrer" className="hover:text-gray-600">Contact</a>
            <div className="mt-1">OptiBill v1.0</div>
          </div>
        </aside>

        <main className="min-w-0 flex-1 px-4 pb-24 pt-2 sm:px-6 md:ml-60 md:pb-8 md:pt-3">
          {/* Top bar: the notification bell */}
          <div className="no-print sticky top-0 z-30 -mx-4 mb-2 flex justify-end bg-gray-50/95 px-4 backdrop-blur sm:-mx-6 sm:px-6">
            <NotificationBell />
          </div>
          {isSuperAdmin(user.role) && <DeviceBackupRunner />}
          <div className="mx-auto max-w-6xl">{children}</div>
        </main>

        {/* Mobile bottom tab bar */}
        <nav className="no-print fixed inset-x-0 bottom-0 z-40 flex border-t border-gray-200 bg-white pb-[env(safe-area-inset-bottom)] md:hidden">
          <Tab href="/dashboard" icon="📊" label="Dashboard" active={isActive("/dashboard")} />
          {master ? (
            <>
              <Tab href="/admin/clients" icon="🏢" label="Clients" active={isActive("/admin/clients")} />
              <Tab href="/admin/customers" icon="📇" label="Customers" active={isActive("/admin/customers")} />
            </>
          ) : (
            <>
              <Tab href="/billing/new" icon="➕" label="New Bill" active={pathname === "/billing/new"} />
              <Tab href="/customers" icon="👤" label="Customers" active={isActive("/customers")} />
            </>
          )}
          <button
            onClick={() => setDrawer(true)}
            className="flex min-h-[56px] flex-1 flex-col items-center justify-center gap-0.5 text-xs font-medium text-gray-500"
          >
            <span className="relative text-xl">☰<WhatsappDot corner /></span>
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
                  .flatMap((n) => (n.children ? n.children.map((c) => ({ ...c, href: c.href, label: c.label, icon: c.icon, child: true })) : [n]))
                  .map((n) => (
                    <Link prefetch
                      key={n.href}
                      href={n.href}
                      onClick={() => setDrawer(false)}
                      className={`flex min-h-[48px] items-center gap-3 rounded-lg px-3 text-base font-medium ${
                        ("child" in n ? childActive(n.href) : navActive(n.href)) ? "bg-indigo-50 text-indigo-700" : "text-gray-700"
                      }`}
                    >
                      <span className="text-xl">{n.icon}</span>
                      {"badge" in n ? labelOf(n as NavItem) : n.label}
                      {"badge" in n && n.badge === "whatsapp" && <WhatsappDot />}
                    </Link>
                  ))}
                <button onClick={logout} className="flex min-h-[48px] items-center gap-3 rounded-lg px-3 text-base font-medium text-red-600">
                  <span className="text-xl">🚪</span>
                  Logout
                </button>
                <p className="px-3 pt-2 text-xs text-gray-400">
                  <a href="/terms" target="_blank" rel="noopener noreferrer">Terms</a>
                  {" · "}
                  <a href="/privacy" target="_blank" rel="noopener noreferrer">Privacy</a>
                  {" · "}
                  <a href="/contact" target="_blank" rel="noopener noreferrer">Contact</a>
                  {" · OptiBill v1.0"}
                </p>
              </div>
            </div>
          </div>
        )}
      </div>
    </>
  );
}

/** Red dot while WhatsApp is disconnected (same data as the dashboard banner: one shared request). `corner` = pinned to its parent's corner. */
function WhatsappDot({ corner }: { corner?: boolean }) {
  const { disconnected } = useWhatsappStatus();
  if (!disconnected) return null;
  return <span role="img" aria-label="WhatsApp disconnected" title="WhatsApp disconnected" className={`h-2.5 w-2.5 shrink-0 animate-pulse rounded-full bg-red-600 ${corner ? "absolute -right-1 top-0" : "ml-auto"}`} />;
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
    <Link prefetch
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
