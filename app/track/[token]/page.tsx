import type { Metadata } from "next";
import { prisma } from "@/lib/db";
import { getShop } from "@/lib/shop";
import { isTrackingToken } from "@/lib/tracking";
import { formatDate, formatDateTime, formatMoney } from "@/lib/format";
import { resolveBranding } from "@/lib/branding";
import { iconMetadata } from "@/lib/favicon";
import { upiConfigured, upiLink } from "@/lib/upi";
import { billHasGst, gstBreakdown } from "@/lib/gst";
import QRCode from "qrcode";
import { STATUS_LABELS, isOrderStatus, type OrderStatus } from "@/lib/orderStatus";
import DeliveryRequestForm from "./DeliveryRequestForm";
import DownloadBillButton from "./DownloadBillButton";

export const dynamic = "force-dynamic";

// Customer links are private: keep them out of search engines. The tab shows the (branch's) shop name and favicon.
export async function generateMetadata({ params }: { params: { token: string } }): Promise<Metadata> {
  const [shop, bill] = await Promise.all([
    getShop(),
    isTrackingToken(params.token)
      ? prisma.bill.findUnique({ where: { trackingToken: params.token.toLowerCase() }, select: { subStore: { select: { name: true, faviconBase64: true } } } })
      : null,
  ]);
  return {
    title: `Track your order — ${bill?.subStore?.name ?? shop.shopName}`,
    robots: { index: false, follow: false },
    ...iconMetadata(bill?.subStore?.faviconBase64, shop.favicon),
  };
}

async function loadBill(token: string) {
  const found = await prisma.bill.findUnique({
    where: { trackingToken: token.toLowerCase() },
    include: {
      // Items: only what the customer may see (no prices)
      // prices are never shown here; total + gstRate are only used to work out the GST included in the bill
      items: { select: { id: true, description: true, quantity: true, total: true, gstRate: true }, orderBy: { id: "asc" } },
      // the branch's own name / logo / address / GST when the bill belongs to one
      subStore: { select: { name: true, tagline: true, phone: true, address: true, email: true, gstNumber: true, logoBase64: true } },
      deliveryRequests: { orderBy: { requestedAt: "desc" } },
      // the prescription entered together with this bill (if any)
      prescriptions: { orderBy: { id: "asc" }, take: 1 },
    },
  });
  return found && found.type === "BILL" ? found : null; // a quotation has no tracking page
}
type LoadedBill = NonNullable<Awaited<ReturnType<typeof loadBill>>>;

export default async function TrackPage({ params }: { params: { token: string } }) {
  const bill = isTrackingToken(params.token) ? await loadBill(params.token) : null;
  const shop = resolveBranding(await getShop(), bill?.subStore);

  return (
    <main className="min-h-screen bg-gradient-to-b from-indigo-50 to-white px-4 py-6">
      <div className="mx-auto max-w-md">
        <header className="mb-5 text-center">
          {shop.logo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={shop.logo} alt={shop.shopName} className="mx-auto mb-3 h-24 w-auto max-w-[260px] object-contain" />
          ) : (
            <div className="mb-2 text-5xl">👓</div>
          )}
          <h1 className="text-3xl font-extrabold leading-tight text-indigo-700">{shop.shopName}</h1>
          {shop.tagline && <p className="mt-1 text-sm text-gray-500">{shop.tagline}</p>}
          {shop.address && <p className="mt-2 whitespace-pre-line text-sm text-gray-600">{shop.address}</p>}
          <p className="mt-1 text-sm text-gray-600">
            {shop.phone && (
              <span>
                📞 <a href={`tel:${shop.phone}`} className="text-indigo-600">{shop.phone}</a>
              </span>
            )}
            {shop.phone && shop.gstNumber && <span className="mx-2 text-gray-300">|</span>}
            {shop.gstNumber && <span>GSTIN: {shop.gstNumber}</span>}
          </p>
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

      </div>
    </main>
  );
}

async function TrackBody({ bill, shop }: { bill: LoadedBill; shop: Awaited<ReturnType<typeof getShop>> }) {
  const status: OrderStatus = isOrderStatus(bill.orderStatus) ? bill.orderStatus : "ORDER_RECEIVED";
  const firstName = bill.customerName?.trim().split(/\s+/)[0];
  const activeRequest = bill.deliveryRequests.find((r) => r.status === "PENDING" || r.status === "CONFIRMED");

  // "Out for delivery" only appears in the bar when delivery is relevant to this order.
  const showDeliveryStep = shop.deliveryEnabled || status === "OUT_FOR_DELIVERY" || !!activeRequest;
  const steps: OrderStatus[] = ["ORDER_RECEIVED", "IN_PROGRESS", "READY_FOR_PICKUP", ...(showDeliveryStep ? (["OUT_FOR_DELIVERY"] as const) : []), "DELIVERED"];
  const current = steps.indexOf(status);

  const belowMin = shop.deliveryMinOrder != null && bill.total < shop.deliveryMinOrder;

  // Pay Now: UPI QR for exactly the balance that is still due (free, no gateway)
  let payNow: { qr: string; link: string } | null = null;
  if (bill.amountDue > 0 && upiConfigured(shop) && shop.upiId) {
    const link = upiLink({ upiId: shop.upiId, upiName: shop.upiName, amount: bill.amountDue, billNo: bill.billNo });
    payNow = { link, qr: await QRCode.toDataURL(link, { margin: 1, width: 416 }) };
  }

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
              {/* only what was typed on the bill: category / sub-category are internal */}
              <span className="font-medium text-gray-900">{it.description}</span>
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

      {payNow && (
        <section className="card p-4 text-center">
          <h2 className="mb-1 font-semibold text-gray-800">💳 Pay Now</h2>
          <p className="text-sm text-gray-600">Balance due</p>
          <p className="text-3xl font-extrabold text-red-600">{formatMoney(bill.amountDue)}</p>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={payNow.qr} alt="UPI QR code" width={208} height={208} className="mx-auto my-3 rounded-lg border border-gray-200" />
          <p className="text-sm font-medium text-gray-800">Scan to pay {formatMoney(bill.amountDue)}</p>
          <a href={payNow.link} className="mt-2 inline-block text-sm font-medium text-indigo-600 underline">Or click here to pay on your phone</a>
          <p className="mt-3 text-xs text-gray-500">Pay with any UPI app. The shop will mark your bill as paid once the payment reaches them.</p>
        </section>
      )}

      <section className="card p-4">
        <h2 className="mb-2 font-semibold text-gray-800">Your bill</h2>
        <div className="mb-3 flex items-baseline justify-between">
          <span className="text-sm text-gray-600">Bill total</span>
          <span className="text-xl font-bold text-gray-900">{formatMoney(bill.total)}</span>
        </div>
        {billHasGst(bill.items) && (
          <p className="mb-3 -mt-2 text-right text-xs text-gray-500">Amount includes GST of {formatMoney(gstBreakdown(bill.items, bill.total).totalGst)}</p>
        )}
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
