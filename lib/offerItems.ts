import type { Prisma } from "@prisma/client";

// Offer / free items: bill lines that belong to another line ("Buy spectacles, get a free 30 ML lens cleaner"). In the database
// they are ordinary BillItem rows with parentItemId pointing at the main line; they are created right after it so the order holds.

type NewItem = Record<string, unknown> & { parentIndex?: number | null };

/** Create a bill's items in order, linking each offer item to its main line (parentIndex = position of the main line in `items`). */
export async function createBillItems(tx: Prisma.TransactionClient, billId: number, items: NewItem[]): Promise<void> {
  if (items.length === 0) return;
  if (!items.some((it) => it.parentIndex != null)) {
    await tx.billItem.createMany({ data: items.map(({ parentIndex: _p, ...it }) => ({ ...it, billId }) as Prisma.BillItemCreateManyInput) });
    return;
  }
  const ids: number[] = [];
  for (const { parentIndex, ...it } of items) {
    const row = await tx.billItem.create({
      data: { ...it, billId, parentItemId: parentIndex != null ? ids[parentIndex] ?? null : null } as Prisma.BillItemUncheckedCreateInput,
      select: { id: true },
    });
    ids.push(row.id);
  }
}

/** The lines in print order: each main line followed by its offer items. (They are saved in that order already; this also copes with any other order.) */
export function orderWithOffers<T extends { id?: number; parentItemId?: number | null }>(items: T[]): T[] {
  if (!items.some((i) => i.parentItemId != null)) return items;
  const ids = new Set(items.map((i) => i.id));
  const out: T[] = [];
  for (const it of items) {
    if (it.parentItemId != null && ids.has(it.parentItemId)) continue; // placed under its main line below
    out.push(it);
    for (const o of items) if (o.parentItemId === it.id) out.push(o);
  }
  return out;
}

export const isOfferItem = (it: { parentItemId?: number | null }) => it.parentItemId != null;

/** How an offer item reads on a bill: "Free: Lens Cleaner 30 ML" (price 0) or the item as a discounted offer. */
export const offerLabel = (it: { price: number; total: number }) => (it.total === 0 ? "Free" : "Offer");
