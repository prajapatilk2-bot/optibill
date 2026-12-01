import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { getSessionUser, scopeFilter } from "@/lib/session";
import { getShop } from "@/lib/shop";
import { getSubscription } from "@/lib/subscription";
import { resolveBranding, subStoreBrandingSelect } from "@/lib/branding";
import { customerDeletedSelect, maskDeletedCustomer } from "@/lib/billCustomerMask";
import type { Bill } from "@/lib/types";
import ReceiptView from "./ReceiptView";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Receipt", robots: { index: false, follow: false } };

// Standalone page (no sidebar / navigation) that prints a compact 80mm thermal receipt.
export default async function ReceiptPage({ params }: { params: { id: string } }) {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  if (user.role !== "MASTER_ADMIN" && (await getSubscription()).blocked) redirect("/subscription-expired");
  const id = Number(params.id);
  if (!Number.isInteger(id) || id <= 0) notFound();

  const bill = await prisma.bill.findFirst({
    where: { id, ...scopeFilter(user) }, // branch staff can only print their own branch's bills
    include: { items: { orderBy: { id: "asc" } }, customer: customerDeletedSelect, subStore: { select: subStoreBrandingSelect } },
  });
  if (!bill) notFound();
  // A branch bill prints with that branch's logo, name, address, phone and GST
  const shop = resolveBranding(await getShop(), bill.subStore);

  // Dates become ISO strings for the client component
  return <ReceiptView bill={JSON.parse(JSON.stringify(maskDeletedCustomer(bill))) as Bill} shop={shop} />;
}
