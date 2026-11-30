"use client";

import { Suspense, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { api } from "@/lib/api";
import type { Prescription } from "@/lib/types";
import PrescriptionForm from "@/components/PrescriptionForm";
import { EmptyState, PageHeader, Spinner } from "@/components/ui";

export default function EditPrescriptionPage() {
  const { id } = useParams<{ id: string }>();
  const [rx, setRx] = useState<Prescription | null>(null);
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    api<Prescription>(`/api/prescriptions/${id}`).then(setRx).catch(() => setMissing(true));
  }, [id]);

  if (missing) return <div className="card"><EmptyState icon="❓" title="Prescription not found" /></div>;
  if (!rx) return <Spinner />;
  return (
    <>
      <PageHeader title="Edit Prescription" />
      <Suspense>
        <PrescriptionForm existing={rx} />
      </Suspense>
    </>
  );
}
