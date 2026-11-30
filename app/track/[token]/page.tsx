import type { Metadata } from "next";
import { prisma } from "@/lib/db";
import { getShop } from "@/lib/shop";
import { isTrackingToken } from "@/lib/tracking";
import { formatDate, formatDateTime, formatMoney } from "@/lib/format";
import { STATUS_LABELS, isOrderStatus, type OrderStatus } from "@/lib/orderStatus";
import DeliveryRequestForm from "./DeliveryRequestForm";
import DownloadBillButton from "./DownloadBillButton";

export const dynamic = "force-dynamic";
// Customer links are private: keep them out of search engines.
export const metadata: Metadata = { title: "Track your order", robots: { index: false, follow: false } };

function loadBill(token: string) {
  return prisma.bill.findUnique({
    where: { trackingToken: token.toLowerCase() },
    include: {
      // Items: only what the customer may see (no prices)
      items: { select: { id: true, categoryName: true, description: true, quantity: true }, orderBy: { id: "asc" } },
      deliveryRequests: { orderBy: { requestedAt: "desc" } },
      // the prescription entered together with this bill (if any)
      prescriptions: { orderBy: { id: "asc" }, take: 1 },
    },
  });
}
type LoadedBill = NonNullable<Awaited<ReturnType<typeof loadBill>>>;

export default async function TrackPage({ params }: { params: { token: string } }) {
  const shop = await getShop();
  const bill = isTrackingToken(params.token) ? await loadBill(params.token) : null;

  return (
    <main className="min-h-screen bg-gradient-to-b from-indigo-50 to-white px-4 py-6">
      <div className="mx-auto max-w-md">
        <header className="mb-5 text-center">
          {shop.logo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={shop.logo} alt="" className="mx-auto mb-2 max-h-20 max-w-[180px] object-contain" />
          ) : (
            <div className="mb-1 text-4xl">👓</div>
          )}
          <h1 className="text-2xl font-bold text-indigo-700">{shop.shopName}</h1>
          {shop.tagline && <p className="text-sm text-gray-500">{shop.tagline}</p>}
        </header>

        {!bill ? (
          <div className="card p-6 text-center">
            <div className="mb-2 text-4xl">🔍</div>
            <p className="font-semibold text-gray-900">Order not found</p>
            <p className="mt-1 text-sm text-gray-500">Please check the link you received, or contact the shop.</p>
            {shop.phone && <p className="mt-3 text-sm">📞 {shop.phone}</p>}
          </div>
        ) : (
          <TrackBody bill={bill} shop={shop} />
        )}

        {(shop.phone || shop.address) && (
          <footer className="mt-6 text-center text-xs text-gray-500">
            {shop.address && <p className="whitespace-pre-line">{shop.address}</p>}
            {shop.phone && <p className="mt-1">📞 <a href={`tel:${shop.phone}`} className="text-indigo-600">{shop.phone}</a></p>}
          </footer>
        )}
      </div>
    </main>
  );
}

