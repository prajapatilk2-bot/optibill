import type { Metadata } from "next";
import { prisma } from "@/lib/db";
import { getShop } from "@/lib/shop";
import { isTrackingToken } from "@/lib/tracking";
import { formatDate, formatDateTime, formatMoney } from "@/lib/format";
import { iconMetadata } from "@/lib/favicon";
import { paymentUpi } from "@/lib/upi";
import { whatsappNumber } from "@/lib/whatsapp";
import { DELIVERY_STATUS_LABELS, deliveryOffered, type DeliveryStatus } from "@/lib/delivery";
import { billHasGst, gstBreakdown } from "@/lib/gst";
import { STATUS_LABELS, isOrderStatus, type OrderStatus } from "@/lib/orderStatus";
import DeliveryRequestForm from "./DeliveryRequestForm";
import BalancePaymentCard from "./BalancePaymentCard";
import { balanceToCollect } from "@/lib/balance";
import DownloadBillButton from "./DownloadBillButton";
import { isOfferItem, orderWithOffers } from "@/lib/offerItems";
import { pathUnderDescription } from "@/lib/categoryPath";

export const dynamic = "force-dynamic";

// Customer links are private: keep them out of search engines. The tab shows the shop name and favicon.
export async function generateMetadata({ params }: { params: { token: string } }): Promise<Metadata> {
  const shop = await getShop();
  return {
    title: `Track your order — ${shop.shopName}`,
    robots: { index: false, follow: false },
    ...iconMetadata(shop),
  };
}

async function loadBill(token: string) {
  const found = await prisma.bill.findUnique({
    where: { trackingToken: token.toLowerCase() },
    include: {
      // Items: only what the customer may see (no prices)
      // prices are never shown here; total + gstRate are only used to work out the GST included in the bill
      items: { select: { id: true, description: true, quantity: true, total: true, gstRate: true, parentItemId: true, categoryName: true, subCategoryName: true, variantName: true }, orderBy: { id: "asc" } },
      // the prescription entered together with this bill (if any)
      prescriptions: { orderBy: { id: "asc" }, take: 1 },
    },
  });
  return found && found.type === "BILL" ? found : null; // a quotation has no tracking page
}
type LoadedBill = NonNullable<Awaited<ReturnType<typeof loadBill>>>;

