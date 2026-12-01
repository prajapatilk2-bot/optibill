import { Suspense } from "react";
import PurchaseForm from "@/components/PurchaseForm";

export default function NewPurchasePage() {
  return (
    <Suspense>
      <PurchaseForm />
    </Suspense>
  );
}
