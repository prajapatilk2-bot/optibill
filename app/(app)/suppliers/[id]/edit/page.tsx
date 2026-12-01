"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { api } from "@/lib/api";
import type { SupplierRow } from "@/lib/purchaseTypes";
import SupplierForm from "@/components/SupplierForm";
import { EmptyState, Spinner } from "@/components/ui";

export default function EditSupplierPage() {
  const { id } = useParams<{ id: string }>();
  const [s, setS] = useState<SupplierRow | null>(null);
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    api<SupplierRow>(`/api/suppliers/${id}`).then(setS).catch(() => setMissing(true));
  }, [id]);
  if (missing) return <div className="card"><EmptyState icon="❓" title="Supplier not found" action={<Link href="/suppliers" className="btn-primary">Back to suppliers</Link>} /></div>;
  return s ? <SupplierForm supplier={s} /> : <Spinner />;
}
