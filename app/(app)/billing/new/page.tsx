import { Suspense } from "react";
import BillForm from "@/components/BillForm";

export default function NewBillPage() {
  return (
    <Suspense>
      <BillForm />
    </Suspense>
  );
}
