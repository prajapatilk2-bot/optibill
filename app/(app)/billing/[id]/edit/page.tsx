"use client";

import Link from "next/link";
import { Suspense, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { api } from "@/lib/api";
import type { Bill } from "@/lib/types";
import { hasPermission } from "@/lib/permissions";
import BillForm from "@/components/BillForm";
import { EmptyState, Spinner } from "@/components/ui";
import { useUser } from "@/components/SessionContext";

export default function EditBillPage() {
  const { id } = useParams<{ id: string }>();
  const allowed = hasPermission(useUser(), "edit_bills"); // the API enforces this too
  const [bill, setBill] = useState<Bill | null>(null);
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    if (!allowed) return;
    api<Bill>(`/api/bills/${id}`).then(setBill).catch(() => setMissing(true));
  }, [id, allowed]);

  if (!allowed || missing) {
    return (
      <div className="card">
        <EmptyState
          icon={allowed ? "❓" : "🔒"}
          title={allowed ? "Bill not found" : "You don't have permission to edit bills"}
          action={<Link href="/billing" className="btn-primary">Back to billing</Link>}
        />
      </div>
    );
  }
  if (!bill) return <Spinner />;
  return (
    <Suspense>
      <BillForm bill={bill} />
    </Suspense>
  );
}
