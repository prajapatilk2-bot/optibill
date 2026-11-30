"use client";

import { PageHeader } from "@/components/ui";
import StockManager from "@/components/StockManager";

export default function StockPage() {
  return (
    <>
      <PageHeader title="Stock Management" />
      <StockManager />
    </>
  );
}
