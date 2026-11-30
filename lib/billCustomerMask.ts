export const DELETED_CUSTOMER = "Deleted Customer";

type Maskable = { customerName: string | null; customerMobile: string | null; customer?: { deletedAt: Date | null } | null };

/** Select this on a bill's `customer` relation so a deleted customer can be recognised. */
export const customerDeletedSelect = { select: { deletedAt: true } } as const;

/**
 * Bills of a deleted customer stay, but show "Deleted Customer" instead of the name (and hide the number) in the app,
 * the PDF, the receipt and WhatsApp. `customerDeleted: true` lets the screens skip the link to the customer.
 */
export function maskDeletedCustomer<T extends Maskable>(bill: T): T & { customerDeleted?: boolean } {
  if (!bill.customer?.deletedAt) return bill;
  return { ...bill, customerName: DELETED_CUSTOMER, customerMobile: null, customerDeleted: true };
}
