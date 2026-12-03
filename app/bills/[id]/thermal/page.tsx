import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { getShop } from "@/lib/shop";
import { isTrackingToken } from "@/lib/tracking";
import { customerDeletedSelect, maskDeletedCustomer } from "@/lib/billCustomerMask";
import type { Bill } from "@/lib/types";
import ThermalView from "./ThermalView";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Receipt", robots: { index: false, follow: false } };

// A narrow (80mm / 58mm) roll-paper receipt that opens the phone's print dialog by itself: for shops with a Bluetooth thermal printer, where the
// phone's A4 print dialog is no use. It needs no login (a phone's print tab may not share the app's cookie) but it does need the bill's own secret
// code, ?token=<the bill's tracking code>: the bill number alone shows nothing. A wrong or missing code looks exactly like a bill that doesn't exist.
export default async function ThermalPage({ params, searchParams }: { params: { id: string }; searchParams: { token?: string; w?: string } }) {
  const id = Number(params.id);
  const token = typeof searchParams.token === "string" ? searchParams.token : "";
  if (!Number.isInteger(id) || id <= 0 || !isTrackingToken(token)) notFound();

  const bill = await prisma.bill.findFirst({
    where: { id, trackingToken: token.toLowerCase() },
    include: { items: { orderBy: { id: "asc" } }, customer: customerDeletedSelect, prescriptions: { orderBy: { id: "asc" }, take: 1 } },
  });
  if (!bill) notFound();
  const shop = await getShop();
  const rx = bill.prescriptions[0] ?? null;
  const { prescriptions: _unused, ...rest } = bill;
  void _unused;
  const safe = JSON.parse(JSON.stringify(maskDeletedCustomer(rest))) as Bill;
  const rxView = rx ? { odSph: rx.odSph, odCyl: rx.odCyl, odAxis: rx.odAxis, osSph: rx.osSph, osCyl: rx.osCyl, osAxis: rx.osAxis } : null;
  return <ThermalView bill={safe} shop={{ shopName: shop.shopName, address: shop.address, phone: shop.phone, gstNumber: shop.gstNumber }} rx={rxView} paper={searchParams.w === "58" ? 58 : 80} />;
}
