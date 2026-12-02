"use client";

import Link from "next/link";
import useSWR from "swr";
import { PageHeader } from "@/components/ui";
import { formatDateTime } from "@/lib/format";

interface Overview {
  liveCount: number;
  total: number;
  byStatus: Record<string, number>;
  failed: { id: string; shopName: string; error: string | null; at: string }[];
}

const STATUS_ROWS: { key: string; label: string; tone: string }[] = [
  { key: "LIVE", label: "Live", tone: "bg-green-100 text-green-800" },
  { key: "DEPLOYING", label: "Building", tone: "bg-blue-100 text-blue-800" },
  { key: "CREATING_PROJECT", label: "Creating project", tone: "bg-blue-100 text-blue-800" },
  { key: "CREATING_DB", label: "Creating database", tone: "bg-blue-100 text-blue-800" },
  { key: "NOT_DEPLOYED", label: "Not deployed", tone: "bg-gray-100 text-gray-700" },
  { key: "FAILED", label: "Failed", tone: "bg-red-100 text-red-700" },
];

/**
 * The master deployment's home: the vendor has no shop here, so this shows only the client deployments: how many are live, each
 * deployment status, and the ones that failed. No bills, sales or other operational data of any shop.
 */
export default function MasterDashboard() {
  const { data, error } = useSWR<Overview>("/api/admin/overview");
  return (
    <>
      <PageHeader title="Dashboard">
        <Link href="/admin/clients" className="btn-secondary">Clients</Link>
        <Link href="/admin/customers" className="btn-secondary">All Customers</Link>
      </PageHeader>
      {error ? (
        <p role="alert" className="card p-4 text-sm text-red-600">{(error as Error).message}</p>
      ) : !data ? (
        <div className="card h-40 animate-pulse bg-gray-100" aria-busy="true" />
      ) : (
        <div className="space-y-4">
          <section className="card p-5" aria-label="Active client deployments">
            <p className="text-sm font-medium text-gray-500">Active client deployments</p>
            <p className="mt-1 text-4xl font-extrabold text-indigo-700" data-testid="live-count">{data.liveCount}</p>
            <p className="text-xs text-gray-500">of {data.total} client{data.total === 1 ? "" : "s"}</p>
          </section>

          <section className="card p-5" aria-label="Deployment statuses">
            <h2 className="mb-3 font-semibold text-gray-800">Deployment statuses</h2>
            <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {STATUS_ROWS.map((s) => (
                <li key={s.key} className="flex items-center justify-between rounded-lg border border-gray-200 px-3 py-2">
                  <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${s.tone}`}>{s.label}</span>
                  <span className="text-lg font-bold tabular-nums text-gray-900" data-testid={`status-${s.key}`}>{data.byStatus[s.key] ?? 0}</span>
                </li>
              ))}
            </ul>
          </section>

          <section className="card p-5" aria-label="Failed deployments">
            <h2 className="mb-3 font-semibold text-gray-800">Failed deployments</h2>
            {data.failed.length === 0 ? (
              <p className="text-sm text-gray-500">No failed deployments.</p>
            ) : (
              <ul className="divide-y divide-gray-100">
                {data.failed.map((f) => (
                  <li key={f.id} className="py-2 text-sm">
                    <Link href="/admin/clients" className="font-semibold text-red-700 hover:underline">{f.shopName}</Link>
                    <span className="ml-2 text-xs text-gray-500">{formatDateTime(f.at)}</span>
                    {f.error && <p className="mt-0.5 break-words text-xs text-gray-600">{f.error}</p>}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </>
  );
}