export default async function TrackPage({ params }: { params: { token: string } }) {
  const bill = isTrackingToken(params.token) ? await loadBill(params.token) : null;
  const shop = await getShop();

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

  // "Out for delivery" only appears in the bar when the customer asked for home delivery (or the order is already out).
  const showDeliveryStep = bill.deliveryRequested || status === "OUT_FOR_DELIVERY";
  const steps: OrderStatus[] = ["ORDER_RECEIVED", "IN_PROGRESS", "READY_FOR_PICKUP", ...(showDeliveryStep ? (["OUT_FOR_DELIVERY"] as const) : []), "DELIVERED"];
  const current = steps.indexOf(status);

  // Home delivery is offered when the shop has it on and this bill reaches the shop's minimum order. The minimum itself is internal:
  // it is only compared with here and never shown (nor passed to the form).
  // Walk-in orders never get a delivery option — the customer already collected their items in store.
  const canRequestDelivery = !bill.isWalkin && !bill.deliveryRequested && deliveryOffered(shop, bill.total) && status !== "OUT_FOR_DELIVERY" && status !== "DELIVERED";
  const upiForDelivery = paymentUpi(shop); // null = the shop has no UPI ID / QR at all (then only cash options are shown)
  const dStatus = (bill.deliveryStatus ?? "REQUESTED") as DeliveryStatus;
  const combinedPending = bill.balancePaidWithDelivery && bill.balancePaymentStatus === "PENDING"; // balance + delivery asked as one payment

  // Balance still due: read from the bill here, on the server (the browser never sends an amount)
  const balanceDue = bill.amountDue > 0 ? bill.amountDue : 0;
  const balanceStatus = (bill.balancePaymentStatus ?? null) as "PENDING" | "CONFIRMED" | "REJECTED" | null;
  const balanceMethod = (bill.balancePaymentMethod ?? null) as "UPI" | "COD" | "STORE" | null;
  // the part of the balance a new delivery request would pay together with the delivery
  const balanceForDelivery = balanceToCollect(bill);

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

      {balanceDue > 0 && (
        <BalancePaymentCard
          token={bill.trackingToken}
          billNo={bill.billNo}
          shopName={shop.shopName}
          shopWhatsapp={whatsappNumber(shop.phone)}
          balance={balanceStatus === "PENDING" && bill.balancePaymentAmount != null ? Math.min(bill.balancePaymentAmount, balanceDue) : balanceDue}
          status={balanceStatus}
          method={balanceMethod}
          withDelivery={bill.balancePaidWithDelivery}
          upi={upiForDelivery ? { id: upiForDelivery.id } : null}
        />
      )}

      {canRequestDelivery && (
        <DeliveryRequestForm
          token={bill.trackingToken}
          billNo={bill.billNo}
          shopName={shop.shopName}
          shopWhatsapp={whatsappNumber(shop.phone)}
          chargeType={shop.deliveryChargeType}
          tiers={shop.deliveryChargeTiers ?? []}
          shopLat={shop.shopLat ?? null}
          shopLng={shop.shopLng ?? null}
          fixedCharge={shop.deliveryFixedCharge}
          perKm={shop.deliveryPerKm}
          note={shop.deliveryNote}
          balance={balanceForDelivery}
          upi={upiForDelivery}
        />
      )}

      {!bill.isWalkin && (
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
      )}

      <section className="card p-4">
        <h2 className="mb-2 font-semibold text-gray-800">Items ordered</h2>
        <ul className="divide-y divide-gray-100 text-sm">
          {orderWithOffers(bill.items).map((it) => isOfferItem(it) ? (
            <li key={it.id} className="py-1.5 pl-5 text-gray-700">
              → <b className="text-amber-700">{it.total === 0 ? "Free" : "Offer"}:</b> {it.description}
              {it.quantity > 1 && <span className="text-gray-500"> × {it.quantity}</span>}
            </li>
          ) : (
            <li key={it.id} className="py-2">
              <span className="font-medium text-gray-900">{it.description}</span>
              {it.quantity > 1 && <span className="text-gray-500"> × {it.quantity}</span>}
              {pathUnderDescription(it) && <span className="block text-xs text-gray-500" data-testid="item-path">{pathUnderDescription(it)}</span>}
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
              <dt className="text-xs font-medium uppercase text-gray-500">ADD (R / L)</dt>
              <dd className="font-medium text-gray-900">
                {(bill.prescriptions[0].odAdd ?? bill.prescriptions[0].add) || "—"} / {(bill.prescriptions[0].osAdd ?? bill.prescriptions[0].add) || "—"}
              </dd>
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

      {bill.isWalkin && (
        <section className="card p-3 text-center text-sm">
          <p className="font-semibold text-green-700">✅ Collected in store</p>
          <p className="mt-1 text-gray-500">Your items were ready at the time of billing.</p>
        </section>
      )}

      <section id="download-bill" className="card scroll-mt-4 p-4">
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

      {/* The customer's home-delivery request and where it stands */}
      {!bill.isWalkin && bill.deliveryRequested && (
        <section className="card p-4 text-sm" aria-label="Home delivery">
          <h2 className="mb-2 font-semibold text-gray-800">🛵 Home delivery</h2>
          <p className={`mb-2 rounded-lg px-3 py-2 font-semibold ${dStatus === "DELIVERED" ? "bg-green-50 text-green-800" : dStatus === "OUT" ? "bg-purple-50 text-purple-800" : dStatus === "CONFIRMED" ? "bg-green-50 text-green-800" : "bg-amber-50 text-amber-900"}`}>
            {dStatus === "REQUESTED" && (bill.deliveryPaymentMethod === "UPI" ? "⚠️ Your request is pending shop confirmation. The shop will verify your payment and confirm delivery." : "Your delivery request has been sent! The shop will confirm it shortly.")}
            {dStatus === "CONFIRMED" && "Delivery confirmed ✓ We will bring it to your door."}
            {dStatus === "OUT" && "Out for delivery — our delivery person is on the way!"}
            {dStatus === "DELIVERED" && "Delivered. Thank you!"}
          </p>
          {bill.deliveryAddress && <p className="whitespace-pre-line text-gray-700">{bill.deliveryAddress}</p>}
          {bill.deliveryCharge != null && dStatus !== "DELIVERED" && (
            <p className="mt-2 text-gray-700">
              {combinedPending ? (
                bill.deliveryPaymentMethod === "UPI" ? (
                  <>
                    <b>{formatMoney(bill.deliveryCharge + (bill.balancePaymentAmount ?? 0))}</b> paid by UPI ({formatMoney(bill.balancePaymentAmount ?? 0)} balance + {formatMoney(bill.deliveryCharge)} delivery). The shop will verify your payment automatically in their UPI app.
                  </>
                ) : (
                  <>
                    Pay <b>{formatMoney(bill.deliveryCharge + (bill.balancePaymentAmount ?? 0))}</b> in cash when delivered ({formatMoney(bill.balancePaymentAmount ?? 0)} balance + {formatMoney(bill.deliveryCharge)} delivery).
                  </>
                )
              ) : bill.deliveryPaymentMethod === "UPI" ? (
                <>Delivery charge <b>{formatMoney(bill.deliveryCharge)}</b> — paid by UPI. The shop will verify your payment automatically in their UPI app.</>
              ) : (
                <>Pay <b>{formatMoney(bill.deliveryCharge)}</b> in cash when delivered.</>
              )}
            </p>
          )}
          {bill.deliveryCharge == null && dStatus !== "DELIVERED" && (
            <p className="mt-2 text-gray-700">
              The shop will confirm your delivery charge{combinedPending ? <> (plus your balance of <b>{formatMoney(bill.balancePaymentAmount ?? 0)}</b>)</> : null}. Pay in cash when delivered.
            </p>
          )}
          <p className="mt-1 text-xs text-gray-500">Status: {DELIVERY_STATUS_LABELS[dStatus]}</p>
        </section>
      )}
    </div>
  );
}
