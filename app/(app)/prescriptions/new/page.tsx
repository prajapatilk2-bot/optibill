"use client";

import { Suspense } from "react";
import PrescriptionForm from "@/components/PrescriptionForm";
import { PageHeader } from "@/components/ui";

export default function NewPrescriptionPage() {
  return (
    <>
      <PageHeader title="New Prescription" />
      <Suspense>
        <PrescriptionForm />
      </Suspense>
    </>
  );
}
