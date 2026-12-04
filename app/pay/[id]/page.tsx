import type { Metadata } from "next";
import { prisma } from "@/lib/db";
import { getShop } from "@/lib/shop";
import { paymentUpi } from "@/lib/upi";
import { whatsappNumber } from "@/lib/whatsapp";
import { iconMetadata } from "@/lib/favicon";
import PayClient from "./PayClient";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const shop = await getShop();
  return { title: `Payment request — ${shop.shopName}`, robots: { index: false, follow: false }, ...iconMetadata(shop) };
}

// PUBLIC (no login): the page a customer opens from the WhatsApp "Payment Request" sent from the new-bill screen, before the bill exists.
// The id in the link is a random cuid (it can't be guessed). It shows the same UPI options as the tracking page's balance payment.
export default async function PayPage({ params }: { params: { id: string } }) {
  const [row, shop] = await Promise.all([/^[a-z0-9]{20,40}$/i.test(params.id) ? prisma.pendingPayment.findUnique({ where: { id: params.id } }) : null, getShop()]);
  const upi = paymentUpi(shop);
  const expired = !!row && row.status === "pending" && row.expiresAt.getTime() < Date.now();
  const state = !row ? "missing" : row.status === "shop_verified" || row.status === "linked" ? "paid" : expired || row.status === "expired" ? "expired" : "open";
  return (
    <main className="min-h-screen bg-gradient-to-b from-indigo-50 to-white px-4 py-6">
      <div className="mx-auto max-w-md">
        <header className="mb-5 text-center">
          {shop.logo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={shop.logo} alt={shop.shopName} className="mx-auto mb-3 h-20 w-auto max-w-[240px] object-contain" />
          ) : (
            <div className="mb-2 text-5xl">👓</div>
          )}
          <h1 className="text-2xl font-extrabold leading-tight text-indigo-700">{shop.shopName}</h1>
          {shop.phone && <p className="mt-1 text-sm text-gray-600">📞 <a href={`tel:${shop.phone}`} className="text-indigo-600">{shop.phone}</a></p>}
        </header>
        <PayClient
          id={row?.id ?? ""}
          state={state}
          shopName={shop.shopName}
          shopPhone={shop.phone}
          customerName={row?.customerName?.trim().split(/\s+/)[0] ?? null}
          amount={row?.amount ?? 0}
          upi={upi ? { id: upi.id } : null}
          shopWhatsapp={whatsappNumber(shop.phone)}
          upiReference={row?.upiReference ?? null}
          confirmedVia={row?.confirmedVia ?? null}
        />
      </div>
    </main>
  );
}
