"use client";

import { Suspense } from "react";
import { PageHeader } from "@/components/ui";
import StockManager from "@/components/StockManager";

export default function StockPage() {
  return (
    <>
      <PageHeader title="Stock Management" />
      <Suspense>
        <StockManager />
      </Suspense>
    </>
  );
}
