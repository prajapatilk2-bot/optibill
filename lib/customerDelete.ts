/** Text of the "delete customer" confirmation. A customer's prescriptions are deleted with them, so the count is part of the warning. */
export function customerDeleteMessage(name: string, prescriptionCount: number): string {
  return prescriptionCount > 0
    ? `Deleting ${name} will also permanently delete ${prescriptionCount} prescription(s). This cannot be undone. Their bills will remain.`
    : `Delete ${name}? Their bills will remain.`;
}

/** The URL that deletes a customer (the flag confirms the prescriptions go too, which the dialog has just said). */
export const customerDeleteUrl = (id: number) => `/api/customers/${id}?deletePrescriptions=true`;
