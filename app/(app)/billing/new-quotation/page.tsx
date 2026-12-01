import { Suspense } from "react";
import BillForm from "@/components/BillForm";

// Same form as a new bill, but it saves an estimate: no payment, no stock, valid for a number of days.
export default function NewQuotationPage() {
  return (
    <Suspense>
      <BillForm mode="QUOTATION" />
    </Suspense>
  );
}
