"use client";

import { SWRConfig } from "swr";
import { api } from "@/lib/api";

// Client-side data cache (stale-while-revalidate). Opening a page again shows what was loaded last time at once and
// refreshes it quietly in the background. The cache belongs to the logged-in layout, so it is thrown away on logout
// (nothing of one user's data can show up for the next person at the same computer).

const fetcher = (url: string) => api(url);

export function AppSWRProvider({ children }: { children: React.ReactNode }) {
  return (
    <SWRConfig
      value={{
        provider: () => new Map(), // a private cache that lives and dies with this provider
        fetcher,
        revalidateOnFocus: true, // coming back to the tab refreshes quietly
        focusThrottleInterval: 120_000, // switching back to the tab refreshes at most every 2 minutes (every refresh is a database request)
        dedupingInterval: 2_000,
        keepPreviousData: true, // typing in a search box keeps the old rows until the new ones arrive
        errorRetryCount: 2,
      }}
    >
      {children}
    </SWRConfig>
  );
}

/**
 * After the user changes something (add / edit / delete), refetch bypassing the browser's own HTTP cache, so the list is
 * guaranteed to include the change: `mutate(fresh<Customer[]>(key), { revalidate: false })`.
 */
export const fresh = <T,>(url: string) => api<T>(url, { cache: "no-store" });
