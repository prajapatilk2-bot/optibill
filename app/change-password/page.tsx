import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { getSessionUser } from "@/lib/session";
import { getShop } from "@/lib/shop";
import ChangePasswordForm from "@/components/ChangePasswordForm";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Set a new password", robots: { index: false, follow: false } };

// Only for an account that still has its temporary password (everyone else is sent on to the app).
export default async function ChangePasswordPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  // Already has their own password: the login cookie may still carry the old "must change" flag (which makes every page come back here), so
  // it is re-issued first, on the way to the dashboard
  if (!user.mustChangePassword) redirect("/api/auth/refresh-session");
  const shop = await getShop();
  return (
    <main className="flex min-h-screen items-center justify-center bg-gradient-to-br from-indigo-50 to-white px-4">
      <div className="card w-full max-w-sm p-6 sm:p-8">
        <div className="mb-5 text-center">
          <div className="text-4xl">🔑</div>
          <h1 className="mt-2 text-xl font-bold text-indigo-700">{shop.shopName}</h1>
          <p className="mt-2 text-sm text-gray-600">Hi {user.name}, please choose your own password before you start. It replaces the temporary one you were given.</p>
        </div>
        <ChangePasswordForm first />
      </div>
    </main>
  );
}
