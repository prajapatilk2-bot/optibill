"use client";

import Link from "next/link";
import { Suspense, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { api } from "@/lib/api";
import type { PurchaseRow } from "@/lib/purchaseTypes";
import PurchaseForm from "@/components/PurchaseForm";
import { EmptyState, Spinner } from "@/components/ui";

export default function EditPurchasePage() {
  const { id } = useParams<{ id: string }>();
  const [p, setP] = useState<PurchaseRow | null>(null);
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    api<PurchaseRow>(`/api/purchases/${id}`).then(setP).catch(() => setMissing(true));
  }, [id]);
  if (missing) return <div className="card"><EmptyState icon="❓" title="Purchase not found" action={<Link href="/purchases" className="btn-primary">Back to purchases</Link>} /></div>;
  if (!p) return <Spinner />;
  return (
    <Suspense>
      <PurchaseForm purchase={p} />
    </Suspense>
  );
}
