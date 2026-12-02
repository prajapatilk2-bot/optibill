"use client";

import useSWR from "swr";
import { useToast } from "@/components/Toast";

/** Read-only: this shop's licence key, with a Copy button (Settings → Shop, shop owner only). */
export default function LicenseKeyInfo() {
  const toast = useToast();
  const { data } = useSWR<{ licenseKey: string | null }>("/api/settings/license");
  if (!data) return null;
  return (
    <section className="rounded-lg border border-gray-200 bg-gray-50 p-3" aria-label="License key">
      <p className="text-sm font-semibold text-gray-800">🔑 License Key</p>
      {data.licenseKey ? (
        <>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <code className="break-all rounded bg-white px-2 py-1 text-sm text-gray-900" data-testid="license-key">{data.licenseKey}</code>
            <button
              type="button"
              className="text-xs font-semibold text-indigo-600 hover:underline"
              onClick={() => navigator.clipboard?.writeText(data.licenseKey ?? "").then(() => toast.success("License key copied"), () => toast.error("Could not copy"))}
            >
              Copy
            </button>
          </div>
          <p className="mt-2 text-xs text-gray-500">
            This is your shop&apos;s unique identifier and your proof of purchase. It covers this one shop. Keep it private: the same key used by another shop will be found and suspended.
          </p>
        </>
      ) : (
        <p className="mt-1 text-xs text-gray-500">No license key is set on this deployment.</p>
      )}
    </section>
  );
}