function TrackBody({ bill, shop }: { bill: LoadedBill; shop: Awaited<ReturnType<typeof getShop>> }) {
  const status: OrderStatus = isOrderStatus(bill.orderStatus) ? bill.orderStatus : "ORDER_RECEIVED";
  const firstName = bill.customerName?.trim().split(/\s+/)[0];
  const activeRequest = bill.deliveryRequests.find((r) => r.status === "PENDING" || r.status === "CONFIRMED");

  // "Out for delivery" only appears in the bar when delivery is relevant to this order.
  const showDeliveryStep = shop.deliveryEnabled || status === "OUT_FOR_DELIVERY" || !!activeRequest;
  const steps: OrderStatus[] = ["ORDER_RECEIVED", "IN_PROGRESS", "READY_FOR_PICKUP", ...(showDeliveryStep ? (["OUT_FOR_DELIVERY"] as const) : []), "DELIVERED"];
  const current = steps.indexOf(status);

  const belowMin = shop.deliveryMinOrder != null && bill.total < shop.deliveryMinOrder;

  return (
    <div className="space-y-4">
      <section className="card p-4 text-sm">
        <div className="flex justify-between gap-3">
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-gray-500">Bill no</p>
            <p className="font-semibold text-gray-900">{bill.billNo}</p>
          </div>
          <div className="text-right">
            <p className="text-xs font-medium uppercase tracking-wide text-gray-500">Date</p>
            <p className="font-semibold text-gray-900">{formatDate(bill.date)}</p>
          </div>
        </div>
        {firstName && (
          <p className="mt-3 text-gray-700">
            Hello, <b>{firstName}</b> 👋
          </p>
        )}
      </section>

      <section className="card p-4">
        <h2 className="mb-4 font-semibold text-gray-800">Order status</h2>
        <ol className="grid" style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }}>
          {steps.map((st, i) => {
            const done = i < current || status === "DELIVERED";
            const active = i === current && status !== "DELIVERED";
            return (
              <li key={st} className="relative flex flex-col items-center text-center">
                {i > 0 && (
                  <span className={`absolute right-1/2 top-4 h-1 w-full -translate-y-1/2 ${i <= current ? "bg-green-500" : "bg-gray-200"}`} aria-hidden />
                )}
                <span
                  className={`relative z-10 flex h-8 w-8 items-center justify-center rounded-full border-2 text-sm font-bold ${
                    done ? "border-green-500 bg-green-500 text-white" : active ? "border-indigo-600 bg-indigo-600 text-white ring-4 ring-indigo-100" : "border-gray-300 bg-white text-gray-400"
                  }`}
                >
                  {done ? "✓" : i + 1}
                </span>
                <span className={`mt-2 px-0.5 text-[11px] leading-tight sm:text-xs ${active ? "font-semibold text-indigo-700" : done ? "text-gray-700" : "text-gray-400"}`}>
                  {STATUS_LABELS[st]}
                </span>
              </li>
            );
          })}
        </ol>
        <p className="mt-5 rounded-lg bg-indigo-50 px-3 py-2 text-center text-sm font-medium text-indigo-800">
          {status === "ORDER_RECEIVED" && "We have received your order."}
          {status === "IN_PROGRESS" && "Your order is being prepared."}
          {status === "READY_FOR_PICKUP" && "Great news — your order is ready!"}
          {status === "OUT_FOR_DELIVERY" && "Your order is on its way to you."}
          {status === "DELIVERED" && "Your order has been delivered. Thank you!"}
        </p>
        <p className="mt-2 text-center text-xs text-gray-500">Last updated: {formatDateTime(bill.statusUpdatedAt)}</p>
      </section>

      <section className="card p-4">
        <h2 className="mb-2 font-semibold text-gray-800">Items ordered</h2>
        <ul className="divide-y divide-gray-100 text-sm">
          {bill.items.map((it) => (
            <li key={it.id} className="py-2">
              <span className="font-medium text-gray-900">{it.categoryName || it.description}</span>
              {it.categoryName && it.description && <span className="text-gray-600"> — {it.description}</span>}
              {it.quantity > 1 && <span className="text-gray-500"> × {it.quantity}</span>}
            </li>
          ))}
        </ul>
      </section>

      {bill.prescriptions[0] && (
        <section className="card p-4">
          <h2 className="mb-3 font-semibold text-gray-800">Your Prescription</h2>
          <table className="w-full border border-gray-200 text-center text-sm">
            <thead className="bg-gray-50 text-xs uppercase text-gray-500">
              <tr>
                <th className="px-2 py-2 text-left" />
                <th className="px-2 py-2">SPH</th>
                <th className="px-2 py-2">CYL</th>
                <th className="px-2 py-2">AXIS</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              <tr>
                <td className="px-2 py-2 text-left font-semibold text-gray-800">Right Eye (OD)</td>
                <td className="px-2 py-2">{bill.prescriptions[0].odSph || "—"}</td>
                <td className="px-2 py-2">{bill.prescriptions[0].odCyl || "—"}</td>
                <td className="px-2 py-2">{bill.prescriptions[0].odAxis || "—"}</td>
              </tr>
              <tr>
                <td className="px-2 py-2 text-left font-semibold text-gray-800">Left Eye (OS)</td>
                <td className="px-2 py-2">{bill.prescriptions[0].osSph || "—"}</td>
                <td className="px-2 py-2">{bill.prescriptions[0].osCyl || "—"}</td>
                <td className="px-2 py-2">{bill.prescriptions[0].osAxis || "—"}</td>
              </tr>
            </tbody>
          </table>
          <dl className="mt-3 grid grid-cols-2 gap-2 text-sm">
            <div>
              <dt className="text-xs font-medium uppercase text-gray-500">ADD</dt>
              <dd className="font-medium text-gray-900">{bill.prescriptions[0].add || "—"}</dd>
            </div>
            <div>
              <dt className="text-xs font-medium uppercase text-gray-500">PD</dt>
              <dd className="font-medium text-gray-900">{bill.prescriptions[0].pd || "—"}</dd>
            </div>
          </dl>
          {bill.prescriptions[0].remarks && (
            <p className="mt-3 whitespace-pre-line rounded-lg bg-gray-50 px-3 py-2 text-sm text-gray-700">
              <span className="font-medium">Remarks:</span> {bill.prescriptions[0].remarks}
            </p>
          )}
        </section>
      )}

      <section className="card p-4">
        <h2 className="mb-2 font-semibold text-gray-800">Your bill</h2>
        <DownloadBillButton token={bill.trackingToken} />
      </section>

      {/* Home delivery (only when the shop has it switched on) */}
      {shop.deliveryEnabled && status === "READY_FOR_PICKUP" && (
        <section className="card p-4">
          <h2 className="mb-2 font-semibold text-gray-800">🚚 Home delivery</h2>
          {activeRequest ? (
            <div className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
              <p className="font-semibold">Delivery requested — waiting for the shop to confirm.</p>
              <p className="mt-1 whitespace-pre-line text-amber-800">{activeRequest.address}</p>
              <p className="mt-1">~{activeRequest.distanceKm} km · Delivery charge {formatMoney(activeRequest.deliveryCharge)}</p>
            </div>
          ) : belowMin ? (
            <p className="text-sm text-gray-600">Home delivery is available for orders of {formatMoney(shop.deliveryMinOrder!)} or more. You can pick up your order at the shop.</p>
          ) : (
            <DeliveryRequestForm token={bill.trackingToken} perKm={shop.deliveryPerKm} note={shop.deliveryNote} />
          )}
        </section>
      )}

      {status === "OUT_FOR_DELIVERY" && activeRequest?.status === "CONFIRMED" && (
        <section className="card p-4 text-sm">
          <h2 className="mb-2 font-semibold text-gray-800">🚚 Delivery details</h2>
          <p className="whitespace-pre-line text-gray-700">{activeRequest.address}</p>
          <p className="mt-1 text-gray-600">Delivery charge: <b>{formatMoney(activeRequest.deliveryCharge)}</b></p>
        </section>
      )}
    </div>
  );
}
