import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getSubscription, vendorWhatsappLink } from "@/lib/subscription";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Subscription expired", robots: { index: false, follow: false } };

// Full page with no sidebar and no way back into the app: shown to every user of a shop whose subscription is over.
export default async function SubscriptionExpiredPage() {
  const sub = await getSubscription();
  if (!sub.blocked) redirect("/dashboard"); // renewed: carry on
  const wa = vendorWhatsappLink(sub.shopName);
  const suspended = sub.reason === "SUSPENDED";

  return (
    <main className="flex min-h-screen items-center justify-center bg-gray-50 px-4">
      <div className="w-full max-w-md rounded-2xl bg-white p-8 text-center shadow-lg">
        <div className="mb-4 text-5xl" aria-hidden="true">⏳</div>
        <p className="text-sm font-semibold uppercase tracking-wide text-indigo-600">{sub.shopName}</p>
        <h1 className="mt-2 text-2xl font-bold text-gray-900">{suspended ? "Your account is suspended" : "Your subscription has expired"}</h1>
        <p className="mt-3 text-gray-600">Contact your vendor to renew.</p>
        {wa ? (
          <a
            href={wa}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-6 inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-lg bg-green-600 px-5 font-semibold text-white hover:bg-green-700"
          >
            WhatsApp to Renew
          </a>
        ) : (
          <p className="mt-6 text-sm text-gray-500">Your vendor&apos;s contact details are not set up yet.</p>
        )}
        <p className="mt-6 text-xs text-gray-400">Your data is safe and will be available again as soon as the subscription is renewed.</p>
      </div>
    </main>
  );
}
