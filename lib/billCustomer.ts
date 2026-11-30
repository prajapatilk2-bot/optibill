import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { HttpError, str } from "@/lib/http";
import { normalizeMobile, validMobile } from "@/lib/customers";
import { parseGender } from "@/lib/billInput";
import { isScoped, scopeFilter, type SessionUser } from "@/lib/session";

type LinkedCustomer = { id: number; name: string; mobile: string; subStoreId: number | null };

export interface BillCustomerInput {
  linkedCustomer: LinkedCustomer | null;
  typedName: string | null;
  typedMobile: string | null;
  autoSave: boolean;
  gender: string | null;
}

/** Customer part of a bill form: a picked saved customer, or what was typed (name + mobile => saved automatically). */
export async function readBillCustomerInput(body: Record<string, unknown>, user: SessionUser): Promise<BillCustomerInput> {
  let linkedCustomer: LinkedCustomer | null = null;
  if (body.customerId != null && body.customerId !== "") {
    const c = await prisma.customer.findFirst({ where: { id: Number(body.customerId), ...scopeFilter(user), deletedAt: null } });
    if (!c) throw new HttpError(400, "Selected customer no longer exists");
    linkedCustomer = c;
  }
  const typedName = str(body.customerName);
  const typedMobile = str(body.customerMobile) ? normalizeMobile(str(body.customerMobile)!) : null;
  const autoSave = !linkedCustomer && !!typedName && !!typedMobile;
  if (autoSave && !validMobile(typedMobile!)) throw new HttpError(400, "Enter a valid mobile number (or leave it empty)");
  return { linkedCustomer, typedName, typedMobile, autoSave, gender: parseGender(body.customerGender) };
}

/** Inside the bill's transaction: the customer to link (saving a new one when needed). */
export async function resolveBillCustomer(tx: Prisma.TransactionClient, input: BillCustomerInput, user: SessionUser) {
  let customer: LinkedCustomer | null = input.linkedCustomer;
  let customerCreated = false;
  if (input.autoSave) {
    const existing = await tx.customer.findUnique({ where: { mobile: input.typedMobile! } });
    if (existing) {
      // Branch staff can't see (or link to) another branch's customer: the bill just keeps the typed details.
      if (!isScoped(user) || existing.subStoreId === user.subStoreId) customer = existing;
    } else {
      customer = await tx.customer.create({
        data: { name: input.typedName!, mobile: input.typedMobile!, gender: input.gender, subStoreId: isScoped(user) ? user.subStoreId : null },
      });
      customerCreated = true;
    }
  }
  return { customer, customerCreated, customerName: customer?.name ?? input.typedName, customerMobile: customer?.mobile ?? input.typedMobile };
}
