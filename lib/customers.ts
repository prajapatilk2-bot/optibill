import type { Prisma } from "@prisma/client";
import { HttpError, isDateStr, requiredStr, str } from "@/lib/http";

export function normalizeMobile(raw: string): string {
  return raw.replace(/[\s\-()]/g, "");
}

export function validMobile(m: string) {
  return /^\+?\d{7,15}$/.test(m);
}

/** Validates the customer form body and returns Prisma-ready data. */
export function parseCustomerBody(body: Record<string, unknown>) {
  const name = requiredStr(body.name, "Name");
  const mobile = normalizeMobile(requiredStr(body.mobile, "Mobile"));
  if (!validMobile(mobile)) throw new HttpError(400, "Enter a valid mobile number");
  const dob = str(body.dob);
  if (dob && !isDateStr(dob)) throw new HttpError(400, "Invalid date of birth");
  const gender = str(body.gender);
  if (gender && !["Male", "Female", "Other"].includes(gender)) throw new HttpError(400, "Invalid gender");
  return { name, mobile, dob, gender, address: str(body.address), notes: str(body.notes) };
}

/**
 * One mobile number can belong to several customers (family, friends sharing a phone): what identifies a customer is the name AND
 * the number. This finds the customer with exactly that name (ignoring capital letters and extra spaces) on that number, if any.
 */
export function findByNameAndMobile(db: Pick<Prisma.TransactionClient, "customer">, name: string, mobile: string, excludeId?: number) {
  return db.customer.findFirst({
    where: { mobile, deletedAt: null, name: { equals: name.trim().replace(/\s+/g, " "), mode: "insensitive" }, ...(excludeId ? { NOT: { id: excludeId } } : {}) },
  });
}
